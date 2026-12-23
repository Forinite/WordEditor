import { useId, type ReactNode } from 'react';
import { useStore } from '../state/store.ts';

export function Slider({ label, value, min, max, step, format, onChange, onDone, low, high, defaultValue }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string;
  onChange: (v: number) => void; onDone?: () => void; low?: string; high?: string; defaultValue?: number;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  const changed = defaultValue !== undefined && Math.abs(value - defaultValue) > step / 2;
  return (
    <div className="slider">
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        {changed && (
          <button className="link" onClick={() => {
            useStore.getState().endGesture();
            onChange(defaultValue);
            onDone?.();
          }}>Reset</button>
        )}
        <output htmlFor={id}>{format(value)}</output>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => useStore.getState().endGesture()}
        onPointerUp={() => {
          useStore.getState().endGesture();
          onDone?.();
        }}
        onKeyUp={() => onDone?.()} />
      {(low || high) && <div className="ends"><span>{low}</span><span>{high}</span></div>}
    </div>
  );
}

export function Toggle({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-text">
        {label}
        {detail && <small>{detail}</small>}
      </span>
    </label>
  );
}

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
