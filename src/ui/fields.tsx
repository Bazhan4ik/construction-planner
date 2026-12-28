import { type ReactNode, useId, useRef, useState } from 'react';
import type { Units } from '../model/types.ts';
import { FT, formatLength, parseLength } from '../model/units.ts';
import { toast, useStore } from '../store.ts';

export const useUnits = (): Units => useStore((s) => s.plan.units);
/** Shows a length the way the user measures. */
export const useLength = () => {
  const units = useUnits();
  return (m: number) => formatLength(m, units);
};

/** Ties form fields to the keys of an object: `{...f('width')}` gives a field its value and its onChange. */
export function bind<T extends object>(from: T, write: (change: (o: T) => void, key: string) => void) {
  return <K extends keyof T>(key: K) => ({
    value: from[key],
    onChange: (v: T[K]) =>
      write((o) => {
        o[key] = v;
      }, String(key)),
  });
}

interface Field<T> {
  label: string;
  value: T;
  onChange: (v: T) => void;
  wide?: boolean;
}

/**
 * A box to type in. What's typed only counts on Enter or when leaving the box, so a half-typed number never reaches the house.
 * `read` returns the value, or a message saying what's wrong.
 */
export function Typed<T>({
  shown,
  read,
  onChange,
  ...rest
}: {
  shown: string;
  read: (text: string) => T | { error: string };
  onChange: (v: T) => void;
  className?: string;
  placeholder?: string;
  inputMode?: 'text' | 'decimal';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  maxLength?: number;
  selectAll?: boolean;
}) {
  const { selectAll = true, ...props } = rest,
    [text, setText] = useState<string | null>(null),
    [bad, setBad] = useState(false),
    byMouse = useRef(false);
  const commit = () => {
    if (text === null) return true;
    if (text === shown) {
      setText(null);
      setBad(false);
      return true;
    }
    const got = read(text);
    if (got && typeof got === 'object' && 'error' in got) {
      setBad(true);
      toast(got.error);
      return false;
    }
    setText(null);
    setBad(false);
    onChange(got as T);
    return true;
  };
  return (
    <input
      {...props}
      value={text ?? shown}
      aria-invalid={bad || undefined}
      autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onPointerDown={() => {
        byMouse.current = true;
      }}
      // Clicking a filled-in number selects it, so typing replaces it instead of adding digits.
      onFocus={(e) => {
        if (!selectAll) return;
        const el = e.currentTarget,
          wait = byMouse.current ? 120 : 0;
        byMouse.current = false;
        setTimeout(() => {
          if (document.activeElement === el) el.select();
        }, wait);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && commit()) {
          const el = e.currentTarget;
          if (selectAll) setTimeout(() => el.select(), 0);
        }
        if (e.key === 'Escape' && text !== null) {
          e.stopPropagation();
          setText(null);
          setBad(false);
        }
      }}
    />
  );
}

export const readLength =
  (units: Units, min = 0, max = 1e6) =>
  (text: string): number | { error: string } => {
    const v = parseLength(text, units),
      L = (m: number) => formatLength(m, units);
    if (v === null)
      return { error: `I couldn’t read “${text}”. Try ${units === 'metric' ? '365 cm or 3.65 m' : '12\' 6"'}.` };
    if (v < min - 1e-6) return { error: `This has to be at least ${L(min)}.` };
    return v > max + 1e-6 ? { error: `The most this can be is ${L(max)}.` } : v;
  };
export const readNumber =
  (min = 0, max = 1e9) =>
  (text: string): number | { error: string } => {
    const s = text.replace(/[$,\s]/g, ''),
      v = Number(s);
    if (s === '' || !Number.isFinite(v)) return { error: 'Enter a number.' };
    return v < min
      ? { error: `This has to be at least ${min}.` }
      : v > max
        ? { error: `The most this can be is ${max}.` }
        : v;
  };

export function Length({ label, value, onChange, min = 0, max, wide }: Field<number> & { min?: number; max?: number }) {
  const units = useUnits();
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      <Typed
        shown={formatLength(value, units)}
        read={readLength(units, min, max)}
        onChange={onChange}
        inputMode="text"
      />
    </label>
  );
}
export function Num({ label, value, onChange, min = 0, max = 1e6 }: Field<number> & { min?: number; max?: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <Typed shown={String(value)} read={readNumber(min, max)} onChange={onChange} inputMode="decimal" />
    </label>
  );
}
export function Text({ label, value, onChange, maxLength }: Field<string> & { maxLength?: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <Typed shown={value} read={(t) => t} onChange={onChange} selectAll={false} maxLength={maxLength} />
    </label>
  );
}
/** A slider for trying sizes out, with a box beside it for exact ones. */
export function Slide({ label, value, onChange, min, max }: Field<number> & { min: number; max: number }) {
  const units = useUnits(),
    id = useId(),
    metric = units === 'metric',
    low = metric ? Math.round(min * 20) / 20 : min;
  return (
    <div className="field slide wide">
      <span id={id}>{label}</span>
      <input
        type="range"
        aria-labelledby={id}
        aria-valuetext={formatLength(value, units)}
        min={low}
        max={Math.max(low, max)}
        step={metric ? 0.01 : FT / 24}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <Typed
        aria-labelledby={id}
        shown={formatLength(value, units)}
        read={readLength(units, low)}
        onChange={onChange}
      />
    </div>
  );
}
export function Pick<T extends string | number>({
  label,
  value,
  onChange,
  options,
  wide,
}: Field<T> & { options: Record<string, string> | [T, string][] }) {
  const list = (Array.isArray(options) ? options : Object.entries(options)) as [T, string][],
    number = typeof value === 'number';
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange((number ? Number(e.target.value) : e.target.value) as T)}>
        {list.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Check({ label, value, onChange, wide = true }: Field<boolean>) {
  return (
    <label className={`check ${wide ? 'wide' : ''}`}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
export function Color({ label, value, onChange }: Field<string>) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
export const Grid = ({ children }: { children: ReactNode }) => <div className="grid">{children}</div>;
export const numbers = (...n: number[]): [number, string][] => n.map((v) => [v, String(v)]);
