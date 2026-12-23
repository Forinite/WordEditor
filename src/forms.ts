/** Written forms of a name, for copying and exporting. */
import { ipaOf, respell, wadeGilesOf, zhuyinOf } from './phon/romanize.ts';
import { numberedKey, pinyinOf, spell, type Phones, type Tone } from './phon/syllables.ts';
import { levelsOf } from './phon/tones.ts';
import type { Project } from './model.ts';
import type { Spoken } from './resolve.ts';

const cap = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** Join syllables as names are written: Surname Givenname, with an apostrophe before a, o, e. */
function join(parts: string[], phones: Phones[], surnameLen: number): string {
  const word = (from: number, to: number) => {
    let w = '';
    for (let i = from; i < to; i++) w += (i > from && phones[i].initial === '' && /^[aoe]/.test(phones[i].final) ? '’' : '') + parts[i];
    return cap(w);
  };
  const n = parts.length;
  return surnameLen > 0 && surnameLen < n ? `${word(0, surnameLen)} ${word(surnameLen, n)}` : word(0, n);
}

export interface NameForms {
  hanzi: string;
  pinyin: string;
  plain: string;
  numbered: string;
  ipa: string;
  zhuyin: string;
  wadeGiles: string;
  respelling: string;
}

export function formsOf(p: Project, spoken: Spoken[]): NameForms {
  const s = p.syllables;
  return {
    hanzi: s.map((x) => x.hanzi).join(''),
    pinyin: join(s.map((x) => pinyinOf(x, x.tone) + (x.erhua ? 'r' : '')), s, p.surnameLen),
    plain: join(s.map((x) => spell(x) + (x.erhua ? 'r' : '')), s, p.surnameLen),
    numbered: s.map((x) => numberedKey(x, x.tone)).join(' '),
    ipa: `[${spoken.map((x) => ipaOf(x.phones, levelsOf(x.contour), x.src.erhua)).join('.')}]`,
    zhuyin: s.map((x) => zhuyinOf(x, x.tone)).join(' '),
    wadeGiles: ((): string => {
      const parts = s.map((x) => wadeGilesOf(x, x.tone));
      const k = p.surnameLen > 0 && p.surnameLen < s.length ? p.surnameLen : 0;
      return (k ? cap(parts.slice(0, k).join('-')) + ' ' : '') + cap(parts.slice(k).join('-'));
    })(),
    respelling: spoken.map((x) => respell(x.phones)).join('-'),
  };
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const escapeHtml = xml;

export type SsmlVendor = 'azure' | 'google' | 'polly';
/** SSML that makes a cloud voice read the name with these sounds and tones. Drawn curves cannot be expressed in SSML. */
export function ssmlOf(p: Project, spoken: Spoken[], vendor: SsmlVendor): string {
  const shown = xml(p.syllables.map((s) => s.hanzi).join('') || formsOf(p, spoken).plain);
  const syl = spoken.map((s) => ({ base: spell(s.src, { v: true }), tone: (s.src.tone || 5) as Tone | 5 }));
  if (vendor === 'azure') {
    const ph = syl.map((s) => `${s.base} ${s.tone}`).join(' ');
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN">\n  <voice name="zh-CN-XiaoxiaoNeural">\n    <phoneme alphabet="sapi" ph="${ph}">${shown}</phoneme>\n  </voice>\n</speak>`;
  }
  const ph = syl.map((s) => `${s.base}${s.tone}`);
  if (vendor === 'google') return `<speak>\n  <phoneme alphabet="pinyin" ph="${ph.join(' ')}">${shown}</phoneme>\n</speak>`;
  return `<speak>\n  <phoneme alphabet="x-amazon-pinyin" ph="${ph.join('-')}">${shown}</phoneme>\n</speak>`;
}
