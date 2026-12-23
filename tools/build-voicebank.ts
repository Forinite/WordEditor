/**
 * Rebuilds public/voices from the audio-cmn recordings (CC BY-SA 4.0).
 *
 *   git clone --depth 1 https://github.com/hugolpz/audio-cmn
 *   npm run voicebank -- ./audio-cmn
 *
 * Needs ffmpeg on the PATH. The generated files are committed, so you only need
 * this if you change the analysis code or want to add a speaker.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { polyphonic } from 'pinyin-pro';
import { analyzeSyllable, onsetKind, SR, type SyllableAudio } from '../src/engine/analyze.ts';
import { chunkName, packChunk, type BankIndex, type SpeakerId } from '../src/engine/bank.ts';
import { INITIALS, isStandard, parseSyllable, readToned, spell } from '../src/phon/syllables.ts';

const src = resolve(process.argv[2] ?? 'audio-cmn');
if (!existsSync(join(src, '64k/syllabs'))) {
  console.error(`No recordings found in ${src}. Clone https://github.com/hugolpz/audio-cmn first.`);
  process.exit(1);
}
const outDir = resolve(import.meta.dirname, '../public/voices');

function decode(path: string): Float32Array {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1e8 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

/** Bring every syllable to the same vowel loudness, leaving headroom for peaks. */
function level(s: SyllableAudio): void {
  let e = 0;
  for (let i = s.boundary; i < s.voicedEnd; i++) e += s.samples[i] ** 2;
  const rms = Math.sqrt(e / Math.max(1, s.voicedEnd - s.boundary));
  let peak = 0;
  for (const v of s.samples) peak = Math.max(peak, Math.abs(v));
  const g = Math.min(0.13 / (rms + 1e-6), 0.95 / (peak + 1e-6));
  for (let i = 0; i < s.samples.length; i++) s.samples[i] *= g;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

type Bank = Map<string, Map<string, SyllableAudio>>; // syllable → take → audio

function collect(files: [string, string][]): Bank {
  const bank: Bank = new Map();
  for (const [key, path] of files) {
    const syl = key.slice(0, -1);
    const take = key.slice(-1);
    const p = parseSyllable(syl);
    if (!p || !isStandard(p)) continue;
    const a = analyzeSyllable(decode(path), onsetKind(p.initial));
    if (a.melody.length < 10 || a.samples.length < SR * 0.12) continue;
    level(a);
    const spelled = spell(p, { v: true });
    const slot = bank.get(spelled) ?? new Map<string, SyllableAudio>();
    const old = slot.get(take);
    if (!old || a.clarity > old.clarity + 0.02) slot.set(take, a);
    bank.set(spelled, slot);
  }
  // A consonant far longer than in the speaker's other takes is a segmentation slip.
  for (const takes of bank.values()) {
    if (takes.size < 3) continue;
    const mid = median([...takes.values()].map((t) => t.boundary));
    for (const t of takes.values()) {
      if (t.boundary > mid * 1.8 + 0.04 * SR) t.clarity = Math.min(t.clarity, 0.3);
    }
  }
  return bank;
}

function write(id: SpeakerId, bank: Bank): BankIndex {
  mkdirSync(join(outDir, id), { recursive: true });
  const index: BankIndex = { chunks: {}, bytes: {} };
  for (const initial of INITIALS) {
    const name = chunkName(initial);
    const items: [string, SyllableAudio][] = [];
    const listing: Record<string, string> = {};
    for (const [syl, takes] of [...bank].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (parseSyllable(syl)!.initial !== initial) continue;
      const keys = [...takes.keys()].sort();
      listing[syl] = keys.join('');
      for (const t of keys) items.push([syl + t, takes.get(t)!]);
    }
    if (!items.length) continue;
    const bytes = packChunk(items);
    writeFileSync(join(outDir, id, `${name}.bin`), bytes);
    index.chunks[name] = listing;
    index.bytes[name] = bytes.length;
  }
  const total = Object.values(index.bytes).reduce((a, b) => a + b, 0);
  const count = [...bank.values()].reduce((a, t) => a + t.size, 0);
  console.log(`${id}: ${bank.size} syllables, ${count} takes, ${(total / 1e6).toFixed(1)} MB`);
  return index;
}

const sylDir = join(src, '64k/syllabs');
const wang = readdirSync(sylDir)
  .filter((f) => /^cmn-[a-z]+[1-4]\.mp3$/.test(f) && f !== 'cmn-jv1.mp3')
  .map((f): [string, string] => [f.slice(4, -4), join(sylDir, f)]);

// The second speaker recorded words; single characters with one possible reading are safe to use.
const hskDir = join(src, '96k/hsk');
const tan: [string, string][] = [];
for (const f of readdirSync(hskDir)) {
  const m = /^cmn-(\p{Script=Han})\.mp3$/u.exec(f);
  if (!m) continue;
  const readings = polyphonic(m[1], { type: 'array', toneType: 'num' })[0] ?? [];
  if (readings.length !== 1) continue;
  const { base, tone } = readToned(readings[0]);
  if (tone && parseSyllable(base)) tan.push([spell(parseSyllable(base)!, { v: true }) + tone, join(hskDir, f)]);
}

const index = { wang: write('wang', collect(wang)), tan: write('tan', collect(tan)) };
mkdirSync(resolve(import.meta.dirname, '../src/engine'), { recursive: true });
writeFileSync(resolve(import.meta.dirname, '../src/engine/voice-index.json'), JSON.stringify(index));
