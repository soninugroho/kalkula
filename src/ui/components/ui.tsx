import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { masteryLevel } from '../../engine/masteryEngine';

export const CHILD_COLORS = ['#4f46e5', '#0d9488', '#e11d48', '#7c3aed', '#d97706', '#0284c7'];

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ variant = 'primary', className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-brand text-white shadow-[0_6px_0_0_var(--color-brand-deep)] hover:brightness-110 active:translate-y-[3px] active:shadow-[0_3px_0_0_var(--color-brand-deep)]',
    secondary: 'bg-white text-ink border border-line shadow-[0_4px_0_0_var(--color-line)] hover:bg-slate-50 active:translate-y-[2px] active:shadow-[0_2px_0_0_var(--color-line)]',
    ghost: 'text-ink-soft hover:bg-white/70',
    danger: 'bg-white text-bad border border-rose-200 hover:bg-rose-50',
  };
  return (
    <button className={`rounded-2xl px-5 py-3 font-semibold transition-all disabled:opacity-50 ${styles[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-3xl border border-white/80 bg-white/85 p-5 shadow-[0_1px_2px_rgb(27_31_59/0.04),0_8px_24px_-12px_rgb(27_31_59/0.15)] backdrop-blur ${className}`}>{children}</div>;
}

export function Avatar({ name, color, size = 48 }: { name: string; color: string; size?: number }) {
  return (
    <div
      className="grid shrink-0 place-items-center rounded-2xl font-bold text-white"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 60%, black))`, fontSize: size * 0.42 }}
      aria-hidden
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

const LEVEL_COLORS: Record<string, string> = {
  not_learned: '#cbd5e1',
  developing: '#fda4af',
  practicing: '#fcd34d',
  strong: '#5eead4',
  mastered: '#34d399',
};

export function MasteryBar({ value, baseline, showLabel = true, thin = false }: { value: number; baseline?: number | null; showLabel?: boolean; thin?: boolean }) {
  const lvl = masteryLevel(value);
  return (
    <div className="flex items-center gap-3">
      <div className={`relative flex-1 overflow-hidden rounded-full bg-slate-100 ${thin ? 'h-2' : 'h-3'}`}>
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.round(value * 100)}%`, background: LEVEL_COLORS[lvl.id] }} />
        {baseline != null && <div className="absolute top-0 h-full w-0.5 bg-ink/40" style={{ left: `${Math.round(baseline * 100)}%` }} title="Starting point" />}
      </div>
      {showLabel && <span className="w-24 text-right text-xs font-medium text-ink-soft">{lvl.label}</span>}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-paper/80 px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">{label}</div>
      <div className="tabular mt-0.5 text-xl font-bold">{value}</div>
      {sub && <div className="text-xs text-ink-soft">{sub}</div>}
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span>{label}</span>
      <button
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 rounded-full transition-colors ${checked ? 'bg-brand' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-6' : 'left-1'}`} />
      </button>
    </div>
  );
}

export function TopBar({ onBack, title, right }: { onBack?: () => void; title?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      {onBack && (
        <button onClick={onBack} className="grid h-10 w-10 place-items-center rounded-xl bg-white/80 text-lg text-ink-soft shadow-sm hover:bg-white" aria-label="Back">
          ←
        </button>
      )}
      <div className="min-w-0 flex-1 truncate text-lg font-bold">{title}</div>
      {right}
    </div>
  );
}

export const fmtPct = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x * 100)}%`);
export const fmtSec = (ms: number | null | undefined) => (ms == null || !ms ? '—' : `${(ms / 1000).toFixed(1)}s`);
export const fmtMinutes = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
