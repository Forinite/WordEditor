/** Project files and share links. Input from both is untrusted, so everything is checked and clamped. */
import { NO_RULES, type SoundRules } from '../phon/accents.ts';
import { FINALS, INITIALS, type Final, type Initial, type Tone } from '../phon/syllables.ts';
import { MAX_SYLLABLES, readingsFor } from '../phon/names.ts';
import { TONE_SYSTEMS, V_MAX, V_MIN, type Pt, type ToneSystemId } from '../phon/tones.ts';
import { SPEAKERS } from '../engine/render.ts';
import type { SpeakerId } from '../engine/bank.ts';
import type { ClipRef, Project, Syllable } from '../model.ts';
import { defaultAccent, defaultVoice, uid } from '../project.ts';

type Loose = Record<string, unknown>;
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const orNull = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function points(v: unknown, lo: number, hi: number): Pt[] | null {
  if (!Array.isArray(v)) return null;
  const out = v
    .slice(0, 24)
    .map((p) => (Array.isArray(p) ? { t: p[0], v: p[1] } : (p as Loose)))
    .filter((p) => p && typeof p.t === 'number' && typeof p.v === 'number')
    .map((p) => ({ t: num(p.t, 0, 1, 0), v: num(p.v, lo, hi, 0) }))
    .sort((a, b) => a.t - b.t);
  if (out.length < 2) return null;
  out[0].t = 0;
  out[out.length - 1].t = 1;
  return out;
}

export function cleanProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Loose;
  if (!Array.isArray(r.syllables)) return null;
  const syllables: Syllable[] = [];
  for (const x of r.syllables.slice(0, MAX_SYLLABLES) as Loose[]) {
    if (!x || !(INITIALS as readonly unknown[]).includes(x.initial) || !(FINALS as readonly unknown[]).includes(x.final)) continue;
    const tone = num(x.tone, 0, 4, 1);
    const me = { initial: x.initial as Initial, final: x.final as Final, tone: Math.round(tone) as Tone };
    const hanzi = [...text(x.hanzi, 4)][0] ?? '';
    const readings = hanzi ? readingsFor(hanzi) : [];
    const c = x.clip as Loose | null | undefined;
    let clip: ClipRef | null = null;
    if (c && typeof c.clipId === 'string') {
      const start = Math.round(num(c.start, 0, 1e7, 0));
      const end = Math.round(num(c.end, 0, 1e7, 0));
      if (end - start > 480) clip = { clipId: c.clipId, start, end, boundary: Math.round(num(c.boundary, 0, end - start, 0)) };
    }
    const take = x.take;
    syllables.push({
      id: uid(), hanzi, ...me, readings: readings.length ? readings : [me], toneGiven: true,
      contour: points(x.contour, V_MIN, V_MAX), loudness: points(x.loudness, -30, 9),
      dur: orNull(x.dur, 80, 2000), onset: orNull(x.onset, 0, 800), gap: orNull(x.gap, -200, 1000), gain: num(x.gain, -24, 12, 0),
      curl: orNull(x.curl, 0, 100), erhua: x.erhua === true,
      take: take === 1 || take === 2 || take === 3 || take === 4 ? take : 'auto', clip,
    });
  }
  if (!syllables.length) return null;
  const v = (r.voice ?? {}) as Loose;
  const a = (r.accent ?? {}) as Loose;
  const dv = defaultVoice();
  const speaker = (typeof v.speaker === 'string' && Object.hasOwn(SPEAKERS, v.speaker) ? v.speaker : 'wang') as SpeakerId;
  const rules = { ...NO_RULES };
  for (const k of Object.keys(rules) as (keyof SoundRules)[]) rules[k] = (a.rules as Loose | undefined)?.[k] === true;
  const now = Date.now();
  return {
    id: text(r.id, 40) || uid(), text: text(r.text, 60), surnameLen: Math.round(num(r.surnameLen, 0, syllables.length, 1)), syllables,
    voice: {
      speaker, register: num(v.register, 60, 420, SPEAKERS[speaker].register), range: num(v.range, 0, 24, dv.range), size: num(v.size, 0.7, 1.4, 1),
      breath: num(v.breath, 0, 1, 0), speed: num(v.speed, 0.4, 2, 1), glide: num(v.glide, 0, 1, dv.glide),
    },
    accent: {
      preset: text(a.preset, 20) || defaultAccent().preset,
      tones: (typeof a.tones === 'string' && Object.hasOwn(TONE_SYSTEMS, a.tones) ? a.tones : 'standard') as ToneSystemId,
      rules, sandhi: a.sandhi === 'linked' || a.sandhi === 'off' ? a.sandhi : 'phrase',
    },
    notes: text(r.notes, 2000), createdAt: num(r.createdAt, 0, 1e14, now), updatedAt: num(r.updatedAt, 0, 1e14, now),
  };
}

const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit = 2e6): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, BufferSource>).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) throw new Error('too large');
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Drop everything a link does not need. Recordings never go into a link. */
function slim(p: Project): unknown {
  const pts = (v: Pt[] | null) => v?.map((q) => [Math.round(q.t * 1000) / 1000, Math.round(q.v * 100) / 100]);
  return {
    text: p.text, surnameLen: p.surnameLen, voice: p.voice, accent: p.accent, notes: p.notes || undefined,
    syllables: p.syllables.map((s) => ({
      hanzi: s.hanzi || undefined, initial: s.initial, final: s.final, tone: s.tone, contour: pts(s.contour), loudness: pts(s.loudness),
      dur: s.dur ?? undefined, onset: s.onset ?? undefined, gap: s.gap ?? undefined, gain: s.gain || undefined, curl: s.curl ?? undefined,
      erhua: s.erhua || undefined, take: s.take === 'auto' ? undefined : s.take,
    })),
  };
}

export async function shareHash(p: Project): Promise<string> {
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(slim(p))), new CompressionStream('deflate-raw'));
  return '#n=' + b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function readShareHash(hash: string): Promise<Project | null> {
  const m = /^#n=([\w-]+)$/.exec(hash);
  if (!m) return null;
  try {
    const bytes = await pipe(unb64(m[1].replace(/-/g, '+').replace(/_/g, '/')), new DecompressionStream('deflate-raw'), 2e5);
    const p = cleanProject(JSON.parse(new TextDecoder().decode(bytes)));
    return p && { ...p, id: uid(), createdAt: Date.now(), updatedAt: Date.now() };
  } catch {
    return null;
  }
}

export interface ProjectFile {
  app: 'mingyin';
  version: 1;
  names: Project[];
  /** Recordings as base64 16-bit PCM at 24 kHz. */
  clips: Record<string, string>;
}

export function toFile(names: Project[], clips: ReadonlyMap<string, Float32Array>): string {
  const out: ProjectFile = { app: 'mingyin', version: 1, names, clips: {} };
  for (const n of names) {
    for (const s of n.syllables) {
      const data = s.clip && clips.get(s.clip.clipId);
      if (!s.clip || !data || out.clips[s.clip.clipId]) continue;
      const pcm = Int16Array.from(data, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
      out.clips[s.clip.clipId] = b64(new Uint8Array(pcm.buffer));
    }
  }
  return JSON.stringify(out, null, 1);
}

export function fromFile(raw: string): { names: Project[]; clips: Map<string, Float32Array> } | null {
  try {
    const f = JSON.parse(raw) as Partial<ProjectFile>;
    if (f.app !== 'mingyin' || !Array.isArray(f.names)) return null;
    const clips = new Map<string, Float32Array>();
    for (const [id, data] of Object.entries(f.clips ?? {})) {
      const bytes = unb64(data);
      clips.set(id, Float32Array.from(new Int16Array(bytes.buffer, 0, bytes.length >> 1), (v) => v / 32767));
    }
    const names = f.names.map(cleanProject).filter((p): p is Project => !!p);
    for (const n of names) for (const s of n.syllables) if (s.clip && !clips.has(s.clip.clipId)) s.clip = null;
    return names.length ? { names, clips } : null;
  } catch {
    return null;
  }
}

/** Where links should point. The desktop app has no web address of its own, so its build is told one. */
export function linkBase(): string | null {
  const set = import.meta.env.VITE_PUBLIC_URL as string | undefined;
  if (set) return set;
  return location.protocol.startsWith('http') ? location.href.split('#')[0] : null;
}
