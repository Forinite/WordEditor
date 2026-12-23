import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as RPointer } from 'react';
import { levelToHz, type Rendered, type SyllableLayout } from '../engine/render.ts';
import { curveAt, simplify, V_MAX, V_MIN, type Pt } from '../phon/tones.ts';
import { pinyinOf } from '../phon/syllables.ts';
import type { Syllable } from '../model.ts';
import type { Spoken } from '../resolve.ts';
import { player } from '../state/player.ts';
import { playSyllable, previewEdit, useStore } from '../state/store.ts';

const HEIGHT = 276;
const TOP = 30;
const BOTTOM = 24;
const LEFT = 38;
const RIGHT = 20;
const STRIP = 54;
const DB_MIN = -24;
const DB_MAX = 6;
const FLAT_LOUD: Pt[] = [{ t: 0, v: 0 }, { t: 0.5, v: 0 }, { t: 1, v: 0 }];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type Drag =
  | { kind: 'point'; syl: number; index: number }
  | { kind: 'draw'; syl: number; path: Pt[] }
  | { kind: 'boundary' | 'end' | 'gap'; syl: number; x0: number; onset0: number; dur0: number; gap0: number };

export function Stage() {
  const project = useStore((s) => s.project);
  const spoken = useStore((s) => s.spoken);
  const rendered = useStore((s) => s.rendered);
  const selected = useStore((s) => s.selected);
  const lens = useStore((s) => s.lens);
  const tool = useStore((s) => s.tool);
  const practice = useStore((s) => s.practice);
  const loadError = useStore((s) => s.loadError);
  const { select, editSyllable, endGesture, refresh } = useStore.getState();
  const [ref, width] = useWidth<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const lastTap = useRef<{ at: number; index: number; syl: number } | null>(null);
  const [dragging, setDragging] = useState<Drag['kind'] | null>(null);
  const [trail, setTrail] = useState<{ syl: number; path: Pt[] } | null>(null);
  const [activePoint, setActivePoint] = useState<number | null>(null);
  // While timing is being dragged the time scale stays put, or the edge would run from the pointer.
  const [heldSpan, setHeldSpan] = useState<number | null>(null);

  const ready = rendered && rendered.layout.length === spoken.length ? rendered : null;
  const span = heldSpan ?? Math.max(0.75, ready?.layout.at(-1)?.end ?? 1) * 1.02;
  const X = useCallback((sec: number) => LEFT + (sec / span) * Math.max(10, width - LEFT - RIGHT), [span, width]);
  const secPerPx = span / Math.max(10, width - LEFT - RIGHT);

  const lo = lens === 'pitch' ? 0.6 : DB_MIN;
  const hi = lens === 'pitch' ? 5.4 : DB_MAX;
  const Y = useCallback((v: number) => TOP + ((hi - v) / (hi - lo)) * (HEIGHT - TOP - BOTTOM), [hi, lo]);
  const unY = (y: number) => hi - ((y - TOP) / (HEIGHT - TOP - BOTTOM)) * (hi - lo);

  /** Where a curve's t=0…1 lies: the vowel for pitch, the whole syllable for loudness. */
  const spanOf = (l: SyllableLayout): [number, number] => [lens === 'pitch' ? l.onsetEnd : l.start, l.end];
  const curveOf = (i: number): Pt[] => (lens === 'pitch' ? spoken[i].contour : (spoken[i].src.loudness ?? FLAT_LOUD));
  const writeCurve = (i: number, pts: Pt[], key: string) =>
    editSyllable(i, (s) => (lens === 'pitch' ? { ...s, contour: pts } : { ...s, loudness: pts }), key);
  const bounds: [number, number] = lens === 'pitch' ? [V_MIN, V_MAX] : [DB_MIN, DB_MAX];

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const sylAt = (x: number) => {
    if (!ready) return -1;
    const i = ready.layout.findIndex((l) => x <= X(l.end) + 3);
    return i < 0 ? ready.layout.length - 1 : i;
  };

  const startDrag = (e: RPointer, d: Drag) => {
    e.preventDefault();
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = d;
    setDragging(d.kind);
    endGesture();
  };

  const onCanvasDown = (e: RPointer) => {
    if (!ready || e.button !== 0) return;
    const { x, y } = local(e);
    const i = sylAt(x);
    if (i < 0) return;
    if (i !== selected) {
      select(i);
      setActivePoint(null);
    }
    const [a, b] = spanOf(ready.layout[i]);
    const t = (x - X(a)) / Math.max(1, X(b) - X(a));
    if (tool === 'draw') {
      const p = { t: clamp(t, 0, 1), v: clamp(unY(y), ...bounds) };
      startDrag(e, { kind: 'draw', syl: i, path: [p] });
      setTrail({ syl: i, path: [p] });
      return;
    }
    if (t < 0 || t > 1) return;
    const pts = curveOf(i);
    if (Math.abs(Y(curveAt(pts, t)) - y) > 16 || pts.length >= 12) return;
    if (pts.some((p) => Math.abs(p.t - t) * (X(b) - X(a)) < 10)) return;
    const next = [...pts, { t, v: clamp(unY(y), ...bounds) }].sort((p, q) => p.t - q.t);
    const index = next.findIndex((p) => p.t === t);
    startDrag(e, { kind: 'point', syl: i, index });
    setActivePoint(index);
    writeCurve(i, next, 'pt');
  };

  const onMove = (e: RPointer) => {
    const d = drag.current;
    if (!d || !ready) return;
    const { x, y } = local(e);
    const l = ready.layout[d.syl];
    if (d.kind === 'point') {
      const pts = curveOf(d.syl).map((p) => ({ ...p }));
      const [a, b] = spanOf(l);
      const t = (x - X(a)) / Math.max(1, X(b) - X(a));
      const p = pts[d.index];
      if (!p) return;
      p.v = clamp(unY(y), ...bounds);
      if (d.index > 0 && d.index < pts.length - 1) p.t = clamp(t, pts[d.index - 1].t + 0.03, pts[d.index + 1].t - 0.03);
      writeCurve(d.syl, pts, 'pt');
    } else if (d.kind === 'draw') {
      const [a, b] = spanOf(l);
      const p = { t: clamp((x - X(a)) / Math.max(1, X(b) - X(a)), 0, 1), v: clamp(unY(y), ...bounds) };
      // Going back over the line redraws that part.
      const dir = p.t >= d.path[d.path.length - 1].t;
      d.path = [...d.path.filter((q) => (dir ? q.t < p.t - 0.004 : q.t > p.t + 0.004)), p];
      if (!dir) d.path.sort((q, r) => q.t - r.t);
      setTrail({ syl: d.syl, path: [...d.path] });
    } else {
      const ms = (x - d.x0) * secPerPx * 1000 * project.voice.speed;
      if (d.kind === 'end') editSyllable(d.syl, (s) => ({ ...s, dur: Math.round(clamp(d.dur0 + ms, d.onset0 + 60, 1500)) }), 'time');
      if (d.kind === 'boundary') {
        const onset = Math.round(clamp(d.onset0 + ms, 0, 600));
        editSyllable(d.syl, (s) => ({ ...s, onset, dur: Math.round(d.dur0 - d.onset0 + onset) }), 'time');
      }
      if (d.kind === 'gap') editSyllable(d.syl, (s) => ({ ...s, gap: Math.round(clamp(d.gap0 + ms, -120, 800)) }), 'time');
    }
  };

  const onUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(null);
    setHeldSpan(null);
    if (d.kind === 'draw') {
      setTrail(null);
      if (d.path.length > 3 && d.path[d.path.length - 1].t - d.path[0].t > 0.08) {
        const old = curveOf(d.syl);
        const a = d.path[0].t;
        const b = d.path[d.path.length - 1].t;
        const kept = [
          ...(a > 0.12 ? old.filter((p) => p.t < a - 0.03) : []),
          ...d.path.map((p) => ({ t: a <= 0.12 && p.t === a ? 0 : b >= 0.88 && p.t === b ? 1 : p.t, v: p.v })),
          ...(b < 0.88 ? old.filter((p) => p.t > b + 0.03) : []),
        ];
        writeCurve(d.syl, simplify(kept, lens === 'pitch' ? 0.1 : 0.8, 9), '');
        previewEdit();
      }
    } else previewEdit(d.kind === 'gap');
    endGesture();
  };

  const timing = (e: RPointer, kind: 'boundary' | 'end' | 'gap', i: number) => {
    if (!ready || e.button !== 0) return;
    e.stopPropagation();
    select(i);
    const l = ready.layout[i];
    const k = project.voice.speed;
    setHeldSpan(span);
    startDrag(e, { kind, syl: i, x0: local(e).x, onset0: l.onsetMs * k, dur0: l.durMs * k, gap0: l.gapMs * k });
  };

  const removePoint = (i: number, index: number) => {
    const pts = curveOf(i);
    if (index <= 0 || index >= pts.length - 1) return;
    endGesture();
    writeCurve(i, pts.filter((_, k) => k !== index), '');
    setActivePoint(null);
    previewEdit();
  };

  const onPointKey = (e: KeyboardEvent, i: number, index: number) => {
    const pts = curveOf(i).map((p) => ({ ...p }));
    const p = pts[index];
    const dv = lens === 'pitch' ? (e.shiftKey ? 0.5 : 0.1) : e.shiftKey ? 3 : 1;
    if (e.key === 'ArrowUp') p.v = clamp(p.v + dv, ...bounds);
    else if (e.key === 'ArrowDown') p.v = clamp(p.v - dv, ...bounds);
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && index > 0 && index < pts.length - 1)
      p.t = clamp(p.t + (e.key === 'ArrowLeft' ? -0.03 : 0.03), pts[index - 1].t + 0.03, pts[index + 1].t - 0.03);
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      removePoint(i, index);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    writeCurve(i, pts, 'ptkey');
    previewEdit();
  };

  const energy = useMemo(() => (ready ? envelope(ready) : null), [ready]);
  const marked = practice && ready && practice.target === ready ? practice : null;

  return (
    <div className="sheet" ref={ref}>
      <Characters spoken={spoken} layout={ready?.layout ?? null} X={X} selected={selected} width={width} />
      <svg
        ref={svg} className={`canvas tool-${tool} ${dragging ? `drag-${dragging}` : ''}`} width={Math.max(0, width)} height={HEIGHT + STRIP}
        onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        role="group" aria-label={lens === 'pitch' ? 'Pitch editor' : 'Loudness editor'}
      >
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="hatch" />
          </pattern>
        </defs>
        <Grid lens={lens} width={width} Y={Y} />
        {ready?.layout.map((l, i) => (
          <g key={spoken[i].src.id} className={i === selected ? 'col on' : 'col'}>
            <rect className="colbg" x={X(l.start)} width={Math.max(0, X(l.end) - X(l.start))} y={0} height={HEIGHT} />
            {l.onsetEnd > l.start && lens === 'pitch' && (
              <rect fill="url(#hatch)" x={X(l.start)} width={X(l.onsetEnd) - X(l.start)} y={0} height={HEIGHT} />
            )}
            <line className="edge" x1={X(l.end)} x2={X(l.end)} y1={0} y2={HEIGHT} />
          </g>
        ))}
        <rect className="hit" x={0} y={0} width={Math.max(0, width)} height={HEIGHT} onPointerDown={onCanvasDown}
          onDoubleClick={(e) => {
            const i = sylAt(local(e).x);
            if (i >= 0 && tool === 'points') playSyllable(i);
          }}
        />
        {ready && lens === 'pitch' && energy && ready.layout.map((l, i) => <Ink key={spoken[i].src.id} l={l} X={X} Y={Y} energy={energy} on={i === selected} />)}
        {marked?.attempt.results.map((r, i) => {
          const l = ready!.layout[i];
          if (lens !== 'pitch' || r.curve.length < 2) return null;
          const d = r.curve.map((p, k) => `${k ? 'L' : 'M'}${X(l.onsetEnd + p.t * (l.end - l.onsetEnd)).toFixed(1)} ${Y(clamp(p.v, 0.7, 5.35)).toFixed(1)}`).join('');
          return <path key={i} className="redpen" d={d} />;
        })}
        {ready?.layout.map((l, i) => {
          const [a, b] = spanOf(l);
          const pts = curveOf(i);
          const edited = lens === 'pitch' ? project.syllables[i]?.contour : project.syllables[i]?.loudness;
          if (i !== selected && lens === 'pitch') return null;
          return (
            <g key={spoken[i].src.id} className={i === selected ? 'guide on' : 'guide'}>
              <path className={edited ? 'target edited' : 'target'} d={curvePath(pts, (t) => X(a + t * (b - a)), Y)} />
              {i === selected && tool === 'points' && pts.map((p, k) => (
                <g key={k} className={k === activePoint ? 'pt active' : 'pt'}
                  transform={`translate(${X(a + p.t * (b - a))} ${Y(clamp(p.v, lo, hi))})`}
                  tabIndex={0} role="slider" aria-label={`${lens === 'pitch' ? 'Pitch' : 'Loudness'} point ${k + 1} of ${pts.length}`}
                  aria-valuemin={bounds[0]} aria-valuemax={bounds[1]} aria-valuenow={Math.round(p.v * 10) / 10}
                  aria-valuetext={lens === 'pitch' ? `level ${p.v.toFixed(1)}, ${Math.round(levelToHz(p.v, project.voice))} hertz` : `${p.v.toFixed(0)} decibels`}
                  onKeyDown={(e) => onPointKey(e, i, k)} onFocus={() => setActivePoint(k)}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    // Capturing the pointer swallows native double-clicks, so spot them here. This also covers touch.
                    const tap = lastTap.current;
                    lastTap.current = { at: e.timeStamp, index: k, syl: i };
                    if (tap && tap.index === k && tap.syl === i && e.timeStamp - tap.at < 380) {
                      lastTap.current = null;
                      removePoint(i, k);
                      return;
                    }
                    setActivePoint(k);
                    (e.currentTarget as SVGGElement).focus({ preventScroll: true });
                    startDrag(e, { kind: 'point', syl: i, index: k });
                  }}
                >
                  <circle className="grab" r={15} />
                  <circle className="dot" r={5} />
                </g>
              ))}
            </g>
          );
        })}
        {trail && ready && (
          <path className="trail" d={trail.path.map((p, k) => {
            const [a, b] = spanOf(ready.layout[trail.syl]);
            return `${k ? 'L' : 'M'}${X(a + p.t * (b - a)).toFixed(1)} ${Y(p.v).toFixed(1)}`;
          }).join('')} />
        )}
        {ready && energy && (
          <g transform={`translate(0 ${HEIGHT})`}>
            <Strip rendered={ready} spoken={spoken} X={X} selected={selected} width={width} onGrab={timing} />
          </g>
        )}
        {ready && <Playhead rendered={ready} X={X} />}
        {dragging === 'point' && activePoint !== null && ready && lens === 'pitch' && (
          <Readout pt={curveOf(selected)[activePoint]} l={ready.layout[selected]} X={X} Y={Y} voice={project.voice} />
        )}
      </svg>
      {!ready && (
        <div className="stage-note" role="status">
          {loadError ? (
            <>
              <p>{loadError}</p>
              <button className="btn" onClick={refresh}>Try again</button>
            </>
          ) : (
            <p>Loading the recordings…</p>
          )}
        </div>
      )}
    </div>
  );
}

function Characters({ spoken, layout, X, selected, width }: { spoken: Spoken[]; layout: SyllableLayout[] | null; X: (s: number) => number; selected: number; width: number }) {
  const project = useStore((s) => s.project);
  const select = useStore((s) => s.select);
  const n = spoken.length;
  const centres = spoken.map((_, i) => (layout ? (X(layout[i].start) + X(layout[i].end)) / 2 : ((i + 0.5) / n) * width));
  // Keep neighbours from overlapping when syllables are short.
  const gap = Math.min(94, (width - 8) / n);
  const box = Math.min(76, gap - 8);
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < n; i++) centres[i] = clamp(centres[i], box / 2 + 4, width - box / 2 - 4);
    for (let i = 1; i < n; i++) {
      const short = gap - (centres[i] - centres[i - 1]);
      if (short > 0) {
        centres[i - 1] -= short / 2;
        centres[i] += short / 2;
      }
    }
  }
  return (
    <div className="chars" role="tablist" aria-label="Syllables">
      {spoken.map((s, i) => {
        const dict = pinyinOf(s.src, s.src.tone);
        const said = pinyinOf(s.phones, s.tone) + (s.src.erhua ? 'r' : '');
        return (
          <button key={s.src.id} role="tab" aria-selected={i === selected} className="char" style={{ left: centres[i], width: box }}
            onClick={() => {
              select(i);
              playSyllable(i);
            }}
            aria-label={`${s.src.hanzi || ''} ${said}. Select and play.`}
          >
            <span className="cell" style={{ height: box, fontSize: box * 0.78 }}>
              {s.src.hanzi ? <span lang="zh">{s.src.hanzi}</span> : <span className="cell-pinyin">{said}</span>}
              {i === project.surnameLen - 1 && project.surnameLen < n && <i className="surname-end" title="End of the surname" />}
            </span>
            <span className="said">{said}</span>
            {said !== dict && <span className="dict">written {dict}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Grid({ lens, width, Y }: { lens: 'pitch' | 'loudness'; width: number; Y: (v: number) => number }) {
  const rows = lens === 'pitch' ? [5, 4, 3, 2, 1] : [6, 0, -6, -12, -18, -24];
  const names: Record<number, string> = lens === 'pitch' ? { 5: 'high', 1: 'low' } : {};
  return (
    <g className="grid">
      {rows.map((v) => (
        <g key={v}>
          <line x1={LEFT - 6} x2={Math.max(LEFT, width - 6)} y1={Y(v)} y2={Y(v)} className={v === 3 && lens === 'pitch' ? 'mid' : v === 0 && lens === 'loudness' ? 'mid' : ''} />
          <text x={LEFT - 12} y={Y(v) + 4} textAnchor="end">{lens === 'pitch' ? v : v > 0 ? `+${v}` : v}</text>
          {names[v] && <text x={LEFT - 12} y={Y(v) + (v === 5 ? -13 : 21)} textAnchor="end" className="small">{names[v]}</text>}
        </g>
      ))}
    </g>
  );
}

function curvePath(pts: Pt[], x: (t: number) => number, y: (v: number) => number): string {
  let d = '';
  for (let k = 0; k <= 40; k++) d += `${k ? 'L' : 'M'}${x(k / 40).toFixed(1)} ${y(curveAt(pts, k / 40)).toFixed(1)}`;
  return d;
}

/** RMS every 5 ms, scaled 0–1. */
function envelope(r: Rendered): Float32Array {
  const hop = r.sampleRate / 200;
  const e = new Float32Array(Math.ceil(r.audio.length / hop));
  for (let f = 0; f < e.length; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop && i < r.audio.length; i++) s += r.audio[i] ** 2;
    e[f] = Math.min(1.15, Math.sqrt(s / hop) / 0.15);
  }
  return e;
}

/** The heard pitch, drawn as a pen stroke that swells with loudness. */
function Ink({ l, X, Y, energy, on }: { l: SyllableLayout; X: (s: number) => number; Y: (v: number) => number; energy: Float32Array; on: boolean }) {
  const top: string[] = [];
  const bottom: string[] = [];
  const N = 36;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const sec = l.onsetEnd + t * (l.end - l.onsetEnd);
    const f = sec * 200;
    let e = 0;
    for (let d = -2; d <= 2; d++) e += energy[clamp(Math.round(f + d), 0, energy.length - 1)];
    const w = 1.1 + 5.2 * (e / 5);
    const x = X(sec);
    const y = Y(clamp(curveAt(l.heard, t), 0.65, 5.35));
    top.push(`${x.toFixed(1)} ${(y - w).toFixed(1)}`);
    bottom.push(`${x.toFixed(1)} ${(y + w).toFixed(1)}`);
  }
  return <path className={on ? 'ink on' : 'ink'} d={`M${top.join('L')}L${bottom.reverse().join('L')}Z`} />;
}

function Strip({ rendered, spoken, X, selected, width, onGrab }: {
  rendered: Rendered; spoken: Spoken[]; X: (s: number) => number; selected: number; width: number;
  onGrab: (e: RPointer, kind: 'boundary' | 'end' | 'gap', i: number) => void;
}) {
  const wave = useMemo(() => {
    const px = Math.max(1, Math.floor(X(rendered.duration) - X(0)));
    const per = rendered.audio.length / px;
    const peak = rendered.audio.reduce((a, v) => Math.max(a, Math.abs(v)), 0.05);
    let d = '';
    for (let i = 0; i < px; i += 2) {
      let m = 0;
      for (let k = Math.floor(i * per); k < (i + 2) * per && k < rendered.audio.length; k++) m = Math.max(m, Math.abs(rendered.audio[k]));
      const h = Math.max(0.6, (m / peak) * 20);
      d += `M${X(0) + i} ${27 - h}V${27 + h}`;
    }
    return d;
  }, [rendered, X]);
  const { editSyllable, select } = useStore.getState();
  const nudge = (e: KeyboardEvent, i: number, kind: 'boundary' | 'end' | 'gap') => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 50 : 10);
    const l = rendered.layout[i];
    const k = useStore.getState().project.voice.speed;
    const change = (s: Syllable): Syllable => {
      if (kind === 'end') return { ...s, dur: Math.round(clamp(l.durMs * k + d, l.onsetMs * k + 60, 1500)) };
      if (kind === 'gap') return { ...s, gap: Math.round(clamp(l.gapMs * k + d, -120, 800)) };
      const onset = Math.round(clamp(l.onsetMs * k + d, 0, 600));
      return { ...s, onset, dur: Math.round(l.durMs * k - l.onsetMs * k + onset) };
    };
    editSyllable(i, change, 'timekey');
    previewEdit(kind === 'gap');
  };
  return (
    <g className="strip">
      <rect className="stripbg" x={0} y={0} width={Math.max(0, width)} height={STRIP} />
      <path className="wave" d={wave} />
      {rendered.layout.map((l, i) => {
        const x0 = X(l.start);
        const xb = X(l.onsetEnd);
        const x1 = X(l.end);
        return (
          <g key={spoken[i].src.id} className={i === selected ? 'block on' : 'block'}>
            <rect className="body" x={x0 + 1} y={5} width={Math.max(1, x1 - x0 - 2)} height={STRIP - 10} rx={3}
              onPointerDown={(e) => (i === 0 ? select(0) : onGrab(e, 'gap', i))} />
            {i > 0 && <title>Drag to change the pause before this syllable</title>}
            {l.onsetEnd > l.start + 0.004 && (
              <Grip x={xb} label={`Consonant length of syllable ${i + 1}`} value={l.onsetMs} onDown={(e) => onGrab(e, 'boundary', i)} onKey={(e) => nudge(e, i, 'boundary')} thin />
            )}
            <Grip x={x1 - 2} label={`Length of syllable ${i + 1}`} value={l.durMs} onDown={(e) => onGrab(e, 'end', i)} onKey={(e) => nudge(e, i, 'end')} />
          </g>
        );
      })}
    </g>
  );
}

function Grip({ x, label, value, onDown, onKey, thin }: { x: number; label: string; value: number; onDown: (e: RPointer) => void; onKey: (e: KeyboardEvent) => void; thin?: boolean }) {
  return (
    <g className={thin ? 'grip thin' : 'grip'} transform={`translate(${x} 0)`} tabIndex={0} role="slider" aria-label={label}
      aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={1500} aria-valuetext={`${Math.round(value)} milliseconds`}
      onPointerDown={onDown} onKeyDown={onKey}>
      <title>{`${label}: ${Math.round(value)} ms. Drag to change.`}</title>
      <rect className="gripzone" x={-8} y={0} width={16} height={STRIP} />
      <line y1={thin ? 12 : 8} y2={STRIP - (thin ? 12 : 8)} />
    </g>
  );
}

function Readout({ pt, l, X, Y, voice }: { pt: Pt | undefined; l: SyllableLayout; X: (s: number) => number; Y: (v: number) => number; voice: { register: number; range: number } }) {
  if (!pt) return null;
  const x = X(l.onsetEnd + pt.t * (l.end - l.onsetEnd));
  const y = Y(pt.v);
  return (
    <g className="readout" transform={`translate(${x} ${y > 50 ? y - 34 : y + 18})`}>
      <rect x={-46} y={0} width={92} height={22} rx={3} />
      <text x={0} y={15} textAnchor="middle">{`${pt.v.toFixed(1)}, ${Math.round(levelToHz(pt.v, voice))} Hz`}</text>
    </g>
  );
}

function Playhead({ rendered, X }: { rendered: Rendered; X: (s: number) => number }) {
  const source = useSyncExternalStore(player.subscribe, player.getSource);
  const pace = useStore((s) => s.pace);
  const line = useRef<SVGLineElement>(null);
  const live = source === 'name' || source === 'syllable';
  useEffect(() => {
    if (!live) return;
    let id = 0;
    const tick = () => {
      const p = player.position();
      const el = line.current;
      if (el) {
        el.style.display = p === null ? 'none' : '';
        if (p !== null) {
          const x = X(Math.min(p * pace, rendered.duration));
          el.setAttribute('x1', String(x));
          el.setAttribute('x2', String(x));
        }
      }
      id = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(id);
  }, [live, X, rendered, pace]);
  return live ? <line ref={line} className="playhead" y1={0} y2={HEIGHT + STRIP} style={{ display: 'none' }} /> : null;
}
