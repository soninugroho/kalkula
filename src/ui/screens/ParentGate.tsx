import { useCallback, useEffect, useRef, useState } from 'react';
import { isValidPin, lockRemainingMs } from '../../persistence/parentPin';
import { useAppStore } from '../../store/useAppStore';
import { Keypad } from '../components/Keypad';
import { Card, TopBar } from '../components/ui';

type Mode = 'create' | 'unlock' | 'change';

/**
 * PIN entry for the parent area. `create` and `change` ask twice (enter +
 * confirm); `unlock` checks against the stored hash.
 */
export function ParentGate({ mode, onCancel, onDone }: { mode: Mode; onCancel: () => void; onDone?: () => void }) {
  const { createParentPin, unlockParent, pinLockout } = useAppStore();
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const pinRef = useRef(pin);
  pinRef.current = pin;

  const lockMs = lockRemainingMs(pinLockout, Date.now());
  useEffect(() => {
    if (lockMs <= 0) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(id);
  }, [lockMs]);

  const fail = (msg: string) => {
    setError(msg);
    setPin('');
    setShake((n) => n + 1);
  };

  const submit = useCallback(async () => {
    const value = pinRef.current;
    if (busy) return;
    if (!isValidPin(value)) return fail('Use 4 to 6 digits.');
    if (mode === 'unlock') {
      setBusy(true);
      const r = await unlockParent(value);
      setBusy(false);
      if (r === 'wrong') fail('Wrong PIN — try again.');
      else if (r === 'locked') fail('Too many tries. Please wait a moment.');
      else onDone?.();
      return;
    }
    if (first === null) {
      setFirst(value);
      setPin('');
      setError(null);
      return;
    }
    if (value !== first) {
      setFirst(null);
      return fail('Those didn’t match — start again.');
    }
    setBusy(true);
    await createParentPin(value);
    setBusy(false);
    onDone?.();
  }, [busy, mode, first, unlockParent, createParentPin, onDone]);

  const press = useCallback((k: string) => {
    setError(null);
    setPin((p) => (p.length < 6 && /\d/.test(k) ? p + k : p));
  }, []);
  const backspace = useCallback(() => setPin((p) => p.slice(0, -1)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') backspace();
      else if (e.key === 'Enter') void submit();
      else if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, backspace, submit, onCancel]);

  const title =
    mode === 'unlock' ? 'Parent area' : first === null ? (mode === 'change' ? 'Choose a new PIN' : 'Create a parent PIN') : 'Type it again to confirm';
  const subtitle =
    mode === 'unlock'
      ? 'Enter your parent PIN.'
      : first === null
        ? '4–6 digits. This keeps the dashboard and player settings for grown-ups only.'
        : 'Just to be sure.';

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col px-4 py-6">
      <TopBar onBack={onCancel} />
      <Card className="anim-pop text-center">
        <div className="text-3xl">🔒</div>
        <h1 className="mt-2 text-2xl font-extrabold">{title}</h1>
        <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>
        <div key={shake} className={`mt-5 flex h-8 justify-center gap-3 ${shake ? 'anim-shake' : ''}`} aria-label={`${pin.length} digits entered`}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <span key={i} className={`h-4 w-4 self-center rounded-full transition-colors ${i < pin.length ? 'bg-brand' : 'bg-slate-200'}`} />
          ))}
        </div>
        <div className="mt-2 h-5 text-sm font-medium text-bad" role="alert">
          {lockMs > 0 ? `Locked — try again in ${Math.ceil(lockMs / 1000)}s` : error}
        </div>
      </Card>
      <div className="mt-5">
        <Keypad
          format="integer"
          disabled={busy || lockMs > 0}
          onKey={press}
          onBackspace={backspace}
          onEnter={() => void submit()}
          enterLabel={mode === 'unlock' ? 'Unlock' : first === null ? 'Next' : 'Save PIN'}
        />
      </div>
      {mode === 'unlock' && (
        <p className="mt-5 text-center text-xs text-ink-soft">
          Forgot it? In this browser’s developer tools, delete the <code>kalkula:v1:parentPin</code> item from Local Storage and reload the page, then set a new PIN. Children’s progress is not affected.
        </p>
      )}
    </div>
  );
}
