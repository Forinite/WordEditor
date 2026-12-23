/** Turns what the person set (a Project) into what will be spoken. */
import { applyRules, curlPartner, isCurled, withInitial } from './phon/accents.ts';
import type { Phones, Tone } from './phon/syllables.ts';
import { neutralLevels, shapeFromLevels, TONE_SYSTEMS, type Pt } from './phon/tones.ts';
import type { Project, Syllable } from './model.ts';

export interface Spoken {
  src: Syllable;
  phones: Phones;
  /** Consonant to blend in, for a tongue position between two sounds. */
  blend: { phones: Phones; amount: number } | null;
  tone: Tone;
  /** Pitch levels the tone stands for, e.g. "214". */
  levels: string;
  contour: Pt[];
  /** Why the spoken form differs from the dictionary form, for display. */
  notes: string[];
  last: boolean;
}

/**
 * Third-tone sandhi. "phrase" respects the surname/given-name split, so 李小勇 is
 * lǐ xiáo yǒng; "linked" runs the whole name together, giving lí xiáo yǒng.
 */
export function sandhiTones(tones: Tone[], surnameLen: number, mode: 'phrase' | 'linked' | 'off'): Tone[] {
  const out = [...tones];
  if (mode === 'off') return out;
  const n = tones.length;
  if (mode === 'linked') {
    for (let i = 0; i < n - 1; i++) if (tones[i] === 3 && tones[i + 1] === 3) out[i] = 2;
    return out;
  }
  const groups: [number, number][] = surnameLen > 0 && surnameLen < n ? [[0, surnameLen], [surnameLen, n]] : [[0, n]];
  for (const [a, b] of groups) for (let i = a; i < b - 1; i++) if (tones[i] === 3 && tones[i + 1] === 3) out[i] = 2;
  // Across the boundary the rule applies to whatever is still a third tone.
  for (let i = 0; i < n - 1; i++) if (out[i] === 3 && out[i + 1] === 3) out[i] = 2;
  return out;
}

export function resolveProject(p: Project): Spoken[] {
  const sys = TONE_SYSTEMS[p.accent.tones];
  const dict = p.syllables.map((s) => s.tone);
  const tones = sys.sandhi33 ? sandhiTones(dict, p.surnameLen, p.accent.sandhi) : dict;
  return p.syllables.map((s, i) => {
    const notes: string[] = [];
    let phones: Phones = applyRules({ initial: s.initial, final: s.final }, p.accent.rules);
    if (phones.initial !== s.initial || phones.final !== s.final) notes.push('accent');
    let blend: Spoken['blend'] = null;
    const partner = curlPartner(phones.initial);
    if (s.curl !== null && partner) {
      const full = isCurled(phones.initial) ? 100 : 0;
      const away = Math.abs(s.curl - full) / 100;
      const other = withInitial(phones, partner);
      if (away > 0.98) phones = other;
      else if (away > 0.5) {
        blend = { phones, amount: 1 - away };
        phones = other;
      } else if (away > 0.02) blend = { phones: other, amount: away };
    }
    const last = i === p.syllables.length - 1;
    const tone = tones[i];
    if (tone !== s.tone) notes.push('sandhi');
    const levels =
      tone === 0 ? neutralLevels(i > 0 ? tones[i - 1] : null)
      : tone === 3 && !last ? sys.half3
      : sys.levels[tone - 1];
    return {
      src: s, phones, blend, tone, levels, notes, last,
      contour: s.contour ?? shapeFromLevels(levels),
    };
  });
}
