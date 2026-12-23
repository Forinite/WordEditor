import { describe, expect, it } from 'vitest';
import { decodeAdpcm, encodeAdpcm } from '../src/engine/adpcm.ts';
import { alignRecording } from '../src/engine/align.ts';
import { SR, trackPitch, HOP } from '../src/engine/analyze.ts';
import { compare } from '../src/engine/compare.ts';
import { findDonors, levelToHz, type Rendered } from '../src/engine/render.ts';
import { encodeWav, resample } from '../src/engine/wav.ts';
import { FINALS, INITIALS, isStandard, SYLLABLES } from '../src/phon/syllables.ts';
import { curveAt } from '../src/phon/tones.ts';
import { projectFromText } from '../src/project.ts';
import type { Project } from '../src/model.ts';
import { bank, speak } from './bank.ts';

const with_ = (text: string, fn: (p: Project) => void = () => undefined) => {
  const p = projectFromText(text);
  fn(p);
  return p;
};

/** Median distance in semitones between the measured and the intended pitch. */
function pitchError(r: Rendered, p: Project, i: number): number {
  const { f0 } = trackPitch(r.audio);
  const l = r.layout[i];
  const e: number[] = [];
  for (let t = 0.12; t < 0.88; t += 0.03) {
    const f = f0[Math.round(((l.onsetEnd + t * (l.end - l.onsetEnd)) * SR) / HOP)];
    if (f) e.push(Math.abs(12 * Math.log2(f / levelToHz(curveAt(l.heard, t), p.voice))));
  }
  expect(e.length).toBeGreaterThan(8);
  return e.sort((a, b) => a - b)[e.length >> 1];
}

describe('codec', () => {
  it('keeps a voice-like signal within 25 dB', () => {
    const x = Float32Array.from({ length: 6000 }, (_, i) => 0.3 * Math.sin(i * 0.06) + 0.1 * Math.sin(i * 0.31));
    const y = decodeAdpcm(encodeAdpcm(x), 0, x.length);
    let s = 0, n = 0;
    x.forEach((v, i) => { s += v * v; n += (v - y[i]) ** 2; });
    expect(10 * Math.log10(s / n)).toBeGreaterThan(25);
  });
});

describe('pitch tracker', () => {
  it('finds the pitch of a synthetic voice', () => {
    for (const hz of [90, 140, 220, 330]) {
      const x = new Float32Array(SR / 2);
      for (let h = 1; h < 12; h++) for (let i = 0; i < x.length; i++) x[i] += Math.sin((2 * Math.PI * hz * h * i) / SR) / h / 6;
      const mid = trackPitch(x).f0[50];
      expect(Math.abs(12 * Math.log2(mid / hz))).toBeLessThan(0.1);
    }
  });
});

describe('voice bank', () => {
  it('has every Mandarin syllable in all four tones for the main speaker', () => {
    for (const i of INITIALS) for (const f of FINALS) if (isStandard({ initial: i, final: f })) expect(bank.takes('wang', { initial: i, final: f }).length, i + f).toBe(4);
    expect(SYLLABLES.size).toBeGreaterThan(400);
  });
  it('can build any consonant with any vowel, for both speakers', () => {
    for (const sp of ['wang', 'tan'] as const) for (const i of INITIALS) for (const f of FINALS) {
      const d = findDonors(bank, sp, { initial: i, final: f });
      expect(bank.has(d.speaker, d.rhyme), `${sp} ${i}+${f}`).toBe(true);
      if (d.onset) expect(bank.has(d.speaker, d.onset)).toBe(true);
    }
  });
});

describe('rendering', () => {
  it('lands on the intended pitch for each tone and for drawn curves', async () => {
    for (const name of ['妈妈', '王小明', '李小勇', '张伟', '欧阳明月']) {
      const p = with_(name);
      const r = await speak(p);
      p.syllables.forEach((_, i) => expect(pitchError(r, p, i), `${name} ${i}`).toBeLessThan(0.7));
    }
    for (const v of [[1, 5], [5, 1], [3, 3]]) {
      const p = with_('明', (q) => { q.syllables[0].contour = [{ t: 0, v: v[0] }, { t: 1, v: v[1] }]; });
      expect(pitchError(await speak(p), p, 0)).toBeLessThan(0.4);
    }
  });
  it('honours length, consonant length and pauses', async () => {
    const r = await speak(with_('张伟', (p) => {
      Object.assign(p.syllables[0], { dur: 400, onset: 150 });
      p.syllables[1].gap = 200;
    }));
    expect(r.layout[0].durMs).toBeCloseTo(400, 0);
    expect(r.layout[0].onsetMs).toBeCloseTo(150, 0);
    expect((r.layout[1].start - r.layout[0].end) * 1000).toBeCloseTo(200, 0);
  });
  it('changes voice register without changing length', async () => {
    const a = await speak(with_('王小明'));
    const p = with_('王小明', (q) => { q.voice.register = 120; q.voice.size = 0.85; });
    const b = await speak(p);
    expect(b.duration).toBeCloseTo(a.duration, 2);
    expect(pitchError(b, p, 0)).toBeLessThan(0.7);
  });
  it('gives the same audio every time, never clips and never goes silent', async () => {
    const make = () => with_('习近平', (p) => { p.accent.rules.english = true; p.voice.breath = 0.5; p.syllables[2].erhua = true; });
    const a = await speak(make());
    const b = await speak(make());
    expect(a.audio).toEqual(b.audio);
    expect(a.layout[0].spliced).toBe(true);
    for (const l of a.layout) {
      let e = 0;
      for (let i = Math.floor(l.onsetEnd * SR); i < l.end * SR; i++) e += a.audio[i] ** 2;
      expect(Math.sqrt(e / ((l.end - l.onsetEnd) * SR))).toBeGreaterThan(0.02);
    }
    expect(a.audio.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.98)).toBe(true);
  });
  it('survives extreme settings', async () => {
    const r = await speak(with_('诸葛孔明', (p) => {
      p.voice = { ...p.voice, register: 400, range: 24, size: 1.4, speed: 1.8, breath: 1, glide: 1 };
      p.syllables.forEach((s, i) => Object.assign(s, { dur: 80 + i * 400, onset: 600, gap: -200, gain: 9, curl: 50 }));
    }));
    expect(r.audio.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.98)).toBe(true);
  });
});

describe('recordings', () => {
  it('splits a different voice at a different speed into the right syllables', async () => {
    const ref = await speak(with_('王小明'));
    const said = await speak(with_('王小明', (p) => {
      p.voice = { ...p.voice, speaker: 'tan', register: 130, size: 0.87, speed: 0.8 };
      p.syllables[2].contour = [{ t: 0, v: 3 }, { t: 1, v: 2.8 }];
    }));
    const lead = 0.4;
    const rec = new Float32Array(said.audio.length + SR);
    rec.set(said.audio, lead * SR);
    const al = alignRecording(rec, ref);
    al.syllables.forEach((s, i) => {
      expect(Math.abs(s.start / SR - lead - said.layout[i].start), `start ${i}`).toBeLessThan(0.07);
      expect(Math.abs(s.boundary / SR - lead - said.layout[i].onsetEnd), `boundary ${i}`).toBeLessThan(0.07);
    });
    const res = compare(al, ref);
    expect(res.results[0].verdict).toBe('close');
    expect(res.results[2].verdict).not.toBe('close');
    expect(res.results[2].hint).toMatch(/Rise/);
  });
});

describe('export', () => {
  it('writes a valid WAV and resamples without shifting pitch', () => {
    const x = Float32Array.from({ length: 24000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 24000));
    const y = resample(x, 24000, 48000);
    expect(y.length).toBe(48000);
    let crossings = 0;
    for (let i = 1; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) crossings++;
    expect(Math.abs(crossings - 440)).toBeLessThan(3);
    const w = encodeWav(y, 48000);
    expect(String.fromCharCode(...w.subarray(0, 4), ...w.subarray(8, 12))).toBe('RIFFWAVE');
    expect(w.length).toBe(44 + 96000);
  });
});
