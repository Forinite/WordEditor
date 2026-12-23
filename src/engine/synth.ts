/**
 * Pitch-synchronous overlap-add synthesis. Each glottal cycle of the recording is lifted
 * out and laid down again at a new time and spacing, which changes pitch and length
 * while leaving the voice itself intact.
 */
import { HOP, SR, type SyllableAudio } from './analyze.ts';

export interface SyllablePlan {
  /** Where the consonant comes from. Often the same recording as the vowel. */
  onset: SyllableAudio;
  rhyme: SyllableAudio;
  /** Second consonant mixed in, 0–1. */
  blend?: { audio: SyllableAudio; amount: number };
  /** r-coloured recording faded in over the end of the vowel. */
  erhua?: SyllableAudio;
  /** Output lengths in samples. */
  onsetLen: number;
  rhymeLen: number;
  /** Target pitch in Hz at an output sample, counted from the syllable start. */
  f0: (u: number) => number;
  size: number;
  /** True for m, n, l, r, whose consonant carries pitch. */
  voicedOnset: boolean;
}

export const PAD = 480;

/** Small deterministic noise source, so the same settings always render the same audio. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function nearestMark(pos: Int32Array, at: number): number {
  let lo = 0;
  let hi = pos.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pos[mid] <= at) lo = mid;
    else hi = mid;
  }
  return at - pos[lo] <= pos[hi] - at ? lo : hi;
}

/** Window table lookup is measurably faster than Math.cos per sample. */
const HANN = Float32Array.from({ length: 1025 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 1024));

/** Add one windowed grain centred on `centre` in the source to `out` at `at`. */
function grain(
  out: Float32Array, at: number, x: Float32Array, centre: number,
  left: number, right: number, size: number, gain: number,
): void {
  if (gain <= 1e-4) return;
  const a = Math.max(0, Math.ceil(at - left));
  const b = Math.min(out.length - 1, Math.floor(at + right));
  const n = x.length;
  for (let i = a; i <= b; i++) {
    const u = i - at;
    const w = HANN[Math.min(1024, Math.round((Math.abs(u) / (u < 0 ? left : right)) * 1024))];
    const s = centre + u * size;
    const k = Math.floor(s);
    if (k < 0 || k + 1 >= n) continue;
    const f = s - k;
    out[i] += (x[k] * (1 - f) + x[k + 1] * f) * w * gain;
  }
}

function voicedGrain(out: Float32Array, at: number, a: SyllableAudio, srcPos: number, period: number, size: number, gain: number): void {
  const { pos } = a.marks;
  const m = nearestMark(pos, srcPos);
  const left = m > 0 ? pos[m] - pos[m - 1] : HOP;
  const right = m < pos.length - 1 ? pos[m + 1] - pos[m] : HOP;
  const own = (left + right) / 2;
  // Closer pulses add energy; this keeps loudness steady as pitch moves.
  const g = gain * Math.sqrt(Math.min(4, Math.max(0.25, period / own)));
  grain(out, at, a.samples, pos[m], left / size, right / size, size, g);
}

/** Render one syllable. Index PAD in the result is the syllable's start. */
export function synthSyllable(p: SyllablePlan): Float32Array {
  const total = p.onsetLen + p.rhymeLen;
  const out = new Float32Array(total + PAD * 2);
  const rand = rng(Math.round(p.onsetLen * 7 + p.rhymeLen));
  const burst = p.voicedOnset ? 0 : Math.min(0.012 * SR, p.onset.boundary * 0.5, p.onsetLen * 0.5);
  const warpOnset = (u: number, a: SyllableAudio) =>
    u <= burst || p.onsetLen <= burst ? u : burst + ((u - burst) * (a.boundary - burst)) / (p.onsetLen - burst);
  const r = p.rhyme;
  const rStart = r.boundary;
  const rEnd = Math.min(r.samples.length, Math.max(rStart + HOP * 4, r.voicedEnd));
  const rate = (rEnd - rStart) / p.rhymeLen;
  const spliced = p.onset !== p.rhyme;
  const spliceLen = p.voicedOnset ? 0.03 * SR : 0.012 * SR;
  const er = p.erhua;
  const erRate = er ? (er.voicedEnd - er.boundary) / p.rhymeLen : 0;

  let u = 0;
  let k = 0;
  while (u < total) {
    const inRhyme = u >= p.onsetLen;
    const voiced = inRhyme || p.voicedOnset;
    if (!voiced) {
      const stretch = p.onsetLen / Math.max(1, p.onset.boundary);
      const src = warpOnset(u, p.onset);
      // Repeating the same slice of noise would buzz, so wander a little when stretching.
      const wander = stretch > 1.1 && u > burst ? (rand() - 0.5) * 0.008 * SR * Math.min(1, stretch - 1) : 0;
      const amt = p.blend?.amount ?? 0;
      grain(out, PAD + u, p.onset.samples, src + wander, HOP, HOP, p.size, Math.sqrt(1 - amt));
      if (p.blend) grain(out, PAD + u, p.blend.audio.samples, warpOnset(u, p.blend.audio) + wander, HOP, HOP, p.size, Math.sqrt(amt));
      const next = u + HOP;
      if (next >= p.onsetLen) {
        // Land the first voiced pulse where the recording has one.
        const m = nearestMark(r.marks.pos, rStart + HOP * 0.5);
        u = Math.max(u + HOP * 0.5, Math.min(next + HOP, p.onsetLen + Math.max(0, r.marks.pos[m] - rStart) / rate));
      } else u = next;
      continue;
    }
    const flutter = 0.004 * Math.sin(k * 0.61) + 0.003 * Math.sin(k * 0.23 + 1);
    k++;
    const hz = Math.min(700, Math.max(50, p.f0(u) * (1 + flutter)));
    const period = SR / hz;
    if (!inRhyme) {
      voicedGrain(out, PAD + u, p.onset, (u * p.onset.boundary) / Math.max(1, p.onsetLen), period, p.size, 1);
    } else {
      const v = u - p.onsetLen;
      const src = rStart + v * rate;
      const join = spliced && p.onsetLen > 0 ? Math.min(1, v / spliceLen) : 1;
      const erMix = er ? smooth((v / p.rhymeLen - 0.35) / 0.4) : 0;
      voicedGrain(out, PAD + u, r, src, period, p.size, join * Math.sqrt(1 - erMix));
      if (join < 1) voicedGrain(out, PAD + u, p.onset, p.onset.boundary + v, period, p.size, 1 - join);
      if (er && erMix > 0) voicedGrain(out, PAD + u, er, er.boundary + v * erRate, period, p.size, Math.sqrt(erMix));
    }
    u += period;
  }
  return out;
}

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
