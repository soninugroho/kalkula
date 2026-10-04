import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { allowedChars } from '../../engine/answerValidation';
import { questionTimeoutMs, type Feedback } from '../../engine/gameSession';
import { defaultClock, elapsed, formatClock, remaining } from '../../engine/timer';
import { sessionExpired, useActiveProfile, useAppStore } from '../../store/useAppStore';
import { Keypad } from '../components/Keypad';
import { playCue } from '../sound';

const MAX_INPUT = 10;
const FEEDBACK_CORRECT_MS = 450;
const FEEDBACK_WRONG_MS = 1900;

const ENCOURAGE = ['Nice!', 'Yes!', 'Great!', 'Sharp!', 'Spot on!'];

export function PlayScreen() {
  const profile = useActiveProfile()!;
  const session = useAppStore((s) => s.session);
  const { submit, next, endSession } = useAppStore();
  const [input, setInput] = useState('');
  const [shake, setShake] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [, setTick] = useState(0);
  const nextTimer = useRef<number | null>(null);

  const q = session?.current ?? null;
  const isDiag = session?.config.mode === 'diagnostic';
  const sound = profile.settings.sound;

  // Refs so the global key handler always sees fresh values.
  const inputRef = useRef(input);
  inputRef.current = input;
  const feedbackRef = useRef(feedback);
  feedbackRef.current = feedback;

  const goNext = useCallback(() => {
    if (nextTimer.current) window.clearTimeout(nextTimer.current);
    nextTimer.current = null;
    setFeedback(null);
    setInput('');
    next();
  }, [next]);

  const doSubmit = useCallback(
    (timedOut = false) => {
      if (feedbackRef.current) return;
      const fb = submit(inputRef.current, timedOut);
      if (!fb) {
        setShake((n) => n + 1);
        return;
      }
      setFeedback(fb);
      const combo = useAppStore.getState().session?.combo ?? 0;
      if (sound) playCue(fb.correct ? (combo > 0 && combo % 10 === 0 ? 'combo' : 'correct') : 'wrong');
      nextTimer.current = window.setTimeout(goNext, fb.correct ? FEEDBACK_CORRECT_MS : FEEDBACK_WRONG_MS);
    },
    [submit, goNext, sound],
  );

  const press = useCallback(
    (k: string) => {
      if (feedbackRef.current || !q) return;
      if (!allowedChars(q).includes(k)) return;
      setInput((s) => {
        if (s.length >= MAX_INPUT) return s;
        if (k === '-') return s.startsWith('-') ? s.slice(1) : `-${s}`; // toggle sign
        if ((k === '.' || k === '/') && (s.includes('.') || s.includes('/'))) return s;
        return s + k;
      });
    },
    [q],
  );

  const backspace = useCallback(() => {
    if (!feedbackRef.current) setInput((s) => s.slice(0, -1));
  }, []);

  // Keyboard support.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (feedbackRef.current) goNext();
        else doSubmit();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (/^[0-9./-]$/.test(e.key)) {
        press(e.key);
      } else if (e.key === 'Escape') {
        endSession();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doSubmit, goNext, press, backspace, endSession]);

  // Clock: session expiry + per-question timeout.
  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
      const s = useAppStore.getState().session;
      if (!s || s.phase !== 'question' || feedbackRef.current) return;
      if (sessionExpired(s)) {
        if (sound) playCue('finish');
        endSession();
        return;
      }
      if (s.current && defaultClock() - s.shownAt > questionTimeoutMs(s.current, profile.age)) doSubmit(true);
    }, 100);
    return () => window.clearInterval(id);
  }, [doSubmit, endSession, profile.age, sound]);

  useEffect(() => () => {
    if (nextTimer.current) window.clearTimeout(nextTimer.current);
  }, []);

  if (!session) return null;

  const now = defaultClock();
  const rem = remaining(session.timer, now);
  const clock = rem !== null ? formatClock(rem) : formatClock(elapsed(session.timer, now));
  const lowTime = rem !== null && rem < 10_000;
  const qTimeout = q ? questionTimeoutMs(q, profile.age) : 1;
  const qElapsed = q && !feedback ? now - session.shownAt : 0;
  const qFrac = Math.min(1, qElapsed / qTimeout);

  const displayInput = input.replace('-', '−');
  const promptSize = !q ? '' : q.prompt.length <= 8 ? 'text-7xl sm:text-8xl [@media(max-height:760px)]:text-6xl' : q.prompt.length <= 13 ? 'text-6xl sm:text-7xl' : 'text-4xl sm:text-6xl';

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col px-4 pb-6 pt-4">
      {/* HUD */}
      <div className="flex items-center gap-2 sm:gap-3">
        <button onClick={endSession} className="grid h-11 w-11 place-items-center rounded-xl bg-white/80 text-xl text-ink-soft shadow-sm hover:bg-white" aria-label="End session">×</button>
        {isDiag ? (
          <div className="flex-1 rounded-2xl bg-white/80 px-4 py-2 text-center text-sm font-semibold text-ink-soft shadow-sm">
            Warm-up quest · question {session.attempts.length + (feedback ? 0 : 1)}
          </div>
        ) : (
          <div className="grid flex-1 grid-cols-3 gap-2 sm:gap-3">
            <Hud label="Time" value={clock} warn={lowTime} />
            <Hud label="Combo" value={<>{session.combo >= 3 && <span className="mr-1">🔥</span>}{session.combo}</>} accent={session.combo >= 3} />
            <Hud label="Score" value={session.score} />
          </div>
        )}
      </div>

      {/* Question */}
      <div className="flex flex-1 flex-col items-center justify-center py-6 sm:py-10 [@media(max-height:760px)]:py-2">
        {q && (
          <div key={q.id} className="anim-pop text-center">
            <div className={`tabular font-extrabold tracking-tight ${promptSize}`} aria-live="polite">{q.prompt}</div>
            {q.subPrompt && <div className="mt-2 text-lg font-medium text-ink-soft">{q.subPrompt}</div>}
          </div>
        )}

        <div className="relative mt-6 w-full max-w-xs sm:mt-8">
          <div
            key={`${shake}-${feedback ? 'fb' : 'in'}`}
            className={[
              'tabular flex h-20 items-center justify-center rounded-3xl border-[3px] bg-white text-5xl font-bold transition-colors sm:h-24 sm:text-6xl',
              feedback ? (feedback.correct ? 'anim-glow border-good text-good' : 'anim-shake border-bad text-bad') : 'border-line',
              shake && !feedback ? 'anim-shake' : '',
            ].join(' ')}
            aria-label="Your answer"
          >
            {displayInput || (feedback ? '—' : <span className="h-12 w-1 animate-pulse rounded bg-brand/60" />)}
          </div>
          {feedback?.correct && feedback.points > 0 && (
            <div className="anim-float pointer-events-none absolute -top-2 right-2 text-xl font-bold text-good">+{feedback.points}</div>
          )}
          {/* Subtle per-question time bar, shown only in the second half. */}
          {!feedback && qFrac > 0.5 && (
            <div className="absolute -bottom-3 left-6 right-6 h-1 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-amber-400" style={{ width: `${(1 - qFrac) * 200}%` }} />
            </div>
          )}
        </div>

        <div className="mt-5 h-16 text-center [@media(max-height:760px)]:mt-3 [@media(max-height:760px)]:h-12" aria-live="assertive">
          {feedback &&
            (feedback.correct ? (
              <div className="anim-rise text-xl font-bold text-good">{ENCOURAGE[session.attempts.length % ENCOURAGE.length]}</div>
            ) : (
              <div className="anim-rise">
                <div className="text-xl font-bold">
                  <span className="text-ink-soft">{feedback.prompt} = </span>
                  <span className="text-good">{feedback.answerText}</span>
                </div>
                <div className="text-sm text-ink-soft">
                  {feedback.errorType === 'timeout' ? 'Time ran out — that’s OK, now you know it.' : hintFor(feedback)}
                  {q?.note && <> · {q.note}</>}
                </div>
              </div>
            ))}
        </div>
      </div>

      <Keypad
        format={q?.answerFormat ?? 'integer'}
        disabled={!!feedback}
        onKey={press}
        onBackspace={backspace}
        onEnter={() => (feedback ? goNext() : doSubmit())}
        enterLabel={feedback ? (feedback.correct ? 'Next' : 'Got it →') : 'Enter'}
      />
    </div>
  );
}

function hintFor(fb: Feedback): string {
  switch (fb.errorType) {
    case 'near_miss': return 'So close! Check the last step.';
    case 'place_value_error': return 'Watch the tens and ones — carrying or place value slipped.';
    case 'multiplication_fact_error': return 'Mixed up a neighbouring fact. You’ll see this one again soon.';
    case 'division_fact_error': return 'Think: what times the divisor gives the number?';
    case 'unusually_fast_wrong_answer': return 'Take a breath — accuracy first, speed comes later.';
    case 'repeated_error': return 'This one is tricky for you — we’ll practise it more.';
    default: return 'Keep going — mistakes help us learn what to practise.';
  }
}

function Hud({ label, value, warn, accent }: { label: string; value: ReactNode; warn?: boolean; accent?: boolean }) {
  return (
    <div className={`rounded-2xl px-3 py-1.5 text-center shadow-sm sm:py-2 ${warn ? 'bg-rose-50 text-bad' : accent ? 'bg-amber-50' : 'bg-white/80'}`}>
      <div className="text-[10px] font-bold uppercase tracking-widest text-ink-soft sm:text-[11px]">{label}</div>
      <div className={`tabular text-lg font-bold sm:text-2xl ${accent ? 'text-amber-600' : ''}`}>{value}</div>
    </div>
  );
}
