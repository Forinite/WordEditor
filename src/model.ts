import type { SoundRules } from './phon/accents.ts';
import type { Phones, Tone } from './phon/syllables.ts';
import type { Pt, ToneSystemId } from './phon/tones.ts';
import type { Reading } from './phon/names.ts';
import type { SpeakerId, Take } from './engine/bank.ts';

export interface ClipRef {
  clipId: string;
  /** Samples at 24 kHz within the recording. */
  start: number;
  end: number;
  /** Consonant/vowel boundary, relative to start. */
  boundary: number;
}

export interface Syllable extends Phones {
  id: string;
  hanzi: string;
  /** The dictionary tone, before sandhi or accent. */
  tone: Tone;
  readings: Reading[];
  toneGiven: boolean;
  /** Hand-drawn pitch. null follows the tone. */
  contour: Pt[] | null;
  /** Hand-drawn loudness in dB. null is even. */
  loudness: Pt[] | null;
  /** Whole-syllable length in ms; null is automatic. */
  dur: number | null;
  /** Consonant length in ms; null is automatic. */
  onset: number | null;
  /** Silence before the syllable in ms (negative overlaps); null is automatic. */
  gap: number | null;
  gain: number;
  /** Tongue curl for zh/ch/sh/z/c/s, 0 flat to 100 curled. null follows the consonant. */
  curl: number | null;
  erhua: boolean;
  take: 'auto' | Take;
  clip: ClipRef | null;
}

export interface VoiceSettings {
  speaker: SpeakerId;
  /** Hz at the middle of the five-level scale. */
  register: number;
  /** Semitones between level 1 and level 5. */
  range: number;
  /** Vocal tract scale: above 1 sounds smaller, below 1 larger. */
  size: number;
  breath: number;
  speed: number;
  /** How much each tone glides into the next, 0–1. */
  glide: number;
}

export type SandhiMode = 'phrase' | 'linked' | 'off';

export interface AccentSettings {
  preset: string;
  tones: ToneSystemId;
  rules: SoundRules;
  sandhi: SandhiMode;
}

export interface Project {
  id: string;
  text: string;
  surnameLen: number;
  syllables: Syllable[];
  voice: VoiceSettings;
  accent: AccentSettings;
  notes: string;
  createdAt: number;
  updatedAt: number;
}
