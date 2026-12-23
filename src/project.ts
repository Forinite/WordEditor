import { NO_RULES } from './phon/accents.ts';
import { parseName, type ParsedName, type ParsedSyllable } from './phon/names.ts';
import { SPEAKERS } from './engine/render.ts';
import type { AccentSettings, Project, Syllable, VoiceSettings } from './model.ts';

export const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const defaultVoice = (): VoiceSettings => ({
  speaker: 'wang', register: SPEAKERS.wang.register, range: SPEAKERS.wang.range, size: 1, breath: 0, speed: 1, glide: 0.75,
});
export const defaultAccent = (): AccentSettings => ({ preset: 'standard', tones: 'standard', rules: { ...NO_RULES }, sandhi: 'phrase' });

export function makeSyllable(p: ParsedSyllable): Syllable {
  return {
    id: uid(), hanzi: p.hanzi, initial: p.initial, final: p.final, tone: p.tone, readings: p.readings, toneGiven: p.toneGiven,
    contour: null, loudness: null, dur: null, onset: null, gap: null, gain: 0, curl: null, erhua: false, take: 'auto', clip: null,
  };
}

export function projectFromParsed(text: string, parsed: ParsedName): Project {
  const now = Date.now();
  return {
    id: uid(), text: text.trim(), surnameLen: parsed.surnameLen, syllables: parsed.syllables.map(makeSyllable),
    voice: defaultVoice(), accent: defaultAccent(), notes: '', createdAt: now, updatedAt: now,
  };
}

export const projectFromText = (text: string): Project => projectFromParsed(text, parseName(text));

/** Remove hand edits from a syllable but keep which sounds it is made of. */
export function resetShape(s: Syllable): Syllable {
  return { ...s, contour: null, loudness: null, dur: null, onset: null, gap: null, gain: 0, curl: null, take: 'auto' };
}

/** The same name with every edit removed, for before/after listening. */
export function dictionaryVersion(p: Project): Project {
  return {
    ...p,
    syllables: p.syllables.map((s) => {
      const r = s.readings[0];
      return { ...resetShape(s), ...(r ? { initial: r.initial, final: r.final, tone: r.tone } : {}), erhua: false, clip: null };
    }),
    voice: { ...defaultVoice(), speaker: p.voice.speaker, register: SPEAKERS[p.voice.speaker].register, range: SPEAKERS[p.voice.speaker].range },
    accent: defaultAccent(),
  };
}
