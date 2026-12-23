import { pinyin, polyphonic } from 'pinyin-pro';
import { parseSyllable, readToned, spell, SYLLABLES, type Phones, type Tone } from './syllables.ts';

export interface Reading extends Phones {
  tone: Tone;
}
export interface ParsedSyllable extends Reading {
  hanzi: string;
  readings: Reading[];
  /** False when the person typed pinyin without a tone, so tone 1 is only a placeholder. */
  toneGiven: boolean;
}
export interface ParsedName {
  syllables: ParsedSyllable[];
  surnameLen: number;
  /** Characters that were skipped (Latin letters among characters, punctuation, unknown glyphs). */
  skipped: string[];
}

export const MAX_SYLLABLES = 8;
const HAN = /\p{Script=Han}/u;

const COMPOUND = new Set(
  ('欧阳 歐陽 司马 司馬 上官 诸葛 諸葛 东方 東方 皇甫 尉迟 尉遲 公孙 公孫 慕容 令狐 宇文 长孙 長孫 司徒 司空 夏侯 ' +
    '端木 百里 东郭 東郭 南宫 南宮 西门 西門 独孤 獨孤 呼延 轩辕 軒轅 钟离 鍾離 闻人 聞人 澹台 澹臺 赫连 赫連 拓跋 ' +
    '公羊 公冶 濮阳 濮陽 太叔 申屠 仲孙 仲孫 闾丘 閭丘 第五 梁丘 左丘 东门 東門 万俟 万俟 納蘭 纳兰 完颜 完顏 耶律 叶赫 葉赫').split(' '),
);
const COMPOUND_PINYIN = new Set(
  'ouyang sima shangguan zhuge dongfang huangfu yuchi gongsun murong linghu yuwen zhangsun situ sikong xiahou duanmu nangong ximen dugu huyan xuanyuan zhongli moqi'.split(' '),
);

const same = (a: Reading, b: Reading) => a.initial === b.initial && a.final === b.final && a.tone === b.tone;

function toReading(numbered: string): Reading | null {
  const { base, tone } = readToned(numbered);
  const p = parseSyllable(base);
  return p ? { ...p, tone: tone ?? 0 } : null;
}

export function readingsFor(char: string): Reading[] {
  const list = polyphonic(char, { type: 'array', toneType: 'num' })[0] ?? [];
  const out: Reading[] = [];
  for (const s of list) {
    const r = toReading(s);
    if (r && !out.some((o) => same(o, r))) out.push(r);
  }
  return out;
}

function parseHanzi(text: string): ParsedName {
  const chars = [...text].filter((c) => HAN.test(c));
  const skipped = [...text].filter((c) => !HAN.test(c) && !/[\s·・,，.-]/.test(c));
  const kept = chars.slice(0, MAX_SYLLABLES);
  const name = kept.join('');
  const surnameLen = kept.length > 2 && COMPOUND.has(name.slice(0, 2)) ? 2 : kept.length > 1 ? 1 : 0;
  const auto = pinyin(name, { type: 'array', toneType: 'num', mode: 'surname', surname: 'head' } as never) as unknown as string[];
  const syllables: ParsedSyllable[] = [];
  kept.forEach((hanzi, i) => {
    const readings = readingsFor(hanzi);
    const main = toReading(auto[i] ?? '') ?? readings[0];
    if (!main) {
      skipped.push(hanzi);
      return;
    }
    const all = [main, ...readings.filter((r) => !same(r, main))];
    syllables.push({ ...main, hanzi, readings: all, toneGiven: true });
  });
  return { syllables, surnameLen, skipped };
}

/** Split a run of letters into syllables; an apostrophe always separates. */
function splitRun(run: string): { base: string; tone: Tone | null }[] | null {
  // Keep tone marks and digits attached while matching against toneless syllables.
  const units: { ch: string; raw: string; digit?: string }[] = [];
  for (const c of run.normalize('NFC').toLowerCase()) {
    if (/[0-5]/.test(c)) {
      if (!units.length) return null;
      units[units.length - 1].digit = c;
    } else {
      units.push({ ch: readToned(c).base, raw: c });
    }
  }
  const n = units.length;
  // Fewest syllables wins; ties prefer the longer first syllable, as in "xian" vs "xi'an".
  const best: (null | { count: number; len: number })[] = Array(n + 1).fill(null);
  best[n] = { count: 0, len: 0 };
  for (let i = n - 1; i >= 0; i--) {
    let s = '';
    for (let len = 1; len <= 6 && i + len <= n; len++) {
      s += units[i + len - 1].ch;
      if (len > 1 && units[i + len - 2].digit) break;
      const rest = best[i + len];
      if (!rest || !parseSyllable(s) || !SYLLABLES.has(normal(s))) continue;
      const marks = units.slice(i, i + len).filter((u) => readToned(u.raw).tone !== null).length;
      if (marks > 1) continue;
      const count = rest.count + 1;
      if (!best[i] || count < best[i]!.count || (count === best[i]!.count && len > best[i]!.len)) best[i] = { count, len };
    }
  }
  if (!best[0]) return null;
  const out: { base: string; tone: Tone | null }[] = [];
  for (let i = 0; i < n; ) {
    const { len } = best[i]!;
    const part = units.slice(i, i + len);
    out.push(readToned(part.map((u) => u.raw + (u.digit ?? '')).join('')));
    i += len;
  }
  return out;
}
const normal = (s: string) => (s === 'lue' ? 'lve' : s === 'nue' ? 'nve' : s);

function parsePinyin(text: string): ParsedName {
  const words = text.trim().split(/[\s,·-]+/).filter(Boolean);
  const syllables: ParsedSyllable[] = [];
  const skipped: string[] = [];
  let firstWord = 0;
  words.forEach((w, wi) => {
    for (const run of w.split(/['’]/).filter(Boolean)) {
      const parts = splitRun(run.replace(/u:/gi, 'ü').replace(/[^\p{L}\p{M}0-5]/gu, ''));
      if (!parts) {
        skipped.push(run);
        continue;
      }
      for (const { base, tone } of parts) {
        const p = parseSyllable(base);
        if (!p || syllables.length >= MAX_SYLLABLES) continue;
        const r: Reading = { ...p, tone: tone ?? 1 };
        syllables.push({ ...r, hanzi: '', readings: [r], toneGiven: tone !== null });
      }
    }
    if (wi === 0) firstWord = syllables.length;
  });
  const total = syllables.length;
  let surnameLen = total > 1 ? 1 : 0;
  if (words.length > 1 && firstWord > 0 && firstWord <= 2 && firstWord < total) surnameLen = firstWord;
  else if (total > 2 && COMPOUND_PINYIN.has(syllables.slice(0, 2).map((s) => spell(s, { v: true })).join(''))) surnameLen = 2;
  return { syllables, surnameLen, skipped };
}

/** Read a name typed as characters or as pinyin (tone marks, digits, or none). */
export function parseName(text: string): ParsedName {
  const t = text.trim();
  if (!t) return { syllables: [], surnameLen: 0, skipped: [] };
  return HAN.test(t) ? parseHanzi(t) : parsePinyin(t);
}
