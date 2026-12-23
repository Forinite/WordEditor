import { curlPartner, isCurled, withInitial } from '../phon/accents.ts';
import { ipaFinal, ipaInitial, ipaOf, respell } from '../phon/romanize.ts';
import { isStandard, pinyinOf, spell, type Final, type Initial, type Phones, type Tone } from '../phon/syllables.ts';
import { levelsOf, neutralLevels, shapeFromLevels, TONE_SYSTEMS } from '../phon/tones.ts';
import type { Syllable } from '../model.ts';
import { bank, previewEdit, useStore } from '../state/store.ts';
import { Choice, Section, Slider, Toggle } from './controls.tsx';

const CONSONANT_ROWS: { name: string; items: Initial[] }[] = [
  { name: 'Lips', items: ['b', 'p', 'm', 'f'] },
  { name: 'Tongue tip', items: ['d', 't', 'n', 'l'] },
  { name: 'Back', items: ['g', 'k', 'h'] },
  { name: 'Flat', items: ['j', 'q', 'x'] },
  { name: 'Curled', items: ['zh', 'ch', 'sh', 'r'] },
  { name: 'Teeth', items: ['z', 'c', 's'] },
];
const VOWEL_ROWS: { name: string; items: Final[] }[] = [
  { name: 'Open', items: ['a', 'o', 'e', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'ong', 'er'] },
  { name: 'i-', items: ['i', 'ia', 'ie', 'iao', 'iu', 'ian', 'in', 'iang', 'ing', 'iong'] },
  { name: 'u-', items: ['u', 'ua', 'uo', 'uai', 'ui', 'uan', 'un', 'uang', 'ueng'] },
  { name: 'ü-', items: ['v', 've', 'van', 'vn'] },
];
const TONE_NAMES = ['Neutral', 'High', 'Rising', 'Dipping', 'Falling'];

export function ToneGlyph({ levels }: { levels: string }) {
  const pts = shapeFromLevels(levels);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${4 + p.t * 24} ${20 - ((p.v - 1) / 4) * 16}`).join('');
  return (
    <svg className="toneglyph" width="32" height="24" viewBox="0 0 32 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function SoundPanel() {
  const i = useStore((s) => s.selected);
  const syl = useStore((s) => s.project.syllables[i]);
  const spoken = useStore((s) => s.spoken[i]);
  const prevTone = useStore((s) => (i > 0 ? (s.spoken[i - 1]?.tone ?? null) : null));
  const tones = useStore((s) => s.project.accent.tones);
  const speaker = useStore((s) => s.project.voice.speaker);
  const layout = useStore((s) => s.rendered?.layout[i]);
  const { editSyllable } = useStore.getState();
  if (!syl || !spoken) return null;

  const change = (fn: (s: Syllable) => Syllable, key = '') => {
    editSyllable(i, fn, key);
    previewEdit();
  };
  const setPhones = (p: Phones) => change((s) => ({ ...s, ...p, curl: null, clip: null }));
  const sys = TONE_SYSTEMS[tones];
  const buzz = syl.final === 'ir' || syl.final === 'iz';
  const partner = curlPartner(syl.initial);
  const takes = bank.takes(speaker, spoken.phones);
  const standard = isStandard(spoken.phones);

  return (
    <>
      <div className="now">
        <div className="now-main">{pinyinOf(spoken.phones, spoken.tone)}{syl.erhua ? 'r' : ''}</div>
        <div className="now-side">
          <span className="ipa">[{ipaOf(spoken.phones, levelsOf(spoken.contour), syl.erhua)}]</span>
          <span>Say it like “{respell(spoken.phones)}”</span>
        </div>
      </div>
      {spoken.notes.length > 0 && (
        <p className="note">
          {spoken.notes.includes('sandhi') && 'Two third tones in a row: this one is said as a rising tone. '}
          {spoken.notes.includes('accent') && `The accent changes ${spell(syl)} to ${spell(spoken.phones)}.`}
        </p>
      )}
      {!standard && !syl.clip && <p className="note">“{spell(spoken.phones)}” is not a Mandarin syllable. It is built by joining two recordings.</p>}

      {syl.readings.length > 1 && (
        <Section title={`Readings of ${syl.hanzi}`}>
          <div className="chips">
            {syl.readings.map((r) => {
              const on = r.initial === syl.initial && r.final === syl.final && r.tone === syl.tone;
              return (
                <button key={r.initial + r.final + r.tone} className="chip" aria-pressed={on} onClick={() => change((s) => ({ ...s, ...r, curl: null, contour: null, clip: null }))}>
                  {pinyinOf(r, r.tone)}
                </button>
              );
            })}
          </div>
        </Section>
      )}

      <Section title="Tone">
        <div className="tones" role="radiogroup" aria-label="Tone">
          {([1, 2, 3, 4, 0] as Tone[]).map((t) => (
            <button key={t} role="radio" aria-checked={syl.tone === t} onClick={() => change((s) => ({ ...s, tone: t, contour: null, toneGiven: true }))}>
              <ToneGlyph levels={t === 0 ? neutralLevels(prevTone) : sys.levels[t - 1]} />
              <b>{pinyinOf(syl, t)}</b>
              <small>{tones === 'standard' ? TONE_NAMES[t] : t === 0 ? 'Neutral' : `Tone ${t}`}</small>
            </button>
          ))}
        </div>
        {syl.contour && <p className="note">You drew this pitch by hand. Choosing a tone replaces it.</p>}
      </Section>

      <Section title="Consonant" aside={<span className="ipa">{ipaInitial(syl.initial) || 'none'}</span>}>
        <div className="soundgrid">
          {CONSONANT_ROWS.map((r) => (
            <div key={r.name} className="soundrow">
              <span className="rowname">{r.name}</span>
              <div>
                {r.items.map((c) => {
                  const p = withInitial(syl, c);
                  return (
                    <button key={c} className="snd" aria-pressed={syl.initial === c} data-rare={!isStandard(p) || undefined}
                      title={isStandard(p) ? spell(p) : `${spell(p)}: not a Mandarin syllable, but you can still hear it`} onClick={() => setPhones(p)}>{c}</button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="soundrow">
            <span className="rowname">None</span>
            <div><button className="snd wide" aria-pressed={syl.initial === ''} data-rare={!isStandard(withInitial(syl, '')) || undefined} onClick={() => setPhones(withInitial(syl, ''))}>start on the vowel</button></div>
          </div>
        </div>
      </Section>

      <Section title="Vowel and ending" aside={<span className="ipa">{ipaFinal(syl.final)}</span>}>
        <div className="soundgrid">
          {VOWEL_ROWS.map((r) => (
            <div key={r.name} className="soundrow">
              <span className="rowname">{r.name}</span>
              <div>
                {r.items.map((f) => {
                  const p: Phones = f === 'i' ? withInitial({ ...syl, final: 'i' }, syl.initial) : { initial: syl.initial, final: f };
                  const on = syl.final === f || (f === 'i' && buzz);
                  return (
                    <button key={f} className="snd" aria-pressed={on} data-rare={!isStandard(p) || undefined}
                      title={isStandard(p) ? spell(p) : `${spell(p)}: not a Mandarin syllable, but you can still hear it`} onClick={() => setPhones(p)}>{f.replace('v', 'ü')}</button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <p className="legend"><span className="snd sample" data-rare="true">x</span> Dashed sounds make a syllable that Mandarin does not use.</p>
      </Section>

      <Section title="Fine changes">
        {partner && (
          <Slider label="Tongue curl" min={0} max={100} step={1} value={syl.curl ?? (isCurled(spoken.src.initial) ? 100 : 0)}
            defaultValue={isCurled(syl.initial) ? 100 : 0} format={(v) => `${v}%`}
            low={`${isCurled(syl.initial) ? partner : syl.initial}, flat`} high={`${isCurled(syl.initial) ? syl.initial : partner}, curled`}
            onChange={(v) => editSyllable(i, (s) => ({ ...s, curl: v }), 'curl')} onDone={() => previewEdit()} />
        )}
        <Toggle label="Add an r ending (erhua)" detail="Beijing style, common in nicknames" checked={syl.erhua} onChange={(v) => change((s) => ({ ...s, erhua: v }))} />
        {!syl.clip && takes.length > 1 && (
          <div className="field">
            <span className="field-label">Recording to reshape</span>
            <Choice label="Recording to reshape" value={syl.take}
              options={[{ value: 'auto', label: layout?.take && syl.take === 'auto' ? `Auto (${layout.take})` : 'Auto' }, ...takes.map((t) => ({ value: t, label: `Tone ${t}` }))]}
              onChange={(v) => change((s) => ({ ...s, take: v }))} />
          </div>
        )}
        {syl.clip && (
          <div className="field">
            <span className="field-label">This syllable uses your own recording.</span>
            <button className="btn" onClick={() => change((s) => ({ ...s, clip: null }))}>Use the built-in voice</button>
          </div>
        )}
      </Section>
    </>
  );
}

