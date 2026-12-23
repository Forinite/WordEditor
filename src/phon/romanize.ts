import type { Final, Initial, Phones, Tone } from './syllables.ts';

const IPA_INITIAL: Record<Initial, string> = {
  '': '', b: 'p', p: 'pʰ', m: 'm', f: 'f', d: 't', t: 'tʰ', n: 'n', l: 'l', g: 'k', k: 'kʰ', h: 'x',
  j: 'tɕ', q: 'tɕʰ', x: 'ɕ', zh: 'ʈʂ', ch: 'ʈʂʰ', sh: 'ʂ', r: 'ɻ', z: 'ts', c: 'tsʰ', s: 's',
};
const IPA_FINAL: Record<Final, string> = {
  a: 'a', o: 'wo', e: 'ɤ', eh: 'ɛ', ai: 'ai̯', ei: 'ei̯', ao: 'au̯', ou: 'ou̯', an: 'an', en: 'ən',
  ang: 'aŋ', eng: 'əŋ', ong: 'ʊŋ', er: 'ɚ', ir: 'ɻ̩', iz: 'ɹ̩', i: 'i', ia: 'ja', ie: 'jɛ', iao: 'jau̯',
  iu: 'jou̯', ian: 'jɛn', in: 'in', iang: 'jaŋ', ing: 'iŋ', iong: 'jʊŋ', u: 'u', ua: 'wa', uo: 'wo',
  uai: 'wai̯', ui: 'wei̯', uan: 'wan', un: 'wən', uang: 'waŋ', ueng: 'wəŋ', v: 'y', ve: 'ɥɛ',
  van: 'ɥɛn', vn: 'yn',
};
const TONE_LETTERS = ['', '˩', '˨', '˧', '˦', '˥'];

/** Turn pitch levels (1–5) into IPA tone letters, e.g. [2,1,4] → ˨˩˦. */
export function toneLetters(levels: number[]): string {
  return levels.map((l) => TONE_LETTERS[Math.min(5, Math.max(1, Math.round(l)))]).join('');
}

export function ipaOf(p: Phones, levels: number[], erhua = false): string {
  return IPA_INITIAL[p.initial] + IPA_FINAL[p.final] + (erhua ? '˞' : '') + toneLetters(levels);
}
export const ipaInitial = (i: Initial): string => IPA_INITIAL[i];
export const ipaFinal = (f: Final): string => IPA_FINAL[f];

const ZY_INITIAL: Record<Initial, string> = {
  '': '', b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ', h: 'ㄏ',
  j: 'ㄐ', q: 'ㄑ', x: 'ㄒ', zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', r: 'ㄖ', z: 'ㄗ', c: 'ㄘ', s: 'ㄙ',
};
const ZY_FINAL: Record<Final, string> = {
  a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', eh: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ',
  eng: 'ㄥ', ong: 'ㄨㄥ', er: 'ㄦ', ir: '', iz: '', i: 'ㄧ', ia: 'ㄧㄚ', ie: 'ㄧㄝ', iao: 'ㄧㄠ', iu: 'ㄧㄡ',
  ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ', u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ',
  ui: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uang: 'ㄨㄤ', ueng: 'ㄨㄥ', v: 'ㄩ', ve: 'ㄩㄝ', van: 'ㄩㄢ', vn: 'ㄩㄣ',
};
export function zhuyinOf(p: Phones, tone: Tone): string {
  const body = ZY_INITIAL[p.initial] + ZY_FINAL[p.final];
  return tone === 0 ? '˙' + body : body + ['', '', 'ˊ', 'ˇ', 'ˋ'][tone];
}

const WG_INITIAL: Record<Initial, string> = {
  '': '', b: 'p', p: 'pʻ', m: 'm', f: 'f', d: 't', t: 'tʻ', n: 'n', l: 'l', g: 'k', k: 'kʻ', h: 'h',
  j: 'ch', q: 'chʻ', x: 'hs', zh: 'ch', ch: 'chʻ', sh: 'sh', r: 'j', z: 'ts', c: 'tsʻ', s: 's',
};
const WG_FINAL: Record<Final, string> = {
  a: 'a', o: 'o', e: 'ê', eh: 'eh', ai: 'ai', ei: 'ei', ao: 'ao', ou: 'ou', an: 'an', en: 'ên', ang: 'ang',
  eng: 'êng', ong: 'ung', er: 'êrh', ir: 'ih', iz: 'ŭ', i: 'i', ia: 'ia', ie: 'ieh', iao: 'iao', iu: 'iu',
  ian: 'ien', in: 'in', iang: 'iang', ing: 'ing', iong: 'iung', u: 'u', ua: 'ua', uo: 'o', uai: 'uai',
  ui: 'ui', uan: 'uan', un: 'un', uang: 'uang', ueng: 'wêng', v: 'ü', ve: 'üeh', van: 'üan', vn: 'ün',
};
const WG_ZERO: Partial<Record<Final, string>> = {
  i: 'i', ia: 'ya', ie: 'yeh', iao: 'yao', iu: 'yu', ian: 'yen', in: 'yin', iang: 'yang', ing: 'ying',
  iong: 'yung', u: 'wu', ua: 'wa', uo: 'wo', uai: 'wai', ui: 'wei', uan: 'wan', un: 'wên', uang: 'wang',
  ueng: 'wêng', v: 'yü', ve: 'yüeh', van: 'yüan', vn: 'yün',
};
const SUPER = ['⁵', '¹', '²', '³', '⁴'];
export function wadeGilesOf(p: Phones, tone: Tone): string {
  const { initial, final } = p;
  let s: string;
  if (initial === '') s = WG_ZERO[final] ?? WG_FINAL[final];
  else if (final === 'iz') s = { z: 'tzŭ', c: 'tzʻŭ', s: 'ssŭ' }[initial as string] ?? WG_INITIAL[initial] + 'ŭ';
  else {
    let f = WG_FINAL[final];
    if ('gkh'.includes(initial)) {
      if (final === 'e') f = 'o';
      if (final === 'uo') f = 'uo';
      if (final === 'ui' && initial !== 'h') f = 'uei';
    }
    if (initial === 'sh' && final === 'uo') f = 'uo';
    s = WG_INITIAL[initial] + f;
  }
  return s + SUPER[tone];
}

const EN_INITIAL: Record<Initial, string> = {
  '': '', b: 'b', p: 'p', m: 'm', f: 'f', d: 'd', t: 't', n: 'n', l: 'l', g: 'g', k: 'k', h: 'h',
  j: 'j', q: 'ch', x: 'sh', zh: 'j', ch: 'ch', sh: 'sh', r: 'r', z: 'dz', c: 'ts', s: 's',
};
const EN_FINAL: Record<Final, string> = {
  a: 'ah', o: 'waw', e: 'uh', eh: 'eh', ai: 'igh', ei: 'ay', ao: 'ow', ou: 'oh', an: 'ahn', en: 'un', ang: 'ahng',
  eng: 'ung', ong: 'oong', er: 'ar', ir: 'rr', iz: 'uh', i: 'ee', ia: 'yah', ie: 'yeh', iao: 'yow', iu: 'yoh',
  ian: 'yen', in: 'een', iang: 'yahng', ing: 'eeng', iong: 'yoong', u: 'oo', ua: 'wah', uo: 'waw', uai: 'why',
  ui: 'way', uan: 'wahn', un: 'wun', uang: 'wahng', ueng: 'wung', v: 'yoo', ve: 'yweh', van: 'ywen', vn: 'yoon',
};
/** A rough spelling an English reader can say aloud. Tones are not included. */
export function respell(p: Phones): string {
  if (p.initial === '') {
    if (p.final === 'i') return 'yee';
    if (p.final === 'in') return 'yeen';
    if (p.final === 'ing') return 'yeeng';
    if (p.final === 'u') return 'woo';
    if (p.final === 'ai') return 'eye';
  }
  if (p.initial === 'r' && p.final === 'ir') return 'rr';
  return EN_INITIAL[p.initial] + EN_FINAL[p.final];
}
