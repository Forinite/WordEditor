import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { formsOf } from '../forms.ts';
import type { Tone } from '../phon/syllables.ts';
import { V_MAX, V_MIN } from '../phon/tones.ts';
import { player } from '../state/player.ts';
import { playDictionary, playName, playSyllable, previewEdit, useStore, type Panel } from '../state/store.ts';
import { AccentPanel } from './AccentPanel.tsx';
import { Choice } from './controls.tsx';
import { copyText, Dialogs, ToastView } from './Dialogs.tsx';
import { Icon } from './icons.tsx';
import { PracticePanel } from './PracticePanel.tsx';
import { ShapePanel } from './ShapePanel.tsx';
import { SoundPanel } from './SoundPanel.tsx';
import { Stage } from './Stage.tsx';
import { VoicePanel } from './VoicePanel.tsx';

const PANELS: { id: Panel; name: string }[] = [
  { id: 'sound', name: 'Sound' }, { id: 'shape', name: 'Shape' }, { id: 'voice', name: 'Voice' }, { id: 'accent', name: 'Accent' }, { id: 'practice', name: 'Practice' },
];

export function App() {
  const panel = useStore((s) => s.panel);
  const lens = useStore((s) => s.lens);
  const tool = useStore((s) => s.tool);
  const theme = useStore((s) => s.prefs.theme);
  const dialog = useStore((s) => s.dialog);
  const { set } = useStore.getState();
  useShortcuts();
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const t = theme === 'auto' ? (dark.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#111a30' : '#dfece4');
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [theme]);

  return (
    <div className="app">
      <Header />
      <main className="work">
        <div className="left">
          <div className="paper">
            <div className="paper-tools">
              <Choice label="What to edit" value={lens} options={[{ value: 'pitch', label: 'Pitch' }, { value: 'loudness', label: 'Loudness' }]} onChange={(v) => set({ lens: v })} />
              <Choice label="Editing tool" value={tool} options={[{ value: 'points', label: 'Points' }, { value: 'draw', label: 'Draw' }]} onChange={(v) => set({ tool: v })} />
            </div>
            <Stage />
          </div>
          <Transport />
          <Forms />
        </div>
        <aside className="panel">
          <div className="tabs" role="tablist" aria-label="Editing panels">
            {PANELS.map((p) => (
              <button key={p.id} role="tab" id={`tab-${p.id}`} aria-selected={panel === p.id} aria-controls="panel-body" onClick={() => set({ panel: p.id })}>{p.name}</button>
            ))}
          </div>
          <div className="panel-body" id="panel-body" role="tabpanel" aria-labelledby={`tab-${panel}`} key={panel}>
            {panel === 'sound' && <SoundPanel />}
            {panel === 'shape' && <ShapePanel />}
            {panel === 'voice' && <VoicePanel />}
            {panel === 'accent' && <AccentPanel />}
            {panel === 'practice' && <PracticePanel />}
          </div>
        </aside>
      </main>
      <Dialogs />
      {!dialog && <ToastView />}
    </div>
  );
}

function Header() {
  const text = useStore((s) => s.inputText);
  const problem = useStore((s) => s.inputProblem);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const theme = useStore((s) => s.prefs.theme);
  const { typeName, undo, redo, set, setPrefs } = useStore.getState();
  // Input methods for Chinese send half-typed pinyin first; wait until a character is chosen.
  const [composing, setComposing] = useState<string | null>(null);
  const isDark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <header className="top">
      <div className="brand" aria-label="Mingyin"><span lang="zh" aria-hidden="true">名音</span><b>Mingyin</b></div>
      <div className="namebox">
        <input id="name-input" className="name-input" value={composing ?? text} placeholder="Type a Chinese name or pinyin" aria-label="Chinese name, in characters or pinyin"
          autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={60} lang="zh"
          onFocus={(e) => e.target.select()}
          onCompositionStart={() => setComposing(text)}
          onCompositionEnd={(e) => {
            setComposing(null);
            typeName(e.currentTarget.value);
          }}
          onChange={(e) => (composing !== null ? setComposing(e.target.value) : typeName(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && composing === null) {
              e.currentTarget.blur();
              playName();
            }
          }} />
        {problem && <p className="name-problem" role="status">{problem}</p>}
      </div>
      <nav className="top-actions" aria-label="Actions">
        <button className="iconbtn" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><Icon name="undo" /></button>
        <button className="iconbtn" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Icon name="redo" /></button>
        <button className="iconbtn" onClick={() => setPrefs({ theme: isDark ? 'light' : 'dark' })} aria-label={isDark ? 'Use light theme' : 'Use dark theme'} title={isDark ? 'Light theme' : 'Dark theme'}><Icon name={isDark ? 'sun' : 'moon'} /></button>
        <button className="iconbtn" onClick={() => set({ dialog: 'help' })} aria-label="Help" title="Help and shortcuts"><Icon name="help" /></button>
        <button className="btn" onClick={() => set({ dialog: 'library' })}><Icon name="names" size={18} /><span className="wide-only">Names</span></button>
        <button className="btn primary" onClick={() => set({ dialog: 'export' })}><Icon name="share" size={18} /><span className="wide-only">Export</span></button>
      </nav>
    </header>
  );
}

function Transport() {
  const source = useSyncExternalStore(player.subscribe, player.getSource);
  const loop = useStore((s) => s.loop);
  const pace = useStore((s) => s.pace);
  const auto = useStore((s) => s.prefs.playOnEdit);
  const ready = useStore((s) => s.rendered !== null);
  const { set, setPrefs } = useStore.getState();
  return (
    <div className="transport">
      <button className="playbtn" disabled={!ready} onClick={() => (source ? player.stop() : playName())} aria-label={source ? 'Stop' : 'Play the name'} title="Space">
        <Icon name={source ? 'stop' : 'play'} size={26} />
      </button>
      <button className="btn" disabled={!ready} onClick={() => playSyllable()} title="Enter">Syllable</button>
      <button className="btn" disabled={!ready} onClick={() => void playDictionary()} title="Hear the name without your edits (O)">Dictionary version</button>
      <button className="btn toggled" aria-pressed={loop} onClick={() => set({ loop: !loop })} title="Loop (L)"><Icon name="loop" size={18} />Loop</button>
      <Choice label="Listening speed" value={pace} options={[{ value: 1, label: '1×' }, { value: 0.7, label: '0.7×' }, { value: 0.45, label: '0.45×' }]} onChange={(v) => set({ pace: v })} />
      <label className="toggle small"><input type="checkbox" checked={auto} onChange={(e) => setPrefs({ playOnEdit: e.target.checked })} /><span className="toggle-text">Play after each edit</span></label>
    </div>
  );
}

function Forms() {
  const project = useStore((s) => s.project);
  const spoken = useStore((s) => s.spoken);
  const f = useMemo(() => formsOf(project, spoken), [project, spoken]);
  const rows: [string, string, string][] = [
    ['Pinyin', f.pinyin, 'the pinyin'],
    ['Say it like', f.respelling, 'the spelling'],
    ['IPA', f.ipa, 'the IPA'],
    ['Zhuyin', f.zhuyin, 'the zhuyin'],
    ['Wade–Giles', f.wadeGiles, 'the Wade–Giles spelling'],
    ['Numbered', f.numbered, 'the numbered pinyin'],
  ];
  return (
    <dl className="forms">
      {rows.map(([k, v, what]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd><button onClick={() => void copyText(v, what)} title="Copy">{v}<Icon name="copy" size={15} /></button></dd>
        </div>
      ))}
    </dl>
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const s = useStore.getState();
      const el = e.target as HTMLElement;
      const typing = el.matches('input:not([type=range]):not([type=checkbox]), textarea, select');
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        s.set({ dialog: 'export' });
        return;
      }
      if (s.dialog || typing) return;
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === ' ') {
        if (el.matches('button, input[type=checkbox]') && !el.matches('.char, .playbtn')) return;
        e.preventDefault();
        if (player.source) player.stop();
        else playName();
      } else if (e.key === 'Enter') {
        if (el.matches('button, a')) return;
        playSyllable();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (el.matches('input[type=range]')) return;
        s.select(s.selected + (e.key === 'ArrowLeft' ? -1 : 1));
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (el.matches('input[type=range]')) return;
        e.preventDefault();
        const d = e.key === 'ArrowUp' ? 0.2 : -0.2;
        const pts = s.spoken[s.selected].contour;
        s.editSyllable(s.selected, (x) => ({ ...x, contour: pts.map((p) => ({ t: p.t, v: Math.min(V_MAX, Math.max(V_MIN, p.v + d)) })) }), 'op');
        previewEdit();
      } else if (/^[0-4]$/.test(e.key)) {
        s.editSyllable(s.selected, (x) => ({ ...x, tone: Number(e.key) as Tone, contour: null, toneGiven: true }));
        previewEdit();
      } else if (k === 'd') s.set({ tool: s.tool === 'draw' ? 'points' : 'draw' });
      else if (k === 'p') s.set({ lens: s.lens === 'pitch' ? 'loudness' : 'pitch' });
      else if (k === 'l') s.set({ loop: !s.loop });
      else if (k === 'o') void playDictionary();
      else if (e.key === '?') s.set({ dialog: 'help' });
      else if (e.key === 'Escape') player.stop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
