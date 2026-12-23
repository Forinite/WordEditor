/**
 * IMA ADPCM, 4 bits per sample. Chosen for the voice bank because it is sample-accurate
 * (MP3 decoders add delay that would misplace pitch marks), decodes in a few lines and
 * works the same in browsers, workers and Node.
 */
const STEPS = new Int32Array([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
  130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166,
  1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845,
  8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]);
const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];

const clampIdx = (i: number) => (i < 0 ? 0 : i > 88 ? 88 : i);
const clamp16 = (v: number) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

function delta(code: number, step: number): number {
  let d = step >> 3;
  if (code & 4) d += step;
  if (code & 2) d += step >> 1;
  if (code & 1) d += step >> 2;
  return code & 8 ? -d : d;
}

/** Encode with a small look-ahead search, which lowers noise by a few dB over plain IMA. */
export function encodeAdpcm(x: Float32Array): Uint8Array {
  const out = new Uint8Array((x.length + 1) >> 1);
  interface Path { pred: number; idx: number; err: number; codes: number[] }
  const BEAM = 8;
  const DEPTH = 24;
  let beam: Path[] = [{ pred: 0, idx: 0, err: 0, codes: [] }];
  let written = 0;
  const emit = (code: number) => {
    out[written >> 1] |= written & 1 ? code << 4 : code;
    written++;
  };
  for (let n = 0; n < x.length; n++) {
    const s = clamp16(Math.round(x[n] * 32767));
    const next: Path[] = [];
    for (const p of beam) {
      const step = STEPS[p.idx];
      const diff = s - p.pred;
      const sign = diff < 0 ? 8 : 0;
      const guess = Math.min(7, Math.floor((Math.abs(diff) * 4) / step));
      for (let c = Math.max(0, guess - 1); c <= Math.min(7, guess + 1); c++) {
        const code = c | sign;
        const pred = clamp16(p.pred + delta(code, step));
        const e = s - pred;
        next.push({ pred, idx: clampIdx(p.idx + INDEX[c]), err: p.err + e * e, codes: [...p.codes, code] });
      }
    }
    next.sort((a, b) => a.err - b.err);
    const seen = new Set<number>();
    beam = [];
    for (const p of next) {
      const key = p.pred * 100 + p.idx;
      if (seen.has(key)) continue;
      seen.add(key);
      beam.push(p);
      if (beam.length === BEAM) break;
    }
    if (beam[0].codes.length > DEPTH) {
      const code = beam[0].codes[0];
      emit(code);
      beam = beam.filter((p) => p.codes[0] === code);
      for (const p of beam) p.codes.shift();
    }
  }
  for (const c of beam[0].codes) emit(c);
  return out;
}

export function decodeAdpcm(bytes: Uint8Array, offset: number, samples: number): Float32Array {
  const out = new Float32Array(samples);
  let pred = 0;
  let idx = 0;
  for (let n = 0; n < samples; n++) {
    const b = bytes[offset + (n >> 1)];
    const code = n & 1 ? b >> 4 : b & 15;
    pred = clamp16(pred + delta(code, STEPS[idx]));
    idx = clampIdx(idx + INDEX[code & 7]);
    out[n] = pred / 32767;
  }
  return out;
}
