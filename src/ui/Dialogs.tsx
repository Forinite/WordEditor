import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formsOf, ssmlOf, type SsmlVendor } from '../forms.ts';
import { resolveProject } from '../resolve.ts';
import { cardPng, download, encodeAudio, fileStem, webPage, type AudioFormat } from '../state/exporter.ts';
import { linkBase, shareHash, toFile } from '../state/share.ts';
import { useStore } from '../state/store.ts';
import { Choice, Section } from './controls.tsx';
import { Icon } from './icons.tsx';

function Modal({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { set } = useStore.getState();
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} aria-label={title}
      onCancel={() => set({ dialog: null })}
      onPointerDown={(e) => e.target === ref.current && set({ dialog: null })}>
      <div className="modal-in">
        <header>
          <h2>{title}</h2>
          <button className="iconbtn" aria-label="Close" onClick={() => set({ dialog: null })}><Icon name="close" /></button>
        </header>
        {children}
      </div>
      <ToastView />
    </dialog>
  );
}

/** Lives inside the open dialog when there is one, because a modal makes everything outside it unclickable. */
export function ToastView() {
  const toast = useStore((s) => s.toast);
  return (
    <div className="toast" role="status" data-empty={!toast || undefined}>
      {toast && (
        <>
          <span>{toast.text}</span>
          {toast.undo && <button onClick={() => {
            toast.undo?.();
            useStore.setState({ toast: null });
          }}>Undo</button>}
        </>
      )}
    </div>
  );
}

export async function copyText(text: string, what: string): Promise<void> {
  const { notify } = useStore.getState();
  try {
    await navigator.clipboard.writeText(text);
    notify(`Copied ${what}.`);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    (document.querySelector('dialog[open]') ?? document.body).append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    notify(ok ? `Copied ${what}.` : 'Copying is blocked here. Select the text and copy it yourself.');
  }
}

export function Dialogs() {
  const dialog = useStore((s) => s.dialog);
  if (dialog === 'export') return <ExportDialog />;
  if (dialog === 'library') return <LibraryDialog />;
  if (dialog === 'help') return <HelpDialog />;
  if (dialog === 'about') return <AboutDialog />;
  return null;
}

function ExportDialog() {
  const project = useStore((s) => s.project);
  const spoken = useStore((s) => s.spoken);
  const rendered = useStore((s) => s.rendered);
  const clips = useStore((s) => s.clips);
  const { notify } = useStore.getState();
  const [format, setFormat] = useState<AudioFormat>('mp3');
  const [rate, setRate] = useState(48000);
  const [vendor, setVendor] = useState<SsmlVendor>('azure');
  const [busy, setBusy] = useState(false);
  if (!rendered) return <Modal title="Export"><p>The recordings are still loading. Close this and try again in a moment.</p></Modal>;
  const stem = fileStem(project, spoken);
  const ssml = ssmlOf(project, spoken, vendor);
  const own = project.syllables.some((s) => s.clip);
  const base = linkBase();

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch {
      notify('That export did not finish. Try again.');
    }
    setBusy(false);
  };
  const audio = () => run(async () => {
    const b = await encodeAudio(rendered, format, rate);
    download(b, `${stem}.${format}`);
    notify(`Saved ${stem}.${format}.`);
  });
  const share = () => run(async () => {
    const b = await encodeAudio(rendered, 'mp3', 48000);
    const file = new File([b], `${stem}.mp3`, { type: 'audio/mpeg' });
    await navigator.share({ files: [file], title: formsOf(project, spoken).pinyin }).catch((e: DOMException) => {
      if (e.name !== 'AbortError') throw e;
    });
  });
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'a.mp3', { type: 'audio/mpeg' })] });

  return (
    <Modal title={`Export ${project.text}`} wide>
      <div className="export">
        <Section title="Audio">
          <div className="row">
            <Choice label="Format" value={format} options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }]} onChange={setFormat} />
            <Choice label="Sample rate" value={rate} options={[{ value: 24000, label: '24 kHz' }, { value: 44100, label: '44.1 kHz' }, { value: 48000, label: '48 kHz' }]} onChange={setRate} />
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => void audio()}>Save audio</button>
            {canShare && <button className="btn" disabled={busy} onClick={() => void share()}>Send to an app</button>}
          </div>
        </Section>
        <Section title="Share">
          <div className="row">
            {base && <button className="btn" disabled={busy} onClick={() => void run(async () => {
              await copyText(base + (await shareHash(project)), own ? 'the link. It uses the built-in voice, because links cannot carry your recording' : 'the link');
            })}>Copy link</button>}
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              download(await cardPng(project, spoken, rendered), `${stem} card.png`);
              notify(`Saved ${stem} card.png.`);
            })}>Save picture card</button>
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              download(await webPage(project, spoken, rendered), `${stem}.html`);
              notify(`Saved ${stem}.html. It has the audio inside it.`);
            })}>Save web page</button>
          </div>
          <p className="note">{base && 'The link opens this name with every edit in place. '}The web page plays anywhere, with no connection needed.</p>
        </Section>
        <Section title="Keep editing later">
          <button className="btn" onClick={() => {
            download(new Blob([toFile([project], clips)], { type: 'application/json' }), `${stem}.mingyin.json`);
            notify(`Saved ${stem}.mingyin.json.`);
          }}>Save project file</button>
          <p className="note">Opens in Mingyin on any device{own ? ', with your recording included' : ''}.</p>
        </Section>
        <Section title="For speech software" aside={
          <button className="link" onClick={() => void copyText(ssml, 'the SSML')}>Copy</button>
        }>
          <Choice label="Service" value={vendor} options={[{ value: 'azure', label: 'Azure' }, { value: 'google', label: 'Google Cloud' }, { value: 'polly', label: 'Amazon Polly' }]} onChange={setVendor} />
          <pre className="code">{ssml}</pre>
          <p className="note">Carries the sounds and tones. Hand-drawn curves and timing have no equivalent in SSML.</p>
        </Section>
      </div>
    </Modal>
  );
}

function LibraryDialog() {
  const library = useStore((s) => s.library);
  const current = useStore((s) => s.project.id);
  const clips = useStore((s) => s.clips);
  const { openName, deleteName, duplicateName, importFile, newName, set, notify } = useStore.getState();
  const [find, setFind] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const q = find.trim().toLowerCase();
  const rows = library
    .map((p) => ({ p, f: formsOf(p, resolveProject(p)) }))
    .filter(({ p, f }) => !q || [p.text, f.hanzi, f.plain, f.pinyin].some((x) => x.toLowerCase().includes(q) || x.toLowerCase().replace(/\s/g, '').includes(q)))
    .sort((a, b) => b.p.updatedAt - a.p.updatedAt);
  return (
    <Modal title="Your names">
      <div className="row">
        <button className="btn primary" onClick={() => {
          newName();
          set({ dialog: null });
          setTimeout(() => document.getElementById('name-input')?.focus(), 50);
        }}><Icon name="plus" />New name</button>
        <button className="btn" onClick={() => file.current?.click()}><Icon name="import" />Open project file</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void f?.text().then((raw) => {
            if (importFile(raw)) set({ dialog: null });
            else notify('That is not a Mingyin project file.');
          });
        }} />
      </div>
      {library.length > 5 && <input className="text" type="search" placeholder="Find a name" aria-label="Find a name" value={find} onChange={(e) => setFind(e.target.value)} />}
      {library.length === 0 && <p className="note">Names you edit are saved here automatically, on this device only.</p>}
      {library.length > 0 && rows.length === 0 && <p className="note">No names match “{find}”.</p>}
      <ul className="library">
        {rows.map(({ p, f }) => (
          <li key={p.id} className={p.id === current ? 'on' : ''}>
            <button className="open" onClick={() => {
              openName(p);
              set({ dialog: null });
            }}>
              <span lang="zh" className="lib-hanzi">{f.hanzi || f.pinyin}</span>
              <span className="lib-side">{f.hanzi ? f.pinyin : ''}<small>{when(p.updatedAt)}</small></span>
            </button>
            <button className="iconbtn" aria-label={`Duplicate ${p.text}`} title="Duplicate" onClick={() => {
              duplicateName(p.id);
              set({ dialog: null });
            }}><Icon name="copy" size={18} /></button>
            <button className="iconbtn" aria-label={`Delete ${p.text}`} title="Delete" onClick={() => deleteName(p.id)}><Icon name="trash" size={18} /></button>
          </li>
        ))}
      </ul>
      {library.length > 1 && (
        <button className="link" onClick={() => {
          download(new Blob([toFile(library, clips)], { type: 'application/json' }), 'Mingyin names.json');
          notify('Saved Mingyin names.json.');
        }}>Back up all names to a file</button>
      )}
    </Modal>
  );
}

function when(t: number): string {
  const d = (Date.now() - t) / 864e5;
  if (d < 1 && new Date(t).getDate() === new Date().getDate()) return `Today, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined });
}

const KEYS: [string, string][] = [
  ['Space', 'Play or stop the name'],
  ['Enter', 'Play the selected syllable'],
  ['← →', 'Select the previous or next syllable'],
  ['↑ ↓', 'Raise or lower the selected syllable’s pitch'],
  ['1 2 3 4 0', 'Set the tone (0 is neutral)'],
  ['D', 'Switch between points and drawing'],
  ['P', 'Switch between pitch and loudness'],
  ['L', 'Loop'],
  ['O', 'Hear the dictionary version'],
  ['Ctrl Z', 'Undo'],
  ['Ctrl Shift Z', 'Redo'],
  ['Ctrl S', 'Export'],
];

function HelpDialog() {
  const { set } = useStore.getState();
  return (
    <Modal title="How to edit a name">
      <div className="help">
        <p><b>The five lines are pitch,</b> from 5 at the top of the voice to 1 at the bottom. The dark stroke is what you hear, and it swells where the voice is louder.</p>
        <p><b>Drag a point</b> to bend the pitch. Click the curve to add a point, and double-click a point to remove it. Switch to Draw to sketch a whole curve freehand.</p>
        <p><b>Drag the upright bars</b> under the curve to change length: the short bar ends the consonant, the tall bar ends the syllable. Drag a block sideways to change the pause before it.</p>
        <p><b>Hatched areas</b> are consonants. The curve starts where the vowel does.</p>
        <p><b>Red lines</b> are your own voice, after you record in Practice.</p>
        <h3>Keyboard</h3>
        <dl className="keys">
          {KEYS.map(([k, v]) => (
            <div key={k}><dt>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <button className="link" onClick={() => set({ dialog: 'about' })}>Voices, fonts and licences</button>
      </div>
    </Modal>
  );
}

function AboutDialog() {
  return (
    <Modal title="About Mingyin">
      <div className="help">
        <p>Mingyin (名音, “name sound”) reshapes recordings of real speakers. Everything runs on your device, and nothing you type or record is uploaded.</p>
        <h3>Voices</h3>
        <p><a href="https://github.com/hugolpz/audio-cmn/" target="_blank" rel="noreferrer">Audio-CMN</a> (CC BY-SA 4.0, 2015), Chen Wang, Yue Tan, Nicolas Vion, Hugo Pierre Lopez. The recordings were trimmed, levelled and re-encoded.</p>
        <p>Audio you export contains these recordings, so credit them if you publish it and share it under the same licence.</p>
        <h3>Fonts and code</h3>
        <p>LXGW WenKai and Fira Sans (SIL Open Font License). pinyin-pro, React and Zustand (MIT). lamejs (LGPL 3.0). Mingyin’s own code is MIT licensed.</p>
      </div>
    </Modal>
  );
}
