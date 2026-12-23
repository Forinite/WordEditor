/** The voice bank: recorded syllables grouped into one binary file per initial. */
import { decodeAdpcm, encodeAdpcm } from './adpcm.ts';
import type { SyllableAudio } from './analyze.ts';
import { isStandard, spell, type Initial, type Phones } from '../phon/syllables.ts';

export type SpeakerId = 'wang' | 'tan';
export type Take = 1 | 2 | 3 | 4;

export interface BankIndex {
  /** chunk name → { syllable: takes } where takes is a string such as "1234". */
  chunks: Record<string, Record<string, string>>;
  bytes: Record<string, number>;
}

interface Entry {
  k: string;
  n: number;
  b: number;
  ve: number;
  c: number;
  a: number;
  m: number;
  mc: number;
  mel: number[];
}

export const chunkName = (i: Initial): string => (i === '' ? 'zero' : i);

export function packChunk(items: [string, SyllableAudio][]): Uint8Array {
  const parts: Uint8Array[] = [];
  let off = 0;
  const push = (b: Uint8Array) => {
    const at = off;
    parts.push(b);
    off += b.length;
    return at;
  };
  const entries: Entry[] = items.map(([k, s]) => {
    const a = push(encodeAdpcm(s.samples));
    const mk = new Uint8Array(s.marks.pos.length * 2);
    let prev = 0;
    s.marks.pos.forEach((p, i) => {
      const d = (p - prev) | (s.marks.voiced[i] ? 0x8000 : 0);
      mk[i * 2] = d & 255;
      mk[i * 2 + 1] = d >> 8;
      prev = p;
    });
    const m = push(mk);
    const mel: number[] = [];
    s.melody.forEach(([p, hz], i) => {
      if (i % 3 === 0 || i === s.melody.length - 1) mel.push(p, Math.round(hz * 10) / 10);
    });
    return { k, n: s.samples.length, b: s.boundary, ve: s.voicedEnd, c: Math.round(s.clarity * 100) / 100, a, m, mc: s.marks.pos.length, mel };
  });
  const head = new TextEncoder().encode(JSON.stringify(entries));
  const out = new Uint8Array(4 + head.length + off);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

class Chunk {
  private entries = new Map<string, Entry>();
  private base: number;
  private cache = new Map<string, SyllableAudio>();
  private bytes: Uint8Array;
  constructor(buf: ArrayBuffer) {
    this.bytes = new Uint8Array(buf);
    const len = new DataView(buf).getUint32(0, true);
    this.base = 4 + len;
    const list = JSON.parse(new TextDecoder().decode(this.bytes.subarray(4, 4 + len))) as Entry[];
    for (const e of list) this.entries.set(e.k, e);
  }
  clarity(k: string): number {
    return this.entries.get(k)?.c ?? 0;
  }
  get(k: string): SyllableAudio | null {
    const hit = this.cache.get(k);
    if (hit) return hit;
    const e = this.entries.get(k);
    if (!e) return null;
    const pos = new Int32Array(e.mc);
    const voiced = new Uint8Array(e.mc);
    let p = 0;
    for (let i = 0; i < e.mc; i++) {
      const d = this.bytes[this.base + e.m + i * 2] | (this.bytes[this.base + e.m + i * 2 + 1] << 8);
      p += d & 0x7fff;
      pos[i] = p;
      voiced[i] = d >> 15;
    }
    const melody: [number, number][] = [];
    for (let i = 0; i < e.mel.length; i += 2) melody.push([e.mel[i], e.mel[i + 1]]);
    const s: SyllableAudio = {
      samples: decodeAdpcm(this.bytes, this.base + e.a, e.n),
      marks: { pos, voiced }, boundary: e.b, voicedEnd: e.ve, melody, clarity: e.c,
    };
    this.cache.set(k, s);
    return s;
  }
}

export type Fetcher = (path: string) => Promise<ArrayBuffer>;

export class VoiceBank {
  private chunks = new Map<string, Chunk>();
  private loading = new Map<string, Promise<void>>();
  readonly index: Record<SpeakerId, BankIndex>;
  private fetcher: Fetcher;

  constructor(index: Record<SpeakerId, BankIndex>, fetcher: Fetcher) {
    this.index = index;
    this.fetcher = fetcher;
  }

  /** Which takes exist for a syllable, without loading audio. */
  takes(sp: SpeakerId, p: Phones): Take[] {
    if (!isStandard(p)) return [];
    const list = this.index[sp].chunks[chunkName(p.initial)]?.[spell(p, { v: true })];
    return list ? ([...list].map(Number) as Take[]) : [];
  }

  has(sp: SpeakerId, p: Phones): boolean {
    return this.takes(sp, p).length > 0;
  }

  ready(sp: SpeakerId, i: Initial): boolean {
    return this.chunks.has(`${sp}/${chunkName(i)}`);
  }

  load(sp: SpeakerId, i: Initial): Promise<void> {
    const id = `${sp}/${chunkName(i)}`;
    if (this.chunks.has(id)) return Promise.resolve();
    const going = this.loading.get(id);
    if (going) return going;
    const job = this.fetcher(`voices/${id}.bin`).then(
      (buf) => {
        this.chunks.set(id, new Chunk(buf));
        this.loading.delete(id);
      },
      (err) => {
        this.loading.delete(id);
        throw err;
      },
    );
    this.loading.set(id, job);
    return job;
  }

  clarity(sp: SpeakerId, p: Phones, take: Take): number {
    return this.chunks.get(`${sp}/${chunkName(p.initial)}`)?.clarity(spell(p, { v: true }) + take) ?? 0;
  }

  get(sp: SpeakerId, p: Phones, take: Take): SyllableAudio | null {
    return this.chunks.get(`${sp}/${chunkName(p.initial)}`)?.get(spell(p, { v: true }) + take) ?? null;
  }

  totalBytes(sp: SpeakerId): number {
    return Object.values(this.index[sp].bytes).reduce((a, b) => a + b, 0);
  }

  async loadAll(sp: SpeakerId, onProgress?: (done: number, total: number) => void): Promise<void> {
    const names = Object.keys(this.index[sp].chunks);
    let done = 0;
    for (const n of names) {
      await this.load(sp, (n === 'zero' ? '' : n) as Initial);
      onProgress?.(++done, names.length);
    }
  }
}
