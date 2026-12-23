/** Judges a recorded attempt against the target, one syllable at a time. */
import { pitchCurve, type Alignment } from './align.ts';
import type { Rendered } from './render.ts';
import { curveAt, type Pt } from '../phon/tones.ts';

export type Verdict = 'close' | 'near' | 'off' | 'unheard';
export interface SyllableResult {
  verdict: Verdict;
  /** 0–100. */
  score: number;
  hint: string;
  /** The attempt on the five-level scale. */
  curve: Pt[];
}
export interface Attempt {
  results: SyllableResult[];
  score: number;
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

export function compare(al: Alignment, ref: Rendered): Attempt {
  const curves = al.syllables.map((s) => pitchCurve(al.f0, s.boundary, s.end));
  // Fit the speaker's own pitch range to the target's, so a deep voice is not marked wrong.
  const xs: number[] = [];
  const ys: number[] = [];
  curves.forEach((c, i) => {
    if (c.length < 6) return;
    for (let k = 1; k < 10; k++) {
      xs.push(Math.log2(curveAt(c, k / 10)));
      ys.push(curveAt(ref.layout[i].heard, k / 10));
    }
  });
  const mx = mean(xs);
  const my = mean(ys);
  const spread = Math.sqrt(mean(xs.map((x) => (x - mx) ** 2)));
  const want = Math.sqrt(mean(ys.map((y) => (y - my) ** 2)));
  // Levels per octave. Kept within human bounds so a monotone attempt still reads as monotone.
  const slope = Math.min(6, Math.max(2.8, spread > 0.01 ? want / spread : 4));
  const results = curves.map((c, i): SyllableResult => {
    if (c.length < 6) return { verdict: 'unheard', score: 0, hint: 'Could not hear a clear pitch here. Try closer to the microphone.', curve: [] };
    const curve = c.map((p) => ({ t: p.t, v: my + (Math.log2(p.v) - mx) * slope }));
    const target = ref.layout[i].heard;
    const T = Array.from({ length: 17 }, (_, k) => 0.06 + (k / 16) * 0.88);
    const a = T.map((t) => curveAt(curve, t));
    const b = T.map((t) => curveAt(target, t));
    const ma = mean(a);
    const mb = mean(b);
    const shape = Math.sqrt(mean(a.map((v, k) => (v - ma - (b[k] - mb)) ** 2)));
    const height = Math.abs(ma - mb);
    const err = shape + height * 0.45;
    const score = Math.round(100 * Math.exp(-((err / 1.55) ** 2)));
    const verdict: Verdict = score >= 75 ? 'close' : score >= 45 ? 'near' : 'off';
    return { verdict, score, hint: hint(a, b, verdict), curve };
  });
  const heard = results.filter((r) => r.verdict !== 'unheard');
  return { results, score: heard.length ? Math.round(mean(results.map((r) => r.score))) : 0 };
}

function hint(a: number[], b: number[], verdict: Verdict): string {
  if (verdict === 'close') return 'Matches the target.';
  const move = (v: number[]) => v[v.length - 1] - v[0];
  const da = move(a);
  const db = move(b);
  const la = Math.min(...a);
  const lb = Math.min(...b);
  if (db > 1.2 && da < db * 0.5) return da < -0.5 ? 'Yours falls. Let the pitch rise to the end.' : 'Rise more. End clearly higher than you start.';
  if (db < -1.2 && da > db * 0.5) return da > 0.5 ? 'Yours rises. Start high and drop.' : 'Fall further. Start high and drop all the way down.';
  if (lb < 1.7 && la > lb + 0.9) return 'Go lower. This syllable sits at the bottom of your voice.';
  if (Math.abs(db) < 0.8 && Math.abs(da) > 1.3) return da > 0 ? 'Hold it level. Yours climbs.' : 'Hold it level. Yours drops.';
  const d = mean(a) - mean(b);
  if (d > 0.8) return 'Start lower. The shape is right but it sits too high.';
  if (d < -0.8) return 'Start higher. The shape is right but it sits too low.';
  return 'Nearly there. Follow the curve more closely.';
}
