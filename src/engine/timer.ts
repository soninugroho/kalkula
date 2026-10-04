// Pure countdown/stopwatch logic with an injectable clock (performance.now in
// the browser, a fake clock in tests). The UI only renders what this reports.

export type Clock = () => number;

export const defaultClock: Clock = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();

export interface TimerState {
  /** null = untimed (stopwatch only). */
  durationMs: number | null;
  startedAt: number;
  pausedAt: number | null;
  pausedTotal: number;
}

export function startTimer(durationMs: number | null, now: number): TimerState {
  if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) throw new Error('Invalid duration');
  return { durationMs, startedAt: now, pausedAt: null, pausedTotal: 0 };
}

export function elapsed(t: TimerState, now: number): number {
  const end = t.pausedAt ?? now;
  return Math.max(0, end - t.startedAt - t.pausedTotal);
}

export function remaining(t: TimerState, now: number): number | null {
  if (t.durationMs === null) return null;
  return Math.max(0, t.durationMs - elapsed(t, now));
}

export function isExpired(t: TimerState, now: number): boolean {
  return t.durationMs !== null && elapsed(t, now) >= t.durationMs;
}

export function pauseTimer(t: TimerState, now: number): TimerState {
  return t.pausedAt !== null ? t : { ...t, pausedAt: now };
}

export function resumeTimer(t: TimerState, now: number): TimerState {
  if (t.pausedAt === null) return t;
  return { ...t, pausedTotal: t.pausedTotal + (now - t.pausedAt), pausedAt: null };
}

export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
