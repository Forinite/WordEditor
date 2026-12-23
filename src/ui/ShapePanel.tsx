import { clipAudio, melodyLevels, SPEAKERS } from '../engine/render.ts';
import { closestTone, shapeFromLevels, simplify, V_MAX, V_MIN, type Pt } from '../phon/tones.ts';
import { pinyinOf } from '../phon/syllables.ts';
import type { Syllable } from '../model.ts';
import { resetShape } from '../project.ts';
import { bank, previewEdit, useStore } from '../state/store.ts';
import { Section, Slider } from './controls.tsx';
import { Icon } from './icons.tsx';

const clampV = (v: number) => Math.min(V_MAX, Math.max(V_MIN, v));

export function ShapePanel() {
  const i = useStore((s) => s.selected);
  const syl = useStore((s) => s.project.syllables[i]);
  const spoken = useStore((s) => s.spoken[i]);
  const voice = useStore((s) => s.project.voice);
  const layout = useStore((s) => s.rendered?.layout[i]);
  const lens = useStore((s) => s.lens);
  const { editSyllable, set } = useStore.getState();
  if (!syl || !spoken) return null;

  const change = (fn: (s: Syllable) => Syllable, key = '') => {
    editSyllable(i, fn, key);
    previewEdit();
  };
  const reshape = (fn: (pts: Pt[]) => Pt[], key: string) =>
    change((s) => ({ ...s, contour: fn(spoken.contour).map((p) => ({ t: p.t, v: clampV(p.v) })) }), key);
  const mean = spoken.contour.reduce((a, p) => a + p.v, 0) / spoken.contour.length;
  const k = voice.speed;
  const near = syl.contour ? closestTone(syl.contour) : null;
  const edited = !!(syl.contour || syl.loudness || syl.dur !== null || syl.onset !== null || syl.gap !== null || syl.gain);

  const fromRecording = () => {
    const clip = clipAudio(useStore.getState().clips, spoken);
    const take = layout?.take;
    const audio = clip ?? (take ? bank.get(voice.speaker, spoken.phones, take) : null);
    if (!audio) return;
    const pts = melodyLevels(audio, clip ? voice : SPEAKERS[voice.speaker]);
    if (pts.length < 3) return;
    pts[0].t = 0;
    pts[pts.length - 1].t = 1;
    change((s) => ({ ...s, contour: simplify(pts.map((p) => ({ t: p.t, v: clampV(p.v) })), 0.12, 8) }));
  };

  return (
    <>
      <div className="now">
        <div className="now-main">{syl.hanzi || pinyinOf(spoken.phones, spoken.tone)}</div>
        <div className="now-side">
          <span>
            {near === null ? 'Following its tone' : near.distance < 0.9 ? `Sounds closest to tone ${near.tone}` : 'Not close to any standard tone'}
          </span>
          {edited && <button className="link" onClick={() => change(resetShape)}>Reset this syllable</button>}
        </div>
      </div>

      <Section title="Pitch">
        <div className="ops">
          <button onClick={() => reshape((p) => p.map((q) => ({ ...q, v: q.v + 0.25 })), 'op')}><Icon name="up" />Raise</button>
          <button onClick={() => reshape((p) => p.map((q) => ({ ...q, v: q.v - 0.25 })), 'op')}><Icon name="down" />Lower</button>
          <button onClick={() => reshape((p) => p.map((q) => ({ ...q, v: mean + (q.v - mean) * 1.2 })), 'op')}><Icon name="steep" />Steepen</button>
          <button onClick={() => reshape((p) => p.map((q) => ({ ...q, v: mean + (q.v - mean) / 1.2 })), 'op')}><Icon name="flat" />Flatten</button>
        </div>
        <div className="chips">
          {([['55', 'High level'], ['35', 'Rise'], ['214', 'Dip'], ['21', 'Low'], ['51', 'Fall'], ['33', 'Mid level']] as const).map(([lv, name]) => (
            <button key={lv} className="chip" onClick={() => reshape(() => shapeFromLevels(lv), '')}>{name}</button>
          ))}
          <button className="chip" onClick={fromRecording} disabled={!layout}>As recorded</button>
        </div>
      </Section>

      {layout && (
        <Section title="Timing">
          <Slider label="Length" min={100} max={1500} step={5} value={Math.round(layout.durMs * k)} format={(v) => `${v} ms`}
            onChange={(v) => editSyllable(i, (s) => ({ ...s, dur: Math.max(v, layout.onsetMs * k + 60) }), 'dur')} onDone={() => previewEdit()} />
          {(layout.onsetMs > 0 || syl.onset !== null) && (
            <Slider label="Consonant length" min={0} max={500} step={5} value={Math.round(layout.onsetMs * k)} format={(v) => `${v} ms`}
              onChange={(v) => editSyllable(i, (s) => ({ ...s, onset: v, dur: Math.max(s.dur ?? layout.durMs * k, v + 60) }), 'on')} onDone={() => previewEdit()} />
          )}
          {i > 0 && (
            <Slider label="Pause before" min={-120} max={800} step={5} value={Math.round(layout.gapMs * k)} format={(v) => (v < 0 ? `overlap ${-v} ms` : `${v} ms`)}
              onChange={(v) => editSyllable(i, (s) => ({ ...s, gap: v }), 'gap')} onDone={() => previewEdit(true)} />
          )}
        </Section>
      )}

      <Section title="Loudness" aside={
        <button className="link" onClick={() => set({ lens: lens === 'loudness' ? 'pitch' : 'loudness' })}>{lens === 'loudness' ? 'Back to the pitch curve' : 'Edit as a curve'}</button>
      }>
        <Slider label="Stress" min={-18} max={9} step={0.5} value={syl.gain} defaultValue={0} format={(v) => (v === 0 ? 'normal' : `${v > 0 ? '+' : ''}${v} dB`)}
          low="Weak" high="Strong" onChange={(v) => editSyllable(i, (s) => ({ ...s, gain: v }), 'gain')} onDone={() => previewEdit(true)} />
      </Section>
      <p className="note">{spoken.tone ? `Tone ${spoken.tone}` : "The neutral tone"} is written {spoken.levels} on the five-level scale. {spoken.src.contour ? 'Yours is hand-drawn.' : 'Drag the points on the sheet to change it.'}</p>
    </>
  );
}
