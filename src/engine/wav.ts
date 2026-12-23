export function encodeWav(x: Float32Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + x.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + x.length * 2, true);
  tag(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true);
  return out;
}

/** Band-limited resampling (windowed sinc), for exporting at 44.1 or 48 kHz. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const ratio = from / to;
  const cut = Math.min(1, to / from) * 0.97;
  const HALF = 24;
  const reach = HALF / Math.min(1, to / from);
  const out = new Float32Array(Math.round(x.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const c = i * ratio;
    let s = 0;
    for (let k = Math.ceil(c - reach); k <= c + reach; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = (c - k) * cut;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * (c - k)) / reach);
      s += x[k] * cut * (d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d)) * w;
    }
    out[i] = s;
  }
  return out;
}
