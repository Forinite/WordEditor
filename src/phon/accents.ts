import type { Final, Initial, Phones } from './syllables.ts';
import type { ToneSystemId } from './tones.ts';

export interface SoundRules {
  /** zh ch sh → z c s */
  flattenRetroflex: boolean;
  /** z c s → zh ch sh */
  curlDentals: boolean;
  /** -ing → -in, -eng → -en */
  frontNasals: boolean;
  /** -ang → -an */
  frontAng: boolean;
  /** n- → l- */
  nToL: boolean;
  /** hu- → f- */
  huToF: boolean;
  /** f- → hu- */
  fToHu: boolean;
  /** r- → l- */
  rToL: boolean;
  /** x q → sh ch, ü → u */
  english: boolean;
}

export const NO_RULES: SoundRules = {
  flattenRetroflex: false, curlDentals: false, frontNasals: false, frontAng: false,
  nToL: false, huToF: false, fToHu: false, rToL: false, english: false,
};

export const RULE_INFO: { key: keyof SoundRules; label: string; example: string }[] = [
  { key: 'flattenRetroflex', label: 'zh, ch, sh become z, c, s', example: 'Zhāng sounds like Zāng' },
  { key: 'curlDentals', label: 'z, c, s become zh, ch, sh', example: 'Sòng sounds like Shòng' },
  { key: 'frontNasals', label: '-ing and -eng become -in and -en', example: 'Míng sounds like Mín' },
  { key: 'frontAng', label: '-ang becomes -an', example: 'Wáng sounds like Wán' },
  { key: 'nToL', label: 'n becomes l', example: 'Nán sounds like Lán' },
  { key: 'huToF', label: 'hu- becomes f-', example: 'Huáng sounds like Fáng' },
  { key: 'fToHu', label: 'f- becomes hu-', example: 'Fāng sounds like Huāng' },
  { key: 'rToL', label: 'r becomes l', example: 'Róng sounds like Lóng' },
  { key: 'english', label: 'English habits: x, q, ü become sh, ch, oo', example: 'Xú sounds like Shú' },
];

export interface AccentPreset {
  id: string;
  name: string;
  detail: string;
  tones: ToneSystemId;
  rules: Partial<SoundRules>;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'standard', name: 'Standard', detail: 'Broadcast Mandarin, the dictionary pronunciation', tones: 'standard', rules: {} },
  { id: 'taiwan', name: 'Taiwan', detail: 'Softer zh ch sh, third tone stays low, narrower pitch', tones: 'taiwan', rules: { flattenRetroflex: true, frontNasals: true } },
  { id: 'south', name: 'Southern', detail: 'Standard tones with z c s for zh ch sh, and -in for -ing', tones: 'standard', rules: { flattenRetroflex: true, frontNasals: true, rToL: true } },
  { id: 'chengdu', name: 'Chengdu', detail: 'Sichuan tones, with n and l merged', tones: 'chengdu', rules: { flattenRetroflex: true, frontNasals: true, nToL: true } },
  { id: 'xian', name: "Xi'an", detail: 'Guanzhong tones: first falls low, fourth stays level', tones: 'xian', rules: {} },
  { id: 'jinan', name: 'Jinan', detail: 'Shandong tones: first dips, third is high and level', tones: 'jinan', rules: {} },
  { id: 'tianjin', name: 'Tianjin', detail: 'First tone is low, z c s for zh ch sh', tones: 'tianjin', rules: { flattenRetroflex: true } },
  { id: 'english', name: 'English speaker', detail: 'No tones, x and q said as sh and ch', tones: 'flat', rules: { english: true } },
];

const FLAT: Partial<Record<Initial, Initial>> = { zh: 'z', ch: 'c', sh: 's' };
const CURL: Partial<Record<Initial, Initial>> = { z: 'zh', c: 'ch', s: 'sh' };

/** The same tongue position with (true) or without (false) the retroflex curl. */
export function curlPartner(i: Initial): Initial | null {
  return FLAT[i] ?? CURL[i] ?? null;
}
export const isCurled = (i: Initial): boolean => i in FLAT;

/** Move an initial while keeping the vowel legal for it (zhi's vowel is not zi's vowel). */
export function withInitial(p: Phones, initial: Initial): Phones {
  let final: Final = p.final;
  const buzz = final === 'ir' || final === 'iz';
  if (['zh', 'ch', 'sh', 'r'].includes(initial)) {
    if (buzz || final === 'i') final = 'ir';
  } else if (['z', 'c', 's'].includes(initial)) {
    if (buzz || final === 'i') final = 'iz';
  } else if (buzz) {
    final = 'i';
  }
  return { initial, final };
}

export function applyRules(p: Phones, r: SoundRules): Phones {
  let { initial, final } = p;
  const swap = (to: Initial) => {
    const next = withInitial({ initial, final }, to);
    initial = next.initial;
    final = next.final;
  };
  if (r.english) {
    if (initial === 'x') initial = 'sh';
    else if (initial === 'q') initial = 'ch';
    else if (initial === 'c') swap('s');
    if (final === 'v') final = 'u';
    else if (final === 'van') final = 'uan';
    else if (final === 'vn') final = 'un';
  }
  if (r.flattenRetroflex && FLAT[initial]) swap(FLAT[initial]!);
  else if (r.curlDentals && CURL[initial]) swap(CURL[initial]!);
  if (r.frontNasals) {
    if (final === 'ing') final = 'in';
    if (final === 'eng') final = 'en';
    if (final === 'ueng') final = 'un';
  }
  if (r.frontAng) {
    if (final === 'ang') final = 'an';
    if (final === 'iang') final = 'ian';
    if (final === 'uang') final = 'uan';
  }
  if (r.nToL && initial === 'n') initial = 'l';
  if (r.rToL && initial === 'r') swap('l');
  if (r.huToF && initial === 'h' && final.startsWith('u')) {
    initial = 'f';
    if (final === 'ua') final = 'a';
    if (final === 'uan') final = 'an';
    if (final === 'uang') final = 'ang';
    if (final === 'un') final = 'en';
    if (final === 'ui') final = 'ei';
    if (final === 'uo') final = 'o';
  } else if (r.fToHu && initial === 'f') {
    initial = 'h';
    if (final === 'a') final = 'ua';
    if (final === 'an') final = 'uan';
    if (final === 'ang') final = 'uang';
    if (final === 'en') final = 'un';
    if (final === 'ei') final = 'ui';
    if (final === 'o') final = 'uo';
  }
  return { initial, final };
}
