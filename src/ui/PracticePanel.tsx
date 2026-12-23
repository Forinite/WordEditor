import { useEffect, useRef, useState } from 'react';
import { SR } from '../engine/analyze.ts';
import { pinyinOf } from '../phon/syllables.ts';
import { player } from '../state/player.ts';
import { decodeAudio, RecordError, startRecording, type Recording } from '../state/recorder.ts';
import { playName, useStore } from '../state/store.ts';
import { Section } from './controls.tsx';
import { Icon } from './icons.tsx';

const VERDICT = { close: 'Close', near: 'Nearly', off: 'Off', unheard: 'Not heard' };

export function PracticePanel() {
  const practice = useStore((s) => s.practice);
  const spoken = useStore((s) => s.spoken);
  const rendered = useStore((s) => s.rendered);
  const { addRecording, useRecording, set, select } = useStore.getState();
  const [rec, setRec] = useState<Recording | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const recRef = useRef<Recording | null>(null);
  recRef.current = rec;

  useEffect(() => () => recRef.current?.cancel(), []);
  useEffect(() => {
    if (!rec) return;
    let id = 0;
    const limit = window.setTimeout(() => void finish(rec), 8000);
    const tick = () => {
      if (meter.current) meter.current.style.transform = `scaleX(${rec.level()})`;
      id = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(limit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);

  const fail = (e: unknown) => setError(e instanceof RecordError ? e.message : 'The recording could not be read. Try again.');
  const begin = async () => {
    setError(null);
    player.stop();
    setBusy(true);
    try {
      setRec(await startRecording());
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const finish = async (r: Recording) => {
    setRec(null);
    setBusy(true);
    try {
      addRecording(await r.stop());
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const open = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    setBusy(true);
    try {
      addRecording(await decodeAudio(await f.arrayBuffer()));
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const stale = practice && practice.target !== rendered;

  return (
    <>
      <Section title="Say it yourself">
        <p className="note">Listen, then record the whole name once. Your pitch appears on the sheet in red, over the target.</p>
        <div className="row">
          <button className="btn" onClick={playName} disabled={!!rec}><Icon name="play" />Listen</button>
          {rec ? (
            <button className="btn recording" onClick={() => void finish(rec)}><Icon name="stop" />Finish</button>
          ) : (
            <button className="btn primary" onClick={() => void begin()} disabled={busy}><Icon name="mic" />{practice ? 'Record again' : 'Record'}</button>
          )}
        </div>
        {rec && <div className="meter" aria-label="Input level"><div ref={meter} /></div>}
        {error && <p className="problem" role="alert">{error}</p>}
        <button className="link" onClick={() => file.current?.click()} disabled={busy || !!rec}>Import an audio file instead</button>
        <input ref={file} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm" hidden onChange={(e) => {
          void open(e.target.files?.[0]);
          e.target.value = '';
        }} />
      </Section>

      {practice && (
        <Section title={`Your attempt: ${practice.attempt.score} out of 100`} aside={<button className="link" onClick={() => set({ practice: null })}>Clear</button>}>
          {stale && <p className="note">The name has changed since you recorded this. Record again to compare.</p>}
          <ul className="attempt">
            {practice.attempt.results.map((r, i) => (
              <li key={i}>
                <button onClick={() => {
                  select(i);
                  const a = practice.align.syllables[i];
                  void player.play('attempt', { audio: practice.align.audio, sampleRate: SR }, { from: a.start / SR, to: a.end / SR });
                }}>
                  <span className="attempt-name">{spoken[i] ? spoken[i].src.hanzi || pinyinOf(spoken[i].phones, spoken[i].tone) : ''}</span>
                  <span className={`verdict ${r.verdict}`}>{VERDICT[r.verdict]}</span>
                  <span className="attempt-hint">{r.hint}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn" onClick={() => {
              const s = practice.align.syllables;
              void player.play('attempt', { audio: practice.align.audio, sampleRate: SR }, { from: Math.max(0, s[0].start / SR - 0.05), to: s[s.length - 1].end / SR + 0.05 });
            }}><Icon name="play" />Hear yours</button>
          </div>
        </Section>
      )}
      {practice && !stale && (
        <Section title="Use this recording as the voice">
          <p className="note">Swap the built-in speaker for this recording, then reshape its tones and timing. This works best when the name’s owner says it.</p>
          <button className="btn" onClick={useRecording}>Use my recording</button>
        </Section>
      )}
    </>
  );
}
