import type { Tone } from './syllables.ts';

/** t runs 0→1 across the vowel part of the syllable; v is pitch on Chao's 1–5 scale. */
export interface Pt {
  t: number;
  v: number;
}

export const V_MIN = 0.4;
export const V_MAX = 5.6;

export type ToneSystemId = 'standard' | 'taiwan' | 'chengdu' | 'xian' | 'jinan' | 'tianjin' | 'flat';

export interface ToneSystem {
  id: ToneSystemId;
  name: string;
  /** Pitch levels for tones 1–4. */
  levels: [string, string, string, string];
  /** Tone 3 when another syllable follows. */
  half3: string;
  sandhi33: boolean;
}

export const TONE_SYSTEMS: Record<ToneSystemId, ToneSystem> = {
  standard: { id: 'standard', name: 'Standard Mandarin', levels: ['55', '35', '214', '51'], half3: '21', sandhi33: true },
  taiwan: { id: 'taiwan', name: 'Taiwan', levels: ['44', '323', '312', '52'], half3: '31', sandhi33: true },
  chengdu: { id: 'chengdu', name: 'Chengdu', levels: ['55', '21', '53', '213'], half3: '53', sandhi33: false },
  xian: { id: 'xian', name: "Xi'an", levels: ['21', '24', '53', '44'], half3: '53', sandhi33: false },
  jinan: { id: 'jinan', name: 'Jinan', levels: ['213', '42', '55', '21'], half3: '55', sandhi33: false },
  tianjin: { id: 'tianjin', name: 'Tianjin', levels: ['21', '45', '213', '53'], half3: '21', sandhi33: true },
  flat: { id: 'flat', name: 'No tones', levels: ['33', '33', '33', '33'], half3: '33', sandhi33: false },
};

/** Hand-tuned curves for the common shapes, so they sound less mechanical than straight lines. */
const SHAPES: Record<string, Pt[]> = {
  '55': [{ t: 0, v: 4.8 }, { t: 0.5, v: 4.95 }, { t: 1, v: 4.85 }],
  '35': [{ t: 0, v: 3 }, { t: 0.3, v: 2.95 }, { t: 1, v: 5 }],
  '214': [{ t: 0, v: 2.3 }, { t: 0.35, v: 1.15 }, { t: 0.6, v: 1.1 }, { t: 1, v: 3.7 }],
  '21': [{ t: 0, v: 2.4 }, { t: 0.55, v: 1.2 }, { t: 1, v: 1 }],
  '51': [{ t: 0, v: 4.9 }, { t: 0.18, v: 4.9 }, { t: 1, v: 1.1 }],
};

export function shapeFromLevels(levels: string): Pt[] {
  if (SHAPES[levels]) return SHAPES[levels].map((p) => ({ ...p }));
  const n = levels.length;
  return [...levels].map((d, i) => ({ t: n === 1 ? 0 : i / (n - 1), v: Number(d) }));
}

/** A neutral tone takes its height from the tone before it. */
export function neutralLevels(prev: Tone | null): string {
  switch (prev) {
    case 1: return '21';
    case 2: return '32';
    case 3: return '44';
    case 4: return '11';
    default: return '32';
  }
}

/** Read a curve at t with a shape-preserving (no overshoot) cubic. */
export function curveAt(pts: Pt[], t: number): number {
  const n = pts.length;
  if (n === 0) return 3;
  if (n === 1 || t <= pts[0].t) return pts[0].v;
  if (t >= pts[n - 1].t) return pts[n - 1].v;
  let i = 0;
  while (i < n - 2 && t > pts[i + 1].t) i++;
  const h = Math.max(1e-6, pts[i + 1].t - pts[i].t);
  const m0 = slopeAt(pts, i);
  const m1 = slopeAt(pts, i + 1);
  const s = (t - pts[i].t) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * pts[i].v + (s3 - 2 * s2 + s) * h * m0 +
    (-2 * s3 + 3 * s2) * pts[i + 1].v + (s3 - s2) * h * m1;
}

function slopeAt(pts: Pt[], i: number): number {
  const n = pts.length;
  const sec = (k: number) => (pts[k + 1].v - pts[k].v) / Math.max(1e-6, pts[k + 1].t - pts[k].t);
  if (i === 0) return sec(0);
  if (i === n - 1) return sec(n - 2);
  const a = sec(i - 1);
  const b = sec(i);
  if (a * b <= 0) return 0;
  return (2 * a * b) / (a + b);
}

/** Summarize a curve as whole pitch levels, e.g. [2,1,4]. */
export function levelsOf(pts: Pt[]): number[] {
  const at = (t: number) => Math.min(5, Math.max(1, Math.round(curveAt(pts, t))));
  const a = at(0);
  const z = at(1);
  let extV = curveAt(pts, 0);
  const lo = Math.min(curveAt(pts, 0), curveAt(pts, 1));
  const hi = Math.max(curveAt(pts, 0), curveAt(pts, 1));
  let dev = 0;
  for (let t = 0.1; t < 0.95; t += 0.05) {
    const v = curveAt(pts, t);
    const d = v < lo ? lo - v : v > hi ? v - hi : 0;
    if (d > dev) {
      dev = d;
      extV = v;
    }
  }
  if (dev > 0.55) {
    const ext = Math.min(5, Math.max(1, Math.round(extV)));
    if (ext !== a && ext !== z) return [a, ext, z];
    if (ext !== a || ext !== z) return ext === a ? [a, z] : [a, ext];
  }
  return [a, z];
}

/** Name the Mandarin tone a drawn curve is closest to. */
export function closestTone(pts: Pt[]): { tone: Tone; distance: number } {
  let best: { tone: Tone; distance: number } = { tone: 1, distance: Infinity };
  const candidates: [Tone, string][] = [[1, '55'], [2, '35'], [3, '214'], [3, '21'], [4, '51'], [4, '53']];
  for (const [tone, lv] of candidates) {
    const ref = shapeFromLevels(lv);
    let sum = 0;
    for (let k = 0; k <= 20; k++) {
      const d = curveAt(pts, k / 20) - curveAt(ref, k / 20);
      sum += d * d;
    }
    const distance = Math.sqrt(sum / 21);
    if (distance < best.distance) best = { tone, distance };
  }
  return best;
}

/** Thin a dense curve to a handful of draggable points (Ramer–Douglas–Peucker). */
export function simplify(pts: Pt[], eps = 0.12, max = 8): Pt[] {
  const run = (a: number, b: number, e: number, keep: Set<number>) => {
    let worst = -1;
    let dist = e;
    for (let i = a + 1; i < b; i++) {
      const f = (pts[i].t - pts[a].t) / Math.max(1e-6, pts[b].t - pts[a].t);
      const d = Math.abs(pts[i].v - (pts[a].v + f * (pts[b].v - pts[a].v)));
      if (d > dist) {
        dist = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep.add(worst);
      run(a, worst, e, keep);
      run(worst, b, e, keep);
    }
  };
  if (pts.length <= 2) return pts.map((p) => ({ ...p }));
  let e = eps;
  for (;;) {
    const keep = new Set([0, pts.length - 1]);
    run(0, pts.length - 1, e, keep);
    if (keep.size <= max) return [...keep].sort((a, b) => a - b).map((i) => ({ ...pts[i] }));
    e *= 1.35;
  }
}
