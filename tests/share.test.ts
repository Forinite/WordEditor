import { describe, expect, it } from 'vitest';
import { formsOf, ssmlOf } from '../src/forms.ts';
import { projectFromText } from '../src/project.ts';
import { resolveProject } from '../src/resolve.ts';
import { cleanProject, fromFile, readShareHash, shareHash, toFile } from '../src/state/share.ts';

describe('sharing', () => {
  it('carries every edit through a link', async () => {
    const p = projectFromText('李小勇');
    Object.assign(p.syllables[1], { contour: [{ t: 0, v: 1.5 }, { t: 0.4, v: 4.25 }, { t: 1, v: 2 }], dur: 333, gap: -40, curl: null, erhua: true, take: 2 });
    p.voice.register = 150;
    p.accent.rules.nToL = true;
    const hash = await shareHash(p);
    expect(hash.length).toBeLessThan(900);
    const q = (await readShareHash(hash))!;
    expect(q.syllables.map(({ hanzi, initial, final, tone, contour, dur, gap, erhua, take }) => ({ hanzi, initial, final, tone, contour, dur, gap, erhua, take })))
      .toEqual(p.syllables.map(({ hanzi, initial, final, tone, contour, dur, gap, erhua, take }) => ({ hanzi, initial, final, tone, contour, dur, gap, erhua, take })));
    expect(q.voice).toEqual(p.voice);
    expect(q.accent).toEqual(p.accent);
  });
  it('keeps recordings in project files', () => {
    const p = projectFromText('王明');
    p.syllables[0].clip = { clipId: 'c1', start: 0, end: 1000, boundary: 0 };
    const clip = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 9) * 0.5);
    const back = fromFile(toFile([p], new Map([['c1', clip]])))!;
    expect(back.names[0].syllables[0].clip?.clipId).toBe('c1');
    expect(Math.abs(back.clips.get('c1')![100] - clip[100])).toBeLessThan(1e-4);
  });
  it('rejects or repairs bad input', async () => {
    expect(await readShareHash('#n=!!!')).toBeNull();
    expect(await readShareHash('#n=abcd')).toBeNull();
    expect(fromFile('{"app":"other"}')).toBeNull();
    expect(fromFile('nonsense')).toBeNull();
    expect(cleanProject({ syllables: [{ initial: '<script>', final: 'a' }] })).toBeNull();
    const p = cleanProject({ syllables: [{ initial: 'b', final: 'a', tone: 99, dur: 1e9, contour: [{ t: 5, v: 1e9 }, { t: -1, v: -3 }] }], voice: { speaker: 'constructor', register: 'x' }, accent: { tones: '__proto__' } })!;
    expect(p.syllables[0].tone).toBe(4);
    expect(p.syllables[0].dur).toBe(2000);
    expect(p.voice.speaker).toBe('wang');
    expect(p.accent.tones).toBe('standard');
  });
});

describe('forms', () => {
  it('writes the name as a name', () => {
    const f = (t: string) => {
      const p = projectFromText(t);
      return formsOf(p, resolveProject(p));
    };
    expect(f('欧阳修').pinyin).toBe('Ōuyáng Xiū');
    expect(f('王小明').wadeGiles).toBe('Wang² Hsiao³-ming²');
    expect(f("wang2 xi1 an1").pinyin).toBe('Wáng Xī’ān');
  });
  it('writes SSML for each service', () => {
    const p = projectFromText('吕明');
    const s = resolveProject(p);
    expect(ssmlOf(p, s, 'azure')).toContain('alphabet="sapi" ph="lv 3 ming 2"');
    expect(ssmlOf(p, s, 'google')).toContain('alphabet="pinyin" ph="lv3 ming2"');
    expect(ssmlOf(p, s, 'polly')).toContain('alphabet="x-amazon-pinyin" ph="lv3-ming2"');
  });
});
