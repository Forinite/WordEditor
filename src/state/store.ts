import { create } from 'zustand';
import voiceIndex from '../engine/voice-index.json';
import { VoiceBank, type BankIndex, type SpeakerId } from '../engine/bank.ts';
import { isPrepared, prepare, render, type Rendered } from '../engine/render.ts';
import { alignRecording, speakerRange, type Alignment } from '../engine/align.ts';
import { compare, type Attempt } from '../engine/compare.ts';
import { parseName } from '../phon/names.ts';
import { resolveProject, type Spoken } from '../resolve.ts';
import { dictionaryVersion, makeSyllable, projectFromText, uid } from '../project.ts';
import type { Project, Syllable } from '../model.ts';
import { player } from './player.ts';
import { cleanProject, fromFile, readShareHash } from './share.ts';
import { loadClip, loadLibrary, loadPrefs, saveClip, saveLibrary, savePrefs, sweepClips, type Prefs } from './storage.ts';

export const bank = new VoiceBank(voiceIndex as unknown as Record<SpeakerId, BankIndex>, async (path) => {
  const res = await fetch(new URL(path, document.baseURI));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.arrayBuffer();
});

export type Panel = 'sound' | 'shape' | 'voice' | 'accent' | 'practice';
export type Lens = 'pitch' | 'loudness';
export type Tool = 'points' | 'draw';
export type Dialog = 'export' | 'library' | 'help' | 'about' | null;

export interface Practice {
  audio: Float32Array;
  align: Alignment;
  attempt: Attempt;
  /** The target when it was recorded; the overlay hides once the target changes. */
  target: Rendered;
}
export interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

interface State {
  project: Project;
  spoken: Spoken[];
  rendered: Rendered | null;
  loadError: string | null;
  past: Project[];
  future: Project[];
  selected: number;
  panel: Panel;
  lens: Lens;
  tool: Tool;
  dialog: Dialog;
  loop: boolean;
  pace: number;
  library: Project[];
  clips: Map<string, Float32Array>;
  prefs: Prefs;
  practice: Practice | null;
  toast: Toast | null;
  inputText: string;
  inputProblem: string | null;

  edit: (fn: (p: Project) => Project, key?: string) => void;
  editSyllable: (i: number, fn: (s: Syllable) => Syllable, key?: string) => void;
  undo: () => void;
  redo: () => void;
  endGesture: () => void;
  select: (i: number) => void;
  set: (s: Partial<Pick<State, 'panel' | 'lens' | 'tool' | 'dialog' | 'loop' | 'pace' | 'practice'>>) => void;
  setPrefs: (p: Partial<Prefs>) => void;
  typeName: (text: string) => void;
  newName: () => void;
  openName: (p: Project) => void;
  duplicateName: (id: string) => void;
  deleteName: (id: string) => void;
  importFile: (raw: string) => boolean;
  addRecording: (audio: Float32Array) => void;
  useRecording: () => void;
  notify: (text: string, undo?: () => void) => void;
  refresh: () => void;
}

const SAMPLE = '王小明';
const library = loadLibrary().map(cleanProject).filter((p): p is Project => !!p);
const prefs = loadPrefs();
const first = library.find((p) => p.id === prefs.lastId) ?? library[0] ?? projectFromText(SAMPLE);

let lastKey = '';
let lastAt = 0;
let renderTicket = 0;

const usedClips = (list: Project[]) => new Set(list.flatMap((p) => p.syllables.flatMap((s) => (s.clip ? [s.clip.clipId] : []))));

export const useStore = create<State>((set, get) => {
  /** Resolve + render, loading recordings first if they are not here yet. */
  const refresh = () => {
    const { project, clips } = get();
    const spoken = resolveProject(project);
    const ticket = ++renderTicket;
    if (isPrepared(bank, project, spoken)) {
      const rendered = render(bank, clips, project, spoken);
      set({ spoken, rendered: rendered ?? get().rendered, loadError: null });
      return;
    }
    set({ spoken, rendered: get().rendered && get().rendered!.layout.length === spoken.length ? get().rendered : null });
    prepare(bank, project, spoken).then(
      () => {
        if (ticket === renderTicket) refresh();
      },
      () => {
        if (ticket === renderTicket) set({ loadError: 'The voice recordings did not load. Check your connection and try again.' });
      },
    );
  };

  let saveTimer = 0;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const { project, library: list, past } = get();
      // An untouched starter name is not worth saving.
      if (!past.length && !list.some((p) => p.id === project.id)) return;
      const next = [project, ...list.filter((p) => p.id !== project.id)];
      set({ library: next });
      if (!saveLibrary(next)) get().notify('This browser is not saving names. Export a project file to keep your work.');
      get().setPrefs({ lastId: project.id });
    }, 400);
  };

  const commit = (project: Project, extra: Partial<State> = {}) => {
    set({ project, ...extra });
    refresh();
    persist();
  };

  const loadProject = (p: Project) => {
    lastKey = '';
    player.stop();
    set({ past: [], future: [], selected: 0, practice: null, inputText: p.text, inputProblem: null });
    commit(p);
    const missing = [...usedClips([p])].filter((id) => !get().clips.has(id));
    if (missing.length) {
      void Promise.all(missing.map((id) => loadClip(id).then((d) => [id, d] as const))).then((got) => {
        const clips = new Map(get().clips);
        const lost = new Set<string>();
        for (const [id, d] of got) {
          if (d) clips.set(id, d);
          else lost.add(id);
        }
        set({ clips });
        if (lost.size) {
          set({ project: { ...get().project, syllables: get().project.syllables.map((s) => (s.clip && lost.has(s.clip.clipId) ? { ...s, clip: null } : s)) } });
          get().notify('A recording used in this name is missing from this device, so the built-in voice is used instead.');
        }
        refresh();
      });
    }
  };

  return {
    project: first,
    spoken: resolveProject(first),
    rendered: null,
    loadError: null,
    past: [],
    future: [],
    selected: 0,
    panel: 'sound',
    lens: 'pitch',
    tool: 'points',
    dialog: null,
    loop: false,
    pace: 1,
    library,
    clips: new Map(),
    prefs,
    practice: null,
    toast: null,
    inputText: first.text,
    inputProblem: null,

    edit: (fn, key = '') => {
      const { project, past } = get();
      const next = { ...fn(project), updatedAt: Date.now() };
      const now = performance.now();
      const merge = key !== '' && key === lastKey && now - lastAt < 1200;
      lastKey = key;
      lastAt = now;
      commit(next, { past: merge ? past : [...past.slice(-199), project], future: [], selected: Math.min(get().selected, next.syllables.length - 1) });
    },
    editSyllable: (i, fn, key = '') =>
      get().edit((p) => ({ ...p, syllables: p.syllables.map((s, k) => (k === i ? fn(s) : s)) }), key && `${key}:${i}`),
    endGesture: () => {
      lastKey = '';
    },
    undo: () => {
      const { past, future, project } = get();
      const prev = past[past.length - 1];
      if (!prev) return;
      lastKey = '';
      commit(prev, { past: past.slice(0, -1), future: [project, ...future], inputText: prev.text, inputProblem: null, selected: Math.min(get().selected, prev.syllables.length - 1) });
    },
    redo: () => {
      const { past, future, project } = get();
      const next = future[0];
      if (!next) return;
      lastKey = '';
      commit(next, { past: [...past, project], future: future.slice(1), inputText: next.text, inputProblem: null, selected: Math.min(get().selected, next.syllables.length - 1) });
    },
    select: (i) => set({ selected: Math.max(0, Math.min(get().project.syllables.length - 1, i)) }),
    set: (s) => set(s),
    setPrefs: (p) => {
      const next = { ...get().prefs, ...p };
      set({ prefs: next });
      savePrefs(next);
    },

    typeName: (text) => {
      set({ inputText: text });
      const parsed = parseName(text);
      if (!text.trim()) {
        set({ inputProblem: null });
        return;
      }
      if (!parsed.syllables.length) {
        set({ inputProblem: 'Not a Chinese name yet. Type characters, or pinyin such as Wáng Xiǎomíng or wang2 xiao3 ming2.' });
        return;
      }
      let problem: string | null = null;
      if (parsed.skipped.length) problem = `Skipped “${parsed.skipped.join(' ')}”, which is not a Chinese syllable.`;
      else if (parsed.syllables.some((s) => !s.toneGiven)) problem = 'No tones given, so first tone is used. Pick each tone in the Sound panel, or type characters.';
      set({ inputProblem: problem });
      if (text.trim() === get().project.text) return;
      get().edit((p) => {
        // Keep the edits on syllables that did not change.
        const pool = [...p.syllables];
        const syllables = parsed.syllables.map((n, i) => {
          const same = (s: Syllable | undefined) =>
            !!s && s.hanzi === n.hanzi && (n.hanzi !== '' || (s.initial === n.initial && s.final === n.final && s.tone === n.tone));
          const at = same(pool[i]) ? i : pool.findIndex(same);
          if (at < 0) return makeSyllable(n);
          const kept = pool[at];
          pool.splice(at, 1, undefined as never);
          return kept;
        });
        return { ...p, text: text.trim(), surnameLen: parsed.surnameLen, syllables };
      }, 'type');
    },
    newName: () => {
      const p = projectFromText(SAMPLE);
      loadProject({ ...p, voice: get().project.voice });
      set({ inputText: '' });
    },
    openName: (p) => loadProject(p),
    duplicateName: (id) => {
      const src = get().library.find((p) => p.id === id);
      if (!src) return;
      const copy = { ...src, id: uid(), createdAt: Date.now(), updatedAt: Date.now() };
      set({ library: [copy, ...get().library] });
      loadProject(copy);
      get().notify('Duplicated. You are editing the copy.');
    },
    deleteName: (id) => {
      const list = get().library;
      const gone = list.find((p) => p.id === id);
      const rest = list.filter((p) => p.id !== id);
      set({ library: rest });
      saveLibrary(rest);
      if (get().project.id === id) loadProject(rest[0] ?? projectFromText(SAMPLE));
      if (gone) {
        get().notify(`Deleted ${gone.text}.`, () => {
          const back = [gone, ...get().library.filter((p) => p.id !== gone.id)];
          set({ library: back });
          saveLibrary(back);
        });
      }
    },
    importFile: (raw) => {
      const f = fromFile(raw);
      if (!f) return false;
      const clips = new Map(get().clips);
      f.clips.forEach((d, id) => {
        clips.set(id, d);
        void saveClip(id, d).catch(() => undefined);
      });
      const have = new Set(get().library.map((p) => p.id));
      const names = f.names.map((n) => (have.has(n.id) ? { ...n, id: uid() } : n));
      const next = [...names, ...get().library];
      set({ clips, library: next });
      saveLibrary(next);
      loadProject(names[0]);
      get().notify(names.length === 1 ? `Opened ${names[0].text}.` : `Added ${names.length} names.`);
      return true;
    },

    addRecording: (audio) => {
      const { rendered } = get();
      if (!rendered) return;
      const align = alignRecording(audio, rendered);
      set({ practice: { audio, align, attempt: compare(align, rendered), target: rendered }, panel: 'practice' });
    },
    useRecording: () => {
      const pr = get().practice;
      if (!pr) return;
      const id = `clip-${uid()}`;
      const clips = new Map(get().clips).set(id, pr.align.audio);
      set({ clips });
      void saveClip(id, pr.align.audio).catch(() => get().notify('The recording could not be stored, so it will be gone after you close this page.'));
      const range = speakerRange(pr.align.f0, pr.align.rms);
      get().edit((p) => ({
        ...p,
        voice: { ...p.voice, size: 1, breath: 0, ...(range ? { register: range.register, range: Math.round(range.range * 10) / 10 } : {}) },
        syllables: p.syllables.map((s, i) => {
          const a = pr.align.syllables[i];
          return a ? { ...s, clip: { clipId: id, start: a.start, end: a.end, boundary: a.boundary - a.start } } : s;
        }),
      }));
      set({ practice: null });
      get().notify('Your recording is now the voice. The curves reshape it.');
    },
    notify: (text, undo) => {
      const id = Date.now() + Math.random();
      set({ toast: { id, text, undo } });
      window.setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, undo ? 7000 : 4500);
    },
    refresh,
  };
});

/** Load the first name, or one from a shared link. */
export async function boot(): Promise<void> {
  const s = useStore.getState();
  const shared = await readShareHash(location.hash);
  if (shared) {
    useStore.setState({ library: [shared, ...s.library] });
    history.replaceState(null, '', location.pathname + location.search);
    s.openName(shared);
    s.notify(`Opened ${shared.text} from a link. It is saved in your names.`);
  } else s.openName(s.project);
  sweepClips(usedClips(useStore.getState().library)).catch(() => undefined);
}

// ——— Playback ———

/** The sound at the current practice speed. Slowing re-times the voice; it does not lower it. */
export function soundFor(project: Project): Rendered | null {
  const { pace, clips } = useStore.getState();
  const p = pace === 1 ? project : { ...project, voice: { ...project.voice, speed: project.voice.speed * pace } };
  return render(bank, clips, p, resolveProject(p));
}

export function playName(): void {
  const cut = () => {
    const sound = soundFor(useStore.getState().project);
    return sound && { sound };
  };
  const a = cut();
  if (a) void player.play('name', a.sound, { next: () => (useStore.getState().loop ? cut() : null) });
}

export function playSyllable(i?: number): void {
  const cut = () => {
    const s = useStore.getState();
    const k = i ?? s.selected;
    const sound = soundFor(s.project);
    const l = sound?.layout[k];
    return sound && l ? { sound, from: Math.max(0, l.start - 0.005), to: k === sound.layout.length - 1 ? undefined : l.end } : null;
  };
  const a = cut();
  if (a) void player.play('syllable', a.sound, { from: a.from, to: a.to, next: () => (useStore.getState().loop ? cut() : null) });
}

export async function playDictionary(): Promise<void> {
  const d = dictionaryVersion(useStore.getState().project);
  await prepare(bank, d, resolveProject(d));
  const sound = soundFor(d);
  if (sound) void player.play('dictionary', sound);
}

let editTimer = 0;
/** After an edit, let the person hear the syllable they just changed. */
export function previewEdit(whole = false): void {
  clearTimeout(editTimer);
  editTimer = window.setTimeout(() => {
    const s = useStore.getState();
    if (!s.prefs.playOnEdit || player.source === 'name') return;
    const go = () => (whole || s.project.syllables.length === 1 ? playName() : playSyllable());
    if (isPrepared(bank, s.project, resolveProject(s.project))) go();
    else void prepare(bank, s.project, resolveProject(s.project)).then(go, () => undefined);
  }, 60);
}
