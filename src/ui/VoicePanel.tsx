import { useEffect, useState } from 'react';
import { SPEAKERS } from '../engine/render.ts';
import type { VoiceSettings } from '../model.ts';
import { bank, previewEdit, useStore } from '../state/store.ts';
import { Section, Slider } from './controls.tsx';

/** Size of the handwriting-style character font. */
const FONT_MB = 6;

const LOOKS: { name: string; set: (reg: number, range: number) => Partial<VoiceSettings> }[] = [
  { name: 'As recorded', set: (register, range) => ({ register, range, size: 1, breath: 0 }) },
  { name: 'Deep', set: () => ({ register: 118, range: 11, size: 0.84, breath: 0 }) },
  { name: 'Mid', set: () => ({ register: 160, range: 11, size: 0.92, breath: 0 }) },
  { name: 'Child', set: () => ({ register: 300, range: 13, size: 1.17, breath: 0 }) },
  { name: 'Soft', set: (register, range) => ({ register: register * 0.95, range: range * 0.8, size: 1, breath: 0.45 }) },
  { name: 'Whisper', set: (register, range) => ({ register, range, size: 1, breath: 1 }) },
];

export function VoicePanel() {
  const project = useStore((s) => s.project);
  const { edit, notify } = useStore.getState();
  const v = project.voice;
  const sp = SPEAKERS[v.speaker];
  const change = (p: Partial<VoiceSettings>, key = '') => edit((q) => ({ ...q, voice: { ...q.voice, ...p } }), key && `v-${key}`);
  const heard = () => previewEdit(true);
  const [saving, setSaving] = useState<string | null>(null);
  const own = project.syllables.some((s) => s.clip);

  const saveOffline = async () => {
    try {
      for (const id of ['wang', 'tan'] as const) await bank.loadAll(id, (d, n) => setSaving(`${SPEAKERS[id].name}: ${Math.round((d / n) * 100)}%`));
      setSaving('Characters…');
      await Promise.all([...document.fonts].map((f) => f.load()));
      notify('Everything is saved. The app now works without a connection.');
    } catch {
      notify('Saving stopped because the connection dropped. Try again.');
    }
    setSaving(null);
  };
  const mb = Math.round((bank.totalBytes('wang') + bank.totalBytes('tan')) / 1e6) + FONT_MB;

  return (
    <>
      <Section title="Speaker">
        <div className="cards">
          {Object.values(SPEAKERS).map((s) => (
            <button key={s.id} className="card" aria-pressed={v.speaker === s.id} onClick={() => {
              const scale = v.register / sp.register;
              change({ speaker: s.id, register: Math.round(s.register * scale) });
              heard();
            }}>
              <b>{s.name}</b>
              <small>{s.detail}</small>
            </button>
          ))}
        </div>
        {own && <p className="note">Some syllables use your own recording, so the speaker applies only to the others.</p>}
      </Section>
      <Section title="Character">
        <div className="chips">
          {LOOKS.map((l) => {
            const set = l.set(sp.register, sp.range);
            const on = (Object.keys(set) as (keyof VoiceSettings)[]).every((k) => Math.abs((v[k] as number) - (set[k] as number)) < 0.01);
            return <button key={l.name} className="chip" aria-pressed={on} onClick={() => { change(set); heard(); }}>{l.name}</button>;
          })}
        </div>
        <Slider label="Pitch" min={70} max={400} step={1} value={Math.round(v.register)} defaultValue={own ? undefined : sp.register} format={(x) => `${x} Hz`} low="Low" high="High"
          onChange={(x) => change({ register: x }, 'reg')} onDone={heard} />
        <Slider label="Tone range" min={0} max={24} step={0.5} value={v.range} defaultValue={own ? undefined : sp.range} format={(x) => `${x} semitones`} low="Monotone" high="Dramatic"
          onChange={(x) => change({ range: x }, 'range')} onDone={heard} />
        <Slider label="Voice size" min={0.7} max={1.4} step={0.01} value={v.size} defaultValue={1} format={(x) => `${Math.round(x * 100)}%`} low="Large" high="Small"
          onChange={(x) => change({ size: x }, 'size')} onDone={heard} />
        <Slider label="Breath" min={0} max={1} step={0.01} value={v.breath} defaultValue={0} format={(x) => `${Math.round(x * 100)}%`} low="Clear" high="Whispered"
          onChange={(x) => change({ breath: x }, 'breath')} onDone={heard} />
      </Section>
      <Section title="Flow">
        <Slider label="Speed" min={0.5} max={1.8} step={0.01} value={v.speed} defaultValue={1} format={(x) => `${x.toFixed(2)}×`} low="Careful" high="Quick"
          onChange={(x) => change({ speed: x }, 'speed')} onDone={heard} />
        <Slider label="Glide between tones" min={0} max={1} step={0.01} value={v.glide} defaultValue={0.75} format={(x) => `${Math.round(x * 100)}%`} low="Separate" high="Connected"
          onChange={(x) => change({ glide: x }, 'glide')} onDone={heard} />
      </Section>
      <SystemVoice text={project.syllables.map((s) => s.hanzi).join('')} />
      {location.protocol.startsWith('http') && <Section title="Offline use">
        <p className="note">Recordings load as you need them. Save them all to use every sound and character without a connection.</p>
        <button className="btn" disabled={saving !== null} onClick={() => void saveOffline()}>{saving ?? `Save everything (${mb} MB)`}</button>
      </Section>}
    </>
  );
}

/** Many devices ship a Mandarin text-to-speech voice, which is a useful second opinion. */
function SystemVoice({ text }: { text: string }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => setVoices(speechSynthesis.getVoices().filter((v) => /^(zh|cmn)/i.test(v.lang)));
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  if (!voices.length || !text) return null;
  return (
    <Section title="Second opinion">
      <p className="note">Hear how your device reads the characters. Your edits do not affect it.</p>
      <div className="chips">
        {voices.slice(0, 6).map((v) => (
          <button key={v.voiceURI} className="chip" onClick={() => {
            const u = new SpeechSynthesisUtterance(text);
            u.voice = v;
            u.lang = v.lang;
            u.rate = 0.85;
            speechSynthesis.cancel();
            speechSynthesis.speak(u);
          }}>{v.name.replace(/^(Microsoft|Google) /, '').split(/ [-(]/)[0]} ({v.lang})</button>
        ))}
      </div>
    </Section>
  );
}
