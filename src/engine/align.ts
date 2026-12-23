/** Lines up a recording with the rendered name, to split it into syllables and to compare pitch. */
import { highpass, HOP, SR, trackPitch } from './analyze.ts';
import type { Rendered } from './render.ts';
import type { Pt } from '../phon/tones.ts';

const BANDS = 20;
const COEFS = 12;
const N = 512;

function fftPower(re: Float64Array): Float64Array {
  const im = new Float64Array(N);
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k);
        const s = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  const p = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

const mel = (f: number) => 1127 * Math.log(1 + f / 700);
const unmel = (m: number) => 700 * (Math.exp(m / 1127) - 1);
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) => unmel(mel(120) + ((mel(8000) - mel(120)) * i) / (BANDS + 1)));

/** Cepstral features every 10 ms, normalized so microphones and voices compare fairly. */
export function features(x: Float32Array): Float64Array[] {
  const step = HOP * 2;
  const rows: Float64Array[] = [];
  const energies: number[] = [];
  for (let at = 0; at < x.length; at += step) {
    const w = new Float64Array(N);
    let e = 0;
    for (let i = 0; i < N; i++) {
      const k = at - N / 2 + i;
      const s = (x[k] ?? 0) - 0.95 * (x[k - 1] ?? 0);
      e += s * s;
      w[i] = s * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    }
    const p = fftPower(w);
    const bands = new Float64Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      let sum = 1e-7;
      for (let k = Math.floor((EDGES[b] * N) / SR); k <= (EDGES[b + 2] * N) / SR && k < N / 2; k++) {
        const f = (k * SR) / N;
        const h = f < EDGES[b + 1] ? (f - EDGES[b]) / (EDGES[b + 1] - EDGES[b]) : (EDGES[b + 2] - f) / (EDGES[b + 2] - EDGES[b + 1]);
        if (h > 0) sum += p[k] * h;
      }
      bands[b] = Math.log(sum);
    }
    const c = new Float64Array(COEFS + 1);
    for (let q = 1; q <= COEFS; q++) {
      for (let b = 0; b < BANDS; b++) c[q] += bands[b] * Math.cos((Math.PI * q * (b + 0.5)) / BANDS);
      c[q] *= 1 + 0.4 * Math.sin((Math.PI * q) / COEFS);
    }
    energies.push(10 * Math.log10(e / N + 1e-9));
    rows.push(c);
  }
  const top = Math.max(...energies);
  // Average over speech frames only, so silence does not skew the comparison.
  const loud = rows.filter((_, i) => energies[i] > top - 35);
  for (let q = 1; q <= COEFS; q++) {
    const m = loud.reduce((a, r) => a + r[q], 0) / Math.max(1, loud.length);
    const sd = Math.sqrt(loud.reduce((a, r) => a + (r[q] - m) ** 2, 0) / Math.max(1, loud.length)) + 1e-6;
    for (const r of rows) r[q] = (r[q] - m) / sd;
  }
  rows.forEach((r, i) => (r[0] = Math.max(-1, (energies[i] - top) / 12 + 1)));
  return rows;
}

/** Dynamic time warping. Returns, for each frame of `a`, the matching frame of `b`. */
export function dtw(a: Float64Array[], b: Float64Array[]): Float32Array {
  const n = a.length;
  const m = b.length;
  const D = new Float64Array((n + 1) * (m + 1)).fill(Infinity);
  const from = new Uint8Array((n + 1) * (m + 1));
  D[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let d = 0;
      for (let q = 0; q <= COEFS; q++) {
        const z = a[i - 1][q] - b[j - 1][q];
        d += z * z * (q === 0 ? 3 : 1);
      }
      d = Math.sqrt(d);
      const w = m + 1;
      const diag = D[(i - 1) * w + j - 1] + d;
      const up = D[(i - 1) * w + j] + d * 1.25;
      const left = D[i * w + j - 1] + d * 1.25;
      const best = Math.min(diag, up, left);
      D[i * w + j] = best;
      from[i * w + j] = best === diag ? 0 : best === up ? 1 : 2;
    }
  }
  const sum = new Float64Array(n);
  const cnt = new Float64Array(n);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    sum[i - 1] += j - 1;
    cnt[i - 1]++;
    const f = from[i * (m + 1) + j];
    if (f !== 2) i--;
    if (f !== 1) j--;
  }
  return Float32Array.from(sum, (s, k) => (cnt[k] ? s / cnt[k] : k ? NaN : 0));
}

/** Find where speech starts and ends in a recording. */
export function speechBounds(x: Float32Array): [number, number] {
  const frames = Math.floor(x.length / HOP);
  const e: number[] = [];
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * HOP; i < (f + 1) * HOP; i++) s += x[i] * x[i];
    e.push(Math.sqrt(s / HOP));
  }
  const sorted = [...e].sort((p, q) => p - q);
  const floor = sorted[Math.floor(frames * 0.1)] ?? 0;
  const top = sorted[Math.floor(frames * 0.98)] ?? 0;
  const th = Math.max(floor * 2.5, top * 0.04);
  const runs: [number, number][] = [];
  for (let f = 0; f < frames; ) {
    if (e[f] <= th) {
      f++;
      continue;
    }
    let g = f;
    while (g < frames && e[g] > th) g++;
    if (g - f >= 6) runs.push([f, g]);
    f = g;
  }
  if (!runs.length) return [0, x.length];
  return [Math.max(0, runs[0][0] - 4) * HOP, Math.min(frames, runs[runs.length - 1][1] + 5) * HOP];
}

export interface Alignment {
  syllables: { start: number; boundary: number; end: number }[];
  f0: Float32Array;
  rms: Float32Array;
  /** Highpassed recording at 24 kHz. */
  audio: Float32Array;
}

/** Map every syllable edge of the rendered name onto the recording. Positions are samples. */
export function alignRecording(rec: Float32Array, ref: Rendered): Alignment {
  const audio = highpass(rec);
  const [a, z] = speechBounds(audio);
  const cut = audio.slice(a, z);
  const map = dtw(features(ref.audio), features(cut));
  const step = HOP * 2;
  const toRec = (sec: number) => {
    const f = Math.min(map.length - 1, Math.max(0, (sec * SR) / step));
    const k = Math.floor(f);
    const lo = map[k];
    const hi = map[Math.min(map.length - 1, k + 1)];
    return a + Math.round((lo + (hi - lo) * (f - k)) * step);
  };
  const { f0, rms } = trackPitch(audio);
  const n = ref.layout.length;
  const edges = ref.layout.map((l, i) => (i === 0 ? a : toRec((l.start + ref.layout[i - 1].end) / 2)));
  const syllables = ref.layout.map((l, i) => {
    const start = edges[i];
    const end = i === n - 1 ? z : edges[i + 1];
    let boundary = Math.min(end - SR * 0.03, Math.max(start, toRec(l.onsetEnd)));
    if (l.onsetMs > 0) {
      // Snap a voiceless consonant's end to where voicing really begins.
      const f = Math.round(boundary / HOP);
      for (let d = 0; d <= 10; d++) {
        const hit = [f - d, f + d].find((k) => k * HOP > start && k * HOP < end && f0[k] > 0 && !f0[k - 1]);
        if (hit !== undefined) {
          boundary = hit * HOP;
          break;
        }
      }
    }
    return { start, boundary: Math.round(boundary), end };
  });
  return { syllables, f0, rms, audio };
}

/** Estimate the speaker's middle pitch and range from a recording. */
export function speakerRange(f0: Float32Array, rms: Float32Array): { register: number; range: number } | null {
  let top = 0;
  for (const r of rms) top = Math.max(top, r);
  const v = [...f0].filter((f, i) => f > 0 && rms[i] > top * 0.12).sort((p, q) => p - q);
  if (v.length < 12) return null;
  const lo = v[Math.floor(v.length * 0.05)];
  const hi = v[Math.floor(v.length * 0.95)];
  return { register: Math.round(Math.sqrt(lo * hi)), range: Math.min(20, Math.max(6, 12 * Math.log2(hi / lo))) };
}

/** Median filter + gap-free pitch curve for one stretch of a recording, in Hz. */
export function pitchCurve(f0: Float32Array, from: number, to: number): Pt[] {
  const a = Math.ceil(from / HOP);
  const b = Math.floor(to / HOP);
  const out: Pt[] = [];
  for (let f = a; f <= b; f++) {
    const w = [f - 1, f, f + 1].map((k) => f0[k] ?? 0).filter((h) => h > 0).sort((p, q) => p - q);
    if (f0[f] > 0 && w.length) out.push({ t: (f - a) / Math.max(1, b - a), v: w[w.length >> 1] });
  }
  return out;
}
