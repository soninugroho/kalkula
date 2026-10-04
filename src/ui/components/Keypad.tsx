import type { AnswerFormat } from '../../domain/types';

interface Props {
  format: AnswerFormat;
  disabled?: boolean;
  onKey: (k: string) => void;
  onBackspace: () => void;
  onEnter: () => void;
  enterLabel?: string;
}

const EXTRA: Record<AnswerFormat, { key: string; label: string } | null> = {
  integer: null,
  signed: { key: '-', label: '−' },
  decimal: { key: '.', label: '.' },
  fraction: { key: '/', label: '/' },
};

export function Keypad({ format, disabled, onKey, onBackspace, onEnter, enterLabel = 'Enter' }: Props) {
  const extra = EXTRA[format];
  const btn =
    'h-14 sm:h-16 [@media(max-height:760px)]:h-11 rounded-2xl bg-white text-2xl font-semibold text-ink shadow-[0_4px_0_0_var(--color-line)] border border-line active:translate-y-[3px] active:shadow-[0_1px_0_0_var(--color-line)] transition-all disabled:opacity-40 tabular';
  return (
    <div className="mx-auto grid w-full max-w-sm grid-cols-3 gap-2.5 sm:gap-3" aria-label="Number keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
        <button key={d} className={btn} disabled={disabled} onClick={() => onKey(d)}>{d}</button>
      ))}
      {extra ? (
        <button className={btn} disabled={disabled} onClick={() => onKey(extra.key)} aria-label={extra.key === '-' ? 'minus' : extra.label}>{extra.label}</button>
      ) : (
        <span />
      )}
      <button className={btn} disabled={disabled} onClick={() => onKey('0')}>0</button>
      <button className={`${btn} text-xl`} disabled={disabled} onClick={onBackspace} aria-label="Delete">⌫</button>
      <button
        className="col-span-3 h-14 [@media(max-height:760px)]:h-12 rounded-2xl bg-brand text-lg font-bold text-white shadow-[0_5px_0_0_var(--color-brand-deep)] transition-all active:translate-y-[3px] active:shadow-[0_2px_0_0_var(--color-brand-deep)] disabled:opacity-40 sm:h-16 [@media(max-height:760px)]:sm:h-12"
        onClick={onEnter}
      >
        {enterLabel}
      </button>
    </div>
  );
}
