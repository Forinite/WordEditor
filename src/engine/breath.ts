/** Breathiness and whisper: re-excite the vocal tract filter with noise. */
import { rng } from './synth.ts';

const ORDER = 26;
const FRAME = 600;
const STEP = 300;

function lpc(x: Float32Array, at: number): { a: Float64Array; gain: number } {
  const w = new Float64Array(FRAME);
  let prev = 0;
  for (let i = 0; i < FRAME; i++) {
    const s = x[at + i] ?? 0;
    w[i] = (s - 0.9 * prev) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
    prev = s;
  }
  const r = new Float64Array(ORDER + 1);
  for (let k = 0; k <= ORDER; k++) for (let i = k; i < FRAME; i++) r[k] += w[i] * w[i - k];
  const a = new Float64Array(ORDER + 1);
  a[0] = 1;
  if (r[0] < 1e-7) return { a, gain: 0 };
  let e = r[0] * 1.0005;
  const tmp = new Float64Array(ORDER + 1);
  for (let i = 1; i <= ORDER; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / e;
    tmp.set(a);
    for (let j = 1; j < i; j++) a[j] = tmp[j] + k * tmp[i - j];
    a[i] = k;
    e *= 1 - k * k;
  }
  return { a, gain: Math.sqrt(e / (FRAME * 0.375)) };
}

/** amount 0 leaves the voice alone; 1 is a full whisper. */
export function addBreath(x: Float32Array, amount: number): Float32Array {
  if (amount <= 0.005) return x;
  const out = new Float32Array(x.length);
  const rand = rng(20240607);
  const noise = new Float32Array(x.length + FRAME);
  for (let i = 0; i < noise.length; i++) noise[i] = (rand() + rand() + rand() - 1.5) * 2;
  const buf = new Float64Array(FRAME);
  for (let at = -STEP; at < x.length; at += STEP) {
    const { a, gain } = lpc(x, at);
    if (!gain) continue;
    let de = 0;
    for (let i = 0; i < FRAME; i++) {
      let y = noise[at + i + STEP] * gain;
      for (let j = 1; j <= ORDER && j <= i; j++) y -= a[j] * buf[i - j];
      buf[i] = y;
      // Undo the pre-emphasis only partly: breath noise sits higher than voice.
      de = y + 0.75 * de;
      const k = at + i;
      if (k >= 0 && k < out.length) out[k] += de * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
    }
  }
  const dry = Math.cos((amount * Math.PI) / 2);
  const wet = Math.sin((amount * Math.PI) / 2) * 1.1;
  for (let i = 0; i < x.length; i++) out[i] = x[i] * dry + out[i] * wet;
  return out;
}

