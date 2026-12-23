/**
 * Speech analysis: pitch tracking, pitch marks and splitting a syllable into
 * its consonant and vowel parts. Everything works on mono audio at SR.
 */
export const SR = 24000;
export const HOP = 120; // 5 ms

export interface PitchTrack {
  /** Hz per 5 ms frame, 0 where unvoiced. */
  f0: Float32Array;
  /** RMS per frame. */
  rms: Float32Array;
}

/** One-pole DC/rumble removal, run twice for a steeper slope. */
export function highpass(x: Float32Array, hz = 65, sr = SR): Float32Array {
  const y = new Float32Array(x);
  const w = Math.tan((Math.PI * hz) / sr);
  const n = 1 / (1 + Math.SQRT2 * w + w * w);
  const a1 = 2 * (w * w - 1) * n;
  const a2 = (1 - Math.SQRT2 * w + w * w) * n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (x[i] - 2 * x1 + x2) * n - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

export function lowpass(x: Float32Array, hz: number, sr = SR): Float32Array {
  // Forward + backward biquad, so peaks do not move in time.
  const run = (src: Float32Array, rev: boolean) => {
    const w = 1 / Math.tan((Math.PI * hz) / sr);
    const n = 1 / (1 + Math.SQRT2 * w + w * w);
    const a1 = 2 * (1 - w * w) * n;
    const a2 = (1 - Math.SQRT2 * w + w * w) * n;
    const y = new Float32Array(src.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < src.length; k++) {
      const i = rev ? src.length - 1 - k : k;
      const v = (src[i] + 2 * x1 + x2) * n - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = src[i];
      y2 = y1;
      y1 = v;
      y[i] = v;
    }
    return y;
  };
  return run(run(x, false), true);
}

/** Normalized cross-correlation pitch tracker with Viterbi smoothing (in the spirit of RAPT). */
export function trackPitch(x: Float32Array, minHz = 65, maxHz = 520): PitchTrack {
  const DEC = 3;
  const sr = SR / DEC;
  const lp = lowpass(x, 1800);
  const d = new Float32Array(Math.floor(x.length / DEC));
  for (let i = 0; i < d.length; i++) d[i] = lp[i * DEC];
  const frames = Math.floor(x.length / HOP) + 1;
  const f0 = new Float32Array(frames);
  const rms = new Float32Array(frames);
  const lagMin = Math.floor(sr / maxHz);
  const lagMax = Math.ceil(sr / minHz);
  const WIN = Math.round(0.018 * sr);
  let peak = 1e-6;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    const c = f * HOP;
    const a = Math.max(0, c - HOP);
    const b = Math.min(x.length, c + HOP);
    for (let i = a; i < b; i++) e += x[i] * x[i];
    rms[f] = Math.sqrt(e / Math.max(1, b - a));
    if (rms[f] > peak) peak = rms[f];
  }

  type Cand = { lag: number; score: number };
  const cands: Cand[][] = [];
  const cc = new Float32Array(lagMax + 2);
  const at = (i: number) => (i >= 0 && i < d.length ? d[i] : 0);
  for (let f = 0; f < frames; f++) {
    const list: Cand[] = [];
    if (rms[f] > peak * 0.012) {
      const c = Math.round((f * HOP) / DEC);
      for (let lag = lagMin - 1; lag <= lagMax + 1; lag++) {
        // Both windows sit symmetrically around the frame centre.
        const s = c - ((WIN + lag) >> 1);
        let xy = 0, xx = 0, yy = 0;
        for (let i = 0; i < WIN; i++) {
          const p = at(s + i);
          const q = at(s + i + lag);
          xy += p * q;
          xx += p * p;
          yy += q * q;
        }
        cc[lag] = xy / Math.sqrt(xx * yy + 1e-9);
      }
      for (let lag = lagMin; lag <= lagMax; lag++) {
        if (cc[lag] > 0.35 && cc[lag] >= cc[lag - 1] && cc[lag] > cc[lag + 1]) {
          const den = cc[lag - 1] - 2 * cc[lag] + cc[lag + 1];
          const off = den < 0 ? (0.5 * (cc[lag - 1] - cc[lag + 1])) / den : 0;
          // A light preference for short lags stops the tracker dropping an octave.
          list.push({ lag: lag + off, score: cc[lag] * (1 - 0.12 * (lag / lagMax)) });
        }
      }
      list.sort((a, b) => b.score - a.score);
      list.length = Math.min(list.length, 6);
    }
    cands.push(list);
  }

  const UNVOICED = 0.42;
  let prev = new Float64Array([0]);
  const back: Int16Array[] = [];
  for (let f = 0; f < frames; f++) {
    const cur = cands[f];
    const cost = new Float64Array(cur.length + 1);
    const bp = new Int16Array(cur.length + 1);
    const before = f > 0 ? cands[f - 1] : [];
    for (let j = 0; j <= cur.length; j++) {
      const local = j === cur.length ? UNVOICED : 1 - cur[j].score;
      let best = Infinity;
      let arg = 0;
      for (let k = 0; k < prev.length; k++) {
        const pv = k < before.length;
        const cv = j < cur.length;
        const trans = pv && cv ? 1.6 * Math.abs(Math.log2(before[k].lag / cur[j].lag)) : pv !== cv ? 0.18 : 0;
        const c = prev[k] + trans;
        if (c < best) {
          best = c;
          arg = k;
        }
      }
      cost[j] = best + local;
      bp[j] = arg;
    }
    prev = cost;
    back.push(bp);
  }
  let state = 0;
  for (let k = 1; k < prev.length; k++) if (prev[k] < prev[state]) state = k;
  for (let f = frames - 1; f >= 0; f--) {
    f0[f] = state < cands[f].length ? sr / cands[f][state].lag : 0;
    state = back[f][state];
  }
  // A sudden leap is a tracking slip or a change of phonation: cut the stretch there.
  for (let f = 1; f < frames; f++) {
    if (f0[f] && f0[f - 1] && Math.abs(Math.log2(f0[f] / f0[f - 1])) > 0.28) f0[f] = 0;
  }
  // Drop voiced blips shorter than 20 ms.
  for (let f = 0; f < frames; ) {
    if (!f0[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < frames && f0[g]) g++;
    if (g - f < 4) f0.fill(0, f, g);
    f = g;
  }
  return { f0, rms };
}

export interface Marks {
  /** Sample positions of grain centres, ascending. Consecutive marks define the grain windows. */
  pos: Int32Array;
  /** 1 where the mark sits on a glottal pulse. */
  voiced: Uint8Array;
}

/** Place one mark per glottal cycle in voiced parts and one every 5 ms elsewhere. */
export function pitchMarks(x: Float32Array, f0: Float32Array): Marks {
  const lp = lowpass(x, 900);
  const n = x.length;
  const pos: number[] = [];
  const voiced: number[] = [];
  const period = (s: number) => {
    const f = Math.min(f0.length - 1, Math.max(0, Math.round(s / HOP)));
    return f0[f] ? SR / f0[f] : 0;
  };
  const fill = (from: number, to: number) => {
    const count = Math.max(1, Math.round((to - from) / HOP));
    for (let k = 1; k < count; k++) {
      pos.push(Math.round(from + ((to - from) * k) / count));
      voiced.push(0);
    }
  };
  pos.push(0);
  voiced.push(0);
  for (let f = 0; f < f0.length; ) {
    if (!f0[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < f0.length && f0[g]) g++;
    const a = f * HOP;
    const b = Math.min(n - 1, (g - 1) * HOP);
    // Use whichever polarity has the sharper pulses.
    let hi = 0, lo = 0, hiAt = a, loAt = a;
    for (let i = a; i <= b; i++) {
      if (lp[i] > hi) { hi = lp[i]; hiAt = i; }
      if (lp[i] < lo) { lo = lp[i]; loAt = i; }
    }
    const sign = -lo > hi ? -1 : 1;
    const start = sign > 0 ? hiAt : loAt;
    const seg: number[] = [start];
    const step = (from: number, dir: 1 | -1) => {
      let m = from;
      for (;;) {
        const T = period(m + (dir * (period(m) || HOP)) / 2) || period(m);
        if (!T) break;
        const centre = m + dir * T;
        if (centre < a - T * 0.3 || centre > b + T * 0.3) break;
        const r = Math.max(2, Math.round(T * 0.22));
        const half = Math.round(T * 0.5);
        let best = -Infinity;
        let arg = Math.round(centre);
        let amp = 1e-6;
        for (let i = -r; i <= r; i++) {
          const j = Math.round(centre) + i;
          if (j >= 0 && j < n) amp = Math.max(amp, sign * lp[j]);
        }
        for (let i = -r; i <= r; i++) {
          const j = Math.round(centre) + i;
          if (j < 1 || j >= n - 1) continue;
          let xy = 0, xx = 0, yy = 0;
          for (let k = -half; k <= half; k += 2) {
            const p = lp[m + k] ?? 0;
            const q = lp[j + k] ?? 0;
            xy += p * q;
            xx += p * p;
            yy += q * q;
          }
          const score = xy / Math.sqrt(xx * yy + 1e-12) + 0.5 * ((sign * lp[j]) / amp) - 0.3 * Math.abs(i / r) ** 2;
          if (score > best) {
            best = score;
            arg = j;
          }
        }
        if (dir > 0 ? arg <= m + T * 0.5 : arg >= m - T * 0.5) break;
        seg.push(arg);
        m = arg;
      }
    };
    step(start, 1);
    step(start, -1);
    seg.sort((p, q) => p - q);
    const usable = seg.filter((s) => s > pos[pos.length - 1] + 24 && s < n - 1);
    if (usable.length > 1) {
      fill(pos[pos.length - 1], usable[0]);
      for (const s of usable) {
        pos.push(s);
        voiced.push(1);
      }
    }
    f = g;
  }
  fill(pos[pos.length - 1], n - 1);
  if (pos[pos.length - 1] < n - 1) {
    pos.push(n - 1);
    voiced.push(0);
  }
  return { pos: Int32Array.from(pos), voiced: Uint8Array.from(voiced) };
}

export type OnsetKind = 'none' | 'voiceless' | 'sonorant';

export function onsetKind(initial: string): OnsetKind {
  if (initial === '') return 'none';
  return ['m', 'n', 'l', 'r'].includes(initial) ? 'sonorant' : 'voiceless';
}

export interface SyllableAudio {
  samples: Float32Array;
  marks: Marks;
  /** Where the consonant ends and the vowel part begins, in samples. */
  boundary: number;
  /** Where voicing ends, in samples. */
  voicedEnd: number;
  /** Pitch of the vowel part, as [sample, Hz] pairs. */
  melody: [number, number][];
  /** Share of the vowel with clean, regular voicing (0–1). Creaky takes score low. */
  clarity: number;
}

interface Seg {
  a: number;
  b: number;
  loud: number;
}

function voicedSegments(f0: Float32Array, rms: Float32Array): Seg[] {
  const segs: Seg[] = [];
  for (let f = 0; f < f0.length; ) {
    if (!f0[f]) {
      f++;
      continue;
    }
    let g = f;
    let loud = 0;
    while (g < f0.length && f0[g]) loud = Math.max(loud, rms[g++]);
    segs.push({ a: f, b: g - 1, loud });
    f = g;
  }
  return segs;
}

/** Analyze a clip that holds exactly one syllable. Trims silence at both ends. */
export function analyzeSyllable(raw: Float32Array, kind: OnsetKind, fixedBoundary?: number): SyllableAudio {
  const x0 = highpass(raw);
  const pre = trackPitch(x0);
  let peak = 0;
  for (const r of pre.rms) if (r > peak) peak = r;
  // Trim: consonants can be quiet, so the front threshold is low.
  let a = 0;
  const loud = (f: number, k: number) => (pre.rms[f] ?? 0) > peak * k;
  const frames = pre.rms.length;
  while (a < frames - 4 && !(loud(a, 0.02) && loud(a + 1, 0.02) && loud(a + 2, 0.02) && loud(a + 3, 0.02))) a++;
  // A click before a long silence is not part of the syllable.
  let z = frames - 1;
  while (z > a + 10 && !loud(z, 0.03)) z--;
  const from = fixedBoundary === undefined ? Math.max(0, (a - 1) * HOP) : 0;
  const to = fixedBoundary === undefined ? Math.min(raw.length, (z + 2) * HOP) : raw.length;
  const samples = x0.slice(from, to);
  const fade = Math.min(48, samples.length >> 2);
  for (let i = 0; i < fade; i++) {
    samples[i] *= i / fade;
    samples[samples.length - 1 - i] *= i / fade;
  }
  const { f0, rms } = trackPitch(samples);
  let top = 0;
  for (const r of rms) if (r > top) top = r;
  // The vowel runs from the first solid voiced stretch to the last one.
  const segs = voicedSegments(f0, rms);
  const solid = segs.filter((s) => s.b - s.a >= 6 && s.loud > top * 0.18);
  const v0 = solid.length ? solid[0].a : 0;
  const v1 = solid.length ? solid[solid.length - 1].b : f0.length - 1;
  // Anything the tracker called voiced outside the vowel is consonant noise or reverb.
  f0.fill(0, 0, v0);
  f0.fill(0, v1 + 1);
  const melodyF0 = new Float32Array(f0);
  // Creaky voice in tone 3 defeats pitch tracking, but it is still voice: interpolate across it.
  for (let f = v0 + 1, last = v0; f <= v1; f++) {
    if (!melodyF0[f]) continue;
    for (let k = last + 1; k < f; k++) {
      const w = (k - last) / (f - last);
      f0[k] = Math.exp(Math.log(melodyF0[last]) * (1 - w) + Math.log(melodyF0[f]) * w);
    }
    last = f;
  }

  let boundary: number;
  if (fixedBoundary !== undefined) boundary = Math.min(samples.length - HOP, Math.max(0, fixedBoundary));
  else if (kind === 'none') boundary = 0;
  else if (kind === 'voiceless') boundary = v0 * HOP;
  else boundary = sonorantBoundary(samples, v0, v1);
  const marks = pitchMarks(samples, f0);
  const melody: [number, number][] = [];
  for (let f = Math.max(v0, Math.floor(boundary / HOP)); f <= v1; f++) if (melodyF0[f]) melody.push([f * HOP, melodyF0[f]]);
  const voicedEnd = Math.min(samples.length, (v1 + 1) * HOP);
  const tail = Math.max(1, (samples.length - boundary) / HOP - 8);
  const clarity = Math.min(1, melody.length / tail);
  return { samples, marks, boundary, voicedEnd, melody, clarity };
}

/** m, n, l and r are voiced; the vowel starts where energy above 700 Hz jumps. */
function sonorantBoundary(x: Float32Array, v0: number, v1: number): number {
  const high = highpass(highpass(x, 700), 700);
  const e = (f: number) => {
    let s = 0;
    for (let i = f * HOP - HOP; i < f * HOP + HOP; i++) s += (high[i] ?? 0) ** 2;
    return 10 * Math.log10(s / (2 * HOP) + 1e-8);
  };
  const lo = v0 + 8;
  const hi = Math.min(v1 - 10, v0 + 40);
  let arg = v0 + 14;
  let best = 2.5;
  for (let f = lo; f <= hi; f++) {
    const rise = (e(f + 2) + e(f + 3)) / 2 - (e(f - 2) + e(f - 3)) / 2;
    if (rise > best) {
      best = rise;
      arg = f;
    }
  }
  return Math.max(0, arg) * HOP;
}
