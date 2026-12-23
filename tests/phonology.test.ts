import { describe, expect, it } from 'vitest';
import { applyRules, NO_RULES } from '../src/phon/accents.ts';
import { parseName } from '../src/phon/names.ts';
import { ipaOf, respell, wadeGilesOf, zhuyinOf } from '../src/phon/romanize.ts';
import { isStandard, numberedKey, parseSyllable, pinyinOf, spell, SYLLABLES, type Phones, type Tone } from '../src/phon/syllables.ts';
import { closestTone, curveAt, levelsOf, shapeFromLevels, simplify } from '../src/phon/tones.ts';
import { sandhiTones } from '../src/resolve.ts';

const read = (text: string) => parseName(text).syllables.map((s) => numberedKey(s, s.tone)).join(' ');
const ph = (s: string) => parseSyllable(s)!;

describe('syllables', () => {
  it('spells every recorded syllable back the way it was read', () => {
    for (const s of SYLLABLES) {
      const p = parseSyllable(s);
      expect(p, s).not.toBeNull();
      if (['ju', 'qu', 'xu', 'yo', 'yai'].includes(s)) continue;
      expect(spell(p!, { v: true }), s).toBe(s);
    }
  });
  it('knows which combinations Mandarin uses', () => {
    expect(isStandard({ initial: 'x', final: 'iao' })).toBe(true);
    expect(isStandard({ initial: 'x', final: 'v' })).toBe(true);
    expect(isStandard({ initial: 'sh', final: 'ir' })).toBe(true);
    expect(isStandard({ initial: 'sh', final: 'i' })).toBe(false);
    expect(isStandard({ initial: 'b', final: 'iang' })).toBe(false);
  });
  it('puts tone marks on the right vowel', () => {
    const cases: [string, Tone, string][] = [['xiao', 3, 'xiǎo'], ['gui', 4, 'guì'], ['liu', 2, 'liú'], ['lv', 3, 'lǚ'], ['xue', 1, 'xuē'], ['zhou', 1, 'zhōu'], ['nve', 4, 'nüè'], ['xiong', 2, 'xióng'], ['er', 2, 'ér']];
    for (const [s, t, out] of cases) expect(pinyinOf(ph(s), t)).toBe(out);
  });
});

describe('reading names', () => {
  it('uses surname readings for characters with several', () => {
    expect(read('单雄信')).toBe('shan4 xiong2 xin4');
    expect(read('曾国藩')).toMatch(/^zeng1/);
    expect(read('任正非')).toMatch(/^ren2/);
    expect(read('解缙')).toMatch(/^xie4/);
    expect(read('仇英')).toMatch(/^qiu2/);
  });
  it('finds two-character surnames', () => {
    expect(parseName('欧阳修').surnameLen).toBe(2);
    expect(parseName('王小明').surnameLen).toBe(1);
    expect(parseName('Ouyang Xiu').surnameLen).toBe(2);
    expect(parseName('ouyangxiu').surnameLen).toBe(2);
  });
  it('reads traditional characters', () => {
    expect(read('張偉')).toBe('zhang1 wei3');
  });
  it('reads pinyin in every common style', () => {
    const want = 'wang2 xiao3 ming2';
    for (const t of ['Wáng Xiǎomíng', 'wang2 xiao3 ming2', 'wang2xiao3ming2', 'WÁNG XIǍOMÍNG', 'Wáng Xiǎo-míng']) expect(read(t), t).toBe(want);
    expect(read('Lǚ Bù')).toBe('lv3 bu4');
    expect(read('lü3 bu4')).toBe('lv3 bu4');
    expect(read("Xī'ān")).toBe('xi1 an1');
    expect(read('Xiān')).toBe('xian1');
  });
  it('says when tones are missing and when text is not Chinese', () => {
    expect(parseName('Li Na').syllables.every((s) => !s.toneGiven)).toBe(true);
    expect(parseName('Bob').syllables).toHaveLength(0);
    expect(parseName('   ').syllables).toHaveLength(0);
  });
  it('offers the other readings of a character', () => {
    expect(parseName('乐').syllables[0].readings.length).toBeGreaterThan(1);
  });
});

describe('tones', () => {
  it('applies third-tone sandhi by name part', () => {
    expect(sandhiTones([3, 3, 3], 1, 'phrase')).toEqual([3, 2, 3]);
    expect(sandhiTones([3, 3, 3], 1, 'linked')).toEqual([2, 2, 3]);
    expect(sandhiTones([3, 3, 3], 1, 'off')).toEqual([3, 3, 3]);
    expect(sandhiTones([3, 3], 1, 'phrase')).toEqual([2, 3]);
    expect(sandhiTones([1, 3, 2], 1, 'phrase')).toEqual([1, 3, 2]);
  });
  it('never overshoots between points', () => {
    const pts = [{ t: 0, v: 5 }, { t: 0.2, v: 1 }, { t: 0.8, v: 1 }, { t: 1, v: 5 }];
    for (let t = 0; t <= 1; t += 0.01) {
      expect(curveAt(pts, t)).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(curveAt(pts, t)).toBeLessThanOrEqual(5 + 1e-9);
    }
  });
  it('recognizes its own shapes', () => {
    for (const [lv, tone] of [['55', 1], ['35', 2], ['214', 3], ['51', 4]] as const) expect(closestTone(shapeFromLevels(lv)).tone).toBe(tone);
    expect(levelsOf(shapeFromLevels('214'))).toEqual([2, 1, 4]);
    expect(levelsOf(shapeFromLevels('55'))).toEqual([5, 5]);
  });
  it('thins a drawn line but keeps its ends', () => {
    const dense = Array.from({ length: 100 }, (_, i) => ({ t: i / 99, v: 3 + Math.sin(i / 12) }));
    const s = simplify(dense, 0.1, 8);
    expect(s.length).toBeLessThanOrEqual(8);
    expect(s[0]).toEqual(dense[0]);
    expect(s.at(-1)).toEqual(dense.at(-1));
  });
});

describe('written forms', () => {
  it('writes Wade–Giles', () => {
    const cases: [string, Tone, string][] = [['xi', 2, 'hsi²'], ['zhou', 1, 'chou¹'], ['guo', 2, 'kuo²'], ['zi', 3, 'tzŭ³'], ['shi', 4, 'shih⁴'], ['jiang', 3, 'chiang³'], ['qing', 1, 'chʻing¹'], ['yan', 2, 'yen²'], ['ge', 1, 'ko¹'], ['rong', 2, 'jung²'], ['yue', 4, 'yüeh⁴']];
    for (const [s, t, out] of cases) expect(wadeGilesOf(ph(s), t)).toBe(out);
  });
  it('writes zhuyin', () => {
    expect(zhuyinOf(ph('xiao'), 3)).toBe('ㄒㄧㄠˇ');
    expect(zhuyinOf(ph('shi'), 4)).toBe('ㄕˋ');
    expect(zhuyinOf(ph('yu'), 2)).toBe('ㄩˊ');
    expect(zhuyinOf(ph('de'), 0)).toBe('˙ㄉㄜ');
  });
  it('writes IPA and an English spelling', () => {
    expect(ipaOf(ph('zhang'), [5, 5])).toBe('ʈʂaŋ˥˥');
    expect(ipaOf(ph('qiu'), [3, 5])).toBe('tɕʰjou̯˧˥');
    expect(respell(ph('xiao'))).toBe('shyow');
  });
});

describe('accents', () => {
  const on = (s: string, r: Partial<typeof NO_RULES>): Phones => applyRules(ph(s), { ...NO_RULES, ...r });
  it('changes consonants and endings', () => {
    expect(spell(on('zhang', { flattenRetroflex: true }))).toBe('zang');
    expect(on('shi', { flattenRetroflex: true })).toEqual({ initial: 's', final: 'iz' });
    expect(spell(on('ming', { frontNasals: true }))).toBe('min');
    expect(spell(on('huang', { huToF: true }))).toBe('fang');
    expect(spell(on('fang', { fToHu: true }))).toBe('huang');
    expect(spell(on('nan', { nToL: true }))).toBe('lan');
    expect(on('xi', { english: true })).toEqual({ initial: 'sh', final: 'i' });
  });
});
