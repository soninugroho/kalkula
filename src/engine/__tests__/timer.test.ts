import { describe, expect, it } from 'vitest';
import { elapsed, formatClock, isExpired, pauseTimer, remaining, resumeTimer, startTimer } from '../timer';

describe('timer', () => {
  it('counts down and expires exactly at the duration', () => {
    const t = startTimer(60_000, 1000);
    expect(remaining(t, 1000)).toBe(60_000);
    expect(remaining(t, 31_000)).toBe(30_000);
    expect(isExpired(t, 60_999)).toBe(false);
    expect(isExpired(t, 61_000)).toBe(true);
    expect(remaining(t, 999_999)).toBe(0);
  });
  it('pauses and resumes', () => {
    let t = startTimer(10_000, 0);
    t = pauseTimer(t, 4000);
    expect(elapsed(t, 9000)).toBe(4000);
    expect(pauseTimer(t, 5000)).toBe(t); // idempotent
    t = resumeTimer(t, 9000);
    expect(elapsed(t, 10_000)).toBe(5000);
    expect(isExpired(t, 15_000)).toBe(true);
  });
  it('supports untimed sessions', () => {
    const t = startTimer(null, 0);
    expect(remaining(t, 1e9)).toBeNull();
    expect(isExpired(t, 1e9)).toBe(false);
  });
  it('rejects invalid durations', () => {
    expect(() => startTimer(-1, 0)).toThrow();
    expect(() => startTimer(NaN, 0)).toThrow();
  });
  it('never reports negative elapsed time (clock skew)', () => {
    expect(elapsed(startTimer(1000, 500), 100)).toBe(0);
  });
  it('formats clock', () => {
    expect(formatClock(47_000)).toBe('00:47');
    expect(formatClock(46_100)).toBe('00:47');
    expect(formatClock(360_000)).toBe('06:00');
    expect(formatClock(-5)).toBe('00:00');
  });
});
