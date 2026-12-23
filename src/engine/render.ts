/** Lays out a whole name in time, picks recordings and renders the audio. */
import { analyzeSyllable, onsetKind, SR, type SyllableAudio } from './analyze.ts';
import { addBreath } from './breath.ts';
import type { SpeakerId, Take, VoiceBank } from './bank.ts';
import { PAD, synthSyllable, type SyllablePlan } from './synth.ts';
import type { Final, Initial, Phones } from '../phon/syllables.ts';
import { curveAt, shapeFromLevels, type Pt } from '../phon/tones.ts';
import type { Project, VoiceSettings } from '../model.ts';
import type { Spoken } from '../resolve.ts';

export interface SpeakerInfo {
  id: SpeakerId;
  name: string;
  detail: string;
  register: number;
  range: number;
}
export const SPEAKERS: Record<SpeakerId, SpeakerInfo> = {
  wang: { id: 'wang', name: 'Chen Wang', detail: 'Clear and bright. Every syllable in all four tones.', register: 224, range: 12 },
  tan: { id: 'tan', name: 'Yue Tan', detail: 'Warmer. Covers most syllables; the rest are built from her other recordings.', register: 214, range: 12 },
};

export type ClipStore = ReadonlyMap<string, Float32Array>;

export interface SyllableLayout {
  /** Seconds from the start of the name. */
  start: number;
  onsetEnd: number;
  end: number;
  onsetMs: number;
  durMs: number;
  gapMs: number;
  take: Take | null;
  /** Built from two recordings because no one says this syllable in Mandarin. */
  spliced: boolean;
  /** Pitch as it will be heard, including the glide from the previous tone. */
  heard: Pt[];
}
export interface Rendered {
  audio: Float32Array;
  sampleRate: number;
  duration: number;
  layout: SyllableLayout[];
}

const STOPS = new Set(['b', 'd', 'g', 'p', 't', 'k', 'j', 'q', 'zh', 'ch', 'z', 'c']);

const RHYME_ORDER: Initial[] = ['', 'd', 'g', 'b', 'zh', 'z', 'j', 'l', 'n', 'h', 'x', 'sh', 's', 't', 'k', 'q', 'ch', 'c', 'm', 'f', 'p', 'r'];
const medial = (f: Final) => (/^[iuv]/.test(f) ? f[0] : f === 'ong' ? 'u' : 'a');

export interface Donors {
  speaker: SpeakerId;
  onset: Phones | null;
  rhyme: Phones;
  spliced: boolean;
}

/** Decide which recorded syllables a sound is built from. */
export function findDonors(bank: VoiceBank, speaker: SpeakerId, p: Phones): Donors {
  if (bank.has(speaker, p)) return { speaker, onset: null, rhyme: p, spliced: false };
  // The second speaker has gaps; borrowing her closest sounds beats switching voices mid-name.
  const rhyme = RHYME_ORDER.map((initial) => ({ initial, final: p.final })).find((q) => bank.has(speaker, q));
  let onset: Phones | null = null;
  if (p.initial !== '') {
    const same = ['an', 'a', 'ang', 'ao', 'e', 'en', 'ai', 'ou', 'i', 'ian', 'iao', 'ie', 'in', 'ing', 'iang', 'iu', 'ia', 'u', 'uan', 'uo', 'ui', 'un', 'ong', 'v', 'van', 've', 'ir', 'iz', 'ei', 'eng'] as Final[];
    const ok = same.map((final) => ({ initial: p.initial, final })).filter((q) => bank.has(speaker, q));
    onset = ok.find((q) => medial(q.final) === medial(p.final)) ?? ok[0] ?? null;
  }
  if (!rhyme || (p.initial !== '' && !onset)) {
    if (speaker !== 'wang') return findDonors(bank, 'wang', p);
    return { speaker, onset: null, rhyme: rhyme ?? { initial: '', final: 'e' }, spliced: true };
  }
  return { speaker, onset, rhyme, spliced: true };
}

const ER: Phones = { initial: '', final: 'er' };
/** The vowel that remains once -r is added: -n and -i endings drop out. */
const ERHUA_BASE: Partial<Record<Final, Final>> = {
  an: 'a', ai: 'a', en: 'e', ei: 'e', ian: 'ia', uan: 'ua', uai: 'ua', van: 've', ir: 'ir', iz: 'iz',
};

function requests(bank: VoiceBank, speaker: SpeakerId, s: Spoken): Donors[] {
  if (s.src.clip) return [];
  let rhyme = s.phones;
  if (s.src.erhua) {
    const f = ERHUA_BASE[rhyme.final];
    if (f && f !== rhyme.final) rhyme = { initial: rhyme.initial, final: f };
  }
  const list = [findDonors(bank, speaker, rhyme)];
  if (s.blend) list.push(findDonors(bank, speaker, s.blend.phones));
  return list;
}

/** Load every recording this name needs. */
export async function prepare(bank: VoiceBank, project: Project, spoken: Spoken[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const s of spoken) {
    for (const d of requests(bank, project.voice.speaker, s)) {
      jobs.push(bank.load(d.speaker, d.rhyme.initial));
      if (d.onset) jobs.push(bank.load(d.speaker, d.onset.initial));
    }
    if (s.src.erhua) jobs.push(bank.load(project.voice.speaker, ''));
  }
  await Promise.all(jobs);
}

export function isPrepared(bank: VoiceBank, project: Project, spoken: Spoken[]): boolean {
  return spoken.every(
    (s) =>
      requests(bank, project.voice.speaker, s).every(
        (d) => bank.ready(d.speaker, d.rhyme.initial) && (!d.onset || bank.ready(d.speaker, d.onset.initial)),
      ) && (!s.src.erhua || bank.ready(project.voice.speaker, '')),
  );
}

export const levelToHz = (v: number, voice: Pick<VoiceSettings, 'register' | 'range'>): number =>
  voice.register * 2 ** ((((v - 3) / 4) * voice.range) / 12);
export const hzToLevel = (hz: number, voice: Pick<VoiceSettings, 'register' | 'range'>): number =>
  3 + ((Math.log2(hz / voice.register) * 12) / voice.range) * 4;

/** The recording's own melody on the five-level scale. */
export function melodyLevels(a: SyllableAudio, ref: Pick<VoiceSettings, 'register' | 'range'>): Pt[] {
  const span = Math.max(1, a.voicedEnd - a.boundary);
  return a.melody.map(([p, hz]) => ({ t: Math.min(1, Math.max(0, (p - a.boundary) / span)), v: hzToLevel(hz, ref) }));
}

/** Pick the take whose own melody needs the least bending, avoiding creaky ones. */
export function chooseTake(bank: VoiceBank, speaker: SpeakerId, p: Phones, target: Pt[], tone: number): Take {
  const takes = bank.takes(speaker, p);
  let best = takes[0];
  let bestCost = Infinity;
  for (const t of takes) {
    const a = bank.get(speaker, p, t);
    if (!a) continue;
    const mel = melodyLevels(a, SPEAKERS[speaker]);
    let d = 0;
    for (const m of mel) d += Math.abs(m.v - curveAt(target, m.t));
    const cost = d / Math.max(1, mel.length) + 4 * Math.max(0, 0.9 - a.clarity) + (t === tone ? 0 : 0.35);
    if (cost < bestCost) {
      bestCost = cost;
      best = t;
    }
  }
  return best;
}

const clipCache = new Map<string, SyllableAudio>();
export function clipAudio(clips: ClipStore, s: Spoken): SyllableAudio | null {
  const c = s.src.clip;
  if (!c) return null;
  const data = clips.get(c.clipId);
  if (!data) return null;
  const key = `${c.clipId}:${c.start}:${c.end}:${c.boundary}`;
  let a = clipCache.get(key);
  if (!a) {
    a = analyzeSyllable(data.slice(c.start, c.end), onsetKind(s.phones.initial), c.boundary);
    if (clipCache.size > 60) clipCache.clear();
    clipCache.set(key, a);
  }
  return a;
}

interface Pieces {
  onset: SyllableAudio;
  rhyme: SyllableAudio;
  blend?: { audio: SyllableAudio; amount: number };
  erhua?: SyllableAudio;
  take: Take | null;
  spliced: boolean;
}

function gather(bank: VoiceBank, clips: ClipStore, speaker: SpeakerId, s: Spoken): Pieces | null {
  const clip = clipAudio(clips, s);
  if (clip) return { onset: clip, rhyme: clip, take: null, spliced: false };
  const [main, alt] = requests(bank, speaker, { ...s, src: { ...s.src, clip: null } });
  // The take follows the tone, not the drawn curve, so the voice does not jump while you drag.
  const base = shapeFromLevels(s.levels);
  const pick = (d: Donors, p: Phones): [SyllableAudio | null, Take] => {
    const want = s.src.take;
    const t = want !== 'auto' && bank.takes(d.speaker, p).includes(want) ? want : chooseTake(bank, d.speaker, p, base, s.tone);
    return [bank.get(d.speaker, p, t), t];
  };
  const [rhyme, take] = pick(main, main.rhyme);
  if (!rhyme) return null;
  const onset = main.onset ? pick(main, main.onset)[0] : rhyme;
  if (!onset) return null;
  const out: Pieces = { onset, rhyme, take, spliced: main.spliced };
  if (s.blend && alt) {
    const [a] = pick(alt, alt.onset ?? alt.rhyme);
    if (a) out.blend = { audio: a, amount: s.blend.amount };
  }
  if (s.src.erhua) {
    const er = bank.takes(speaker, ER);
    const a = bank.get(speaker, ER, er.includes(2) ? 2 : er[0]);
    if (a) out.erhua = a;
  }
  return out;
}

export function autoDuration(s: Spoken): number {
  const base = [150, 290, 300, 280, 260][s.tone];
  if (!s.last) return base;
  return s.tone === 0 ? 190 : s.tone === 3 ? 440 : s.tone === 4 ? 340 : 410;
}

export function autoGap(s: Spoken, index: number): number {
  if (index === 0) return 0;
  if (STOPS.has(s.phones.initial)) return 32;
  if (s.phones.initial === '' || onsetKind(s.phones.initial) === 'sonorant') return -10;
  return 4;
}

/** Render the name. Returns null when recordings are still loading. */
export function render(bank: VoiceBank, clips: ClipStore, project: Project, spoken: Spoken[]): Rendered | null {
  const { voice } = project;
  const ms = SR / 1000;
  const pieces: Pieces[] = [];
  for (const s of spoken) {
    const p = gather(bank, clips, voice.speaker, s);
    if (!p) return null;
    pieces.push(p);
  }
  const layout: SyllableLayout[] = [];
  const placed: { at: number; audio: Float32Array; len: number; onsetLen: number }[] = [];
  let cursor = 0;
  let prevEnd: number | null = null;
  spoken.forEach((s, i) => {
    const pc = pieces[i];
    const kind = onsetKind(s.phones.initial);
    const natural = kind === 'none' ? 0 : pc.onset.boundary / ms;
    const durMs = (s.src.dur ?? autoDuration(s)) / voice.speed;
    const autoOnset = Math.min(natural, 18 + natural * 0.55, 135);
    const onsetMs = kind === 'none' && !s.src.clip ? 0 : Math.min(durMs - 60, Math.max(0, (s.src.onset ?? autoOnset) / voice.speed));
    const gapMs = (s.src.gap ?? autoGap(s, i)) / voice.speed;
    const lead = i === 0 ? 0 : Math.max(-durMs * 0.4, gapMs);
    const at = Math.max(0, cursor + Math.round(lead * ms));
    const onsetLen = Math.round(onsetMs * ms);
    const rhymeLen = Math.max(Math.round(40 * ms), Math.round((durMs - onsetMs) * ms));
    const startV = curveAt(s.contour, 0);
    const diff: number = prevEnd === null ? 0 : prevEnd - startV;
    // Each tone starts from where the last one ended and settles within ~100 ms.
    const carry = (u: number) => {
      const since = Math.max(0, u + (at - cursor)) / SR;
      return diff * voice.glide * Math.exp(-since / 0.055);
    };
    const levelAt = (u: number) => curveAt(s.contour, Math.max(0, (u - onsetLen) / rhymeLen)) + carry(u);
    const plan: SyllablePlan = {
      onset: pc.onset, rhyme: pc.rhyme, blend: pc.blend, erhua: pc.erhua, onsetLen, rhymeLen, size: voice.size,
      voicedOnset: kind === 'sonorant',
      f0: (u) => levelToHz(levelAt(u), voice),
    };
    const audio = synthSyllable(plan);
    const len = onsetLen + rhymeLen;
    shape(audio, s, onsetLen, len);
    placed.push({ at, audio, len, onsetLen });
    const heard: Pt[] = [];
    for (let k = 0; k <= 24; k++) heard.push({ t: k / 24, v: levelAt(onsetLen + (k / 24) * rhymeLen) });
    layout.push({
      start: at / SR, onsetEnd: (at + onsetLen) / SR, end: (at + len) / SR,
      onsetMs: onsetLen / ms, durMs: len / ms, gapMs: i === 0 ? 0 : lead, take: pc.take, spliced: pc.spliced, heard,
    });
    prevEnd = levelAt(len);
    cursor = at + len;
  });

  const tail = Math.round(0.06 * SR);
  let mix = new Float32Array(cursor + tail);
  for (const p of placed) {
    for (let i = 0; i < p.audio.length; i++) {
      const k = p.at - PAD + i;
      if (k >= 0 && k < mix.length) mix[k] += p.audio[i];
    }
  }
  mix = addBreath(mix, voice.breath) as Float32Array<ArrayBuffer>;
  let peak = 0;
  for (const v of mix) if (Math.abs(v) > peak) peak = Math.abs(v);
  if (peak > 0.97) for (let i = 0; i < mix.length; i++) mix[i] *= 0.97 / peak;
  return { audio: mix, sampleRate: SR, duration: mix.length / SR, layout };
}

/** Apply loudness settings and soften the edges. */
function shape(audio: Float32Array, s: Spoken, onsetLen: number, len: number): void {
  const base = 10 ** (s.src.gain / 20);
  const pts = s.src.loudness;
  const fadeOut = Math.min(len * 0.3, (s.last ? 0.045 : 0.014) * SR);
  const fadeIn = onsetLen === 0 ? 0.008 * SR : 0;
  for (let i = 0; i < audio.length; i++) {
    const u = i - PAD;
    let g = base;
    if (pts) g *= 10 ** (curveAt(pts, Math.min(1, Math.max(0, u / len))) / 20);
    if (u > len - fadeOut) g *= u >= len + 0.004 * SR ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (u - (len - fadeOut))) / (fadeOut + 0.004 * SR));
    if (fadeIn && u < fadeIn) g *= Math.max(0, u / fadeIn);
    audio[i] *= g;
  }
}

