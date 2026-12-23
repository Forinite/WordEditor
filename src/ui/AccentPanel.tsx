import { ACCENT_PRESETS, NO_RULES, RULE_INFO } from '../phon/accents.ts';
import { TONE_SYSTEMS } from '../phon/tones.ts';
import type { AccentSettings } from '../model.ts';
import { previewEdit, useStore } from '../state/store.ts';
import { Choice, Section, Toggle } from './controls.tsx';
import { ToneGlyph } from './SoundPanel.tsx';

export function AccentPanel() {
  const project = useStore((s) => s.project);
  const { edit } = useStore.getState();
  const a = project.accent;
  const n = project.syllables.length;
  const change = (p: Partial<AccentSettings>) => {
    edit((q) => ({ ...q, accent: { ...q.accent, ...p } }));
    previewEdit(true);
  };
  const drawn = project.syllables.filter((s) => s.contour).length;
  const thirds = project.syllables.some((s, i) => s.tone === 3 && project.syllables[i + 1]?.tone === 3);

  return (
    <>
      <Section title="Accent">
        <div className="cards">
          {ACCENT_PRESETS.map((p) => (
            <button key={p.id} className="card" aria-pressed={a.preset === p.id} onClick={() => change({ preset: p.id, tones: p.tones, rules: { ...NO_RULES, ...p.rules } })}>
              <b>{p.name}</b>
              <small>{p.detail}</small>
            </button>
          ))}
        </div>
        <p className="note">
          These are simplified models of each accent, and people within a region vary.
          {drawn > 0 && ` Pitch you drew by hand stays as drawn on ${drawn === 1 ? 'one syllable' : `${drawn} syllables`}.`}
        </p>
      </Section>
      {n > 1 && (
        <Section title="Third tones in a row">
          <Choice label="Third tones in a row" value={a.sandhi} options={[{ value: 'phrase', label: 'By name part' }, { value: 'linked', label: 'All linked' }, { value: 'off', label: 'Leave as is' }]}
            onChange={(v) => change({ sandhi: v })} />
          <p className="note">{thirds ? 'When two third tones meet, the first becomes a rising tone.' : 'This name has no neighbouring third tones, so nothing changes.'}</p>
          <div className="field">
            <span className="field-label">Surname length</span>
            <Choice label="Surname length" value={project.surnameLen} options={[0, 1, 2].filter((k) => k < n).map((k) => ({ value: k, label: k === 0 ? 'No surname' : k === 1 ? '1 syllable' : '2 syllables' }))}
              onChange={(v) => {
                edit((q) => ({ ...q, surnameLen: v }));
                previewEdit(true);
              }} />
          </div>
        </Section>
      )}
      <Section title="Tone shapes">
        <div className="cards slim">
          {Object.values(TONE_SYSTEMS).map((t) => (
            <button key={t.id} className="card" aria-pressed={a.tones === t.id} onClick={() => change({ tones: t.id, preset: 'custom' })}>
              <b>{t.name}</b>
              <span className="glyphs">{t.levels.map((l, i) => <ToneGlyph key={i} levels={l} />)}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Sound changes">
        {RULE_INFO.map((r) => (
          <Toggle key={r.key} label={r.label} detail={r.example} checked={a.rules[r.key]} onChange={(v) => change({
            preset: 'custom',
            rules: { ...a.rules, [r.key]: v, ...(v && r.key === 'flattenRetroflex' ? { curlDentals: false } : {}), ...(v && r.key === 'curlDentals' ? { flattenRetroflex: false } : {}), ...(v && r.key === 'huToF' ? { fToHu: false } : {}), ...(v && r.key === 'fToHu' ? { huToF: false } : {}) },
          })} />
        ))}
      </Section>
    </>
  );
}
