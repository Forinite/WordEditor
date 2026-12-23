/** Saved names live in localStorage; recordings, which are large, live in IndexedDB. */
import type { Project } from '../model.ts';

const KEY = 'mingyin.names.v1';
const PREFS = 'mingyin.prefs.v1';

export interface Prefs {
  theme: 'light' | 'dark' | 'auto';
  playOnEdit: boolean;
  lastId: string | null;
  seenHint: boolean;
}
export const defaultPrefs: Prefs = { theme: 'auto', playOnEdit: true, lastId: null, seenHint: false };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadLibrary = (): Project[] => read<Project[]>(KEY, []).filter((p) => p && Array.isArray(p.syllables));
export const saveLibrary = (list: Project[]): boolean => write(KEY, list);
export const loadPrefs = (): Prefs => ({ ...defaultPrefs, ...read<Partial<Prefs>>(PREFS, {}) });
export const savePrefs = (p: Prefs): boolean => write(PREFS, p);

let dbJob: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbJob ??= new Promise((ok, fail) => {
    const req = indexedDB.open('mingyin', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('clips');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  return dbJob;
}
function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((ok, fail) => {
        const req = fn(d.transaction('clips', mode).objectStore('clips'));
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      }),
  );
}
export const saveClip = (id: string, data: Float32Array): Promise<unknown> => run('readwrite', (s) => s.put(data, id));
export const loadClip = (id: string): Promise<Float32Array | undefined> => run('readonly', (s) => s.get(id) as IDBRequest<Float32Array | undefined>);
/** Remove recordings that no saved name uses any more. */
export async function sweepClips(used: Set<string>): Promise<void> {
  const keys = (await run('readonly', (s) => s.getAllKeys())) as string[];
  await Promise.all(keys.filter((k) => !used.has(k)).map((k) => run('readwrite', (s) => s.delete(k))));
}
