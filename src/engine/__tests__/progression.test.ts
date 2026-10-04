import { describe, expect, it } from 'vitest';
import { levelInfo, liveStreak, updatePersonalBest, updateStreak, xpForLevel } from '../progressionEngine';
import type { SessionSummary } from '../../domain/types';

const summary = (o: Partial<SessionSummary> = {}): SessionSummary => ({
  id: 's', mode: 'adaptive', startedAt: 1, durationMs: 60_000, questions: 20, correct: 18, accuracy: 0.9, score: 500,
  maxCombo: 10, avgMs: 2500, medianMs: 2400, fastestMs: 900, slowestMs: 6000, questionsPerMin: 20, correctPerMin: 18,
  speedIndex: 0.9, xpEarned: 0, categoryAccuracy: {}, newPersonalBests: [], badgesEarned: [], ...o,
});

describe('personal bests', () => {
  it('first session sets a baseline without announcing records', () => {
    const r = updatePersonalBest(undefined, summary());
    expect(r.newRecords).toEqual([]);
    expect(r.pb.bestScore).toBe(500);
  });
  it('detects new records', () => {
    const { pb } = updatePersonalBest(undefined, summary());
    const r = updatePersonalBest(pb, summary({ score: 650, maxCombo: 12, accuracy: 0.95, correctPerMin: 19, medianMs: 2000 }));
    expect(r.newRecords).toEqual(expect.arrayContaining(['score', 'combo', 'accuracy', 'correct per minute', 'speed']));
    expect(r.pb.bestScore).toBe(650);
  });
  it('does not lower records', () => {
    const { pb } = updatePersonalBest(undefined, summary());
    const r = updatePersonalBest(pb, summary({ score: 100, maxCombo: 2, accuracy: 0.5, medianMs: 9000 }));
    expect(r.newRecords).toEqual([]);
    expect(r.pb).toMatchObject({ bestScore: 500, bestCombo: 10, bestAccuracy: 0.9, bestMedianMs: 2400 });
  });
  it('short sessions cannot claim accuracy/speed records', () => {
    const { pb } = updatePersonalBest(undefined, summary());
    const r = updatePersonalBest(pb, summary({ questions: 3, correct: 3, accuracy: 1, medianMs: 500, score: 10 }));
    expect(r.newRecords).toEqual([]);
  });
  it('fast but inaccurate sessions cannot claim the speed record', () => {
    const { pb } = updatePersonalBest(undefined, summary());
    const r = updatePersonalBest(pb, summary({ accuracy: 0.6, correct: 12, medianMs: 800, score: 100 }));
    expect(r.newRecords).not.toContain('speed');
    expect(r.pb.bestMedianMs).toBe(2400);
  });
});

describe('streaks & levels', () => {
  it('extends on consecutive days and resets after a gap', () => {
    let s = { current: 0, best: 0, lastDay: null as string | null };
    s = updateStreak(s, '2026-10-01');
    s = updateStreak(s, '2026-10-02');
    s = updateStreak(s, '2026-10-02'); // same day — unchanged
    expect(s.current).toBe(2);
    s = updateStreak(s, '2026-10-05');
    expect(s).toMatchObject({ current: 1, best: 2 });
    expect(liveStreak(s, '2026-10-06')).toBe(1);
    expect(liveStreak(s, '2026-10-08')).toBe(0);
  });
  it('handles month boundaries', () => {
    const s = updateStreak({ current: 4, best: 4, lastDay: '2026-09-30' }, '2026-10-01');
    expect(s.current).toBe(5);
  });
  it('level curve is monotonic', () => {
    for (let l = 1; l < 50; l++) expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
    expect(levelInfo(0).level).toBe(1);
    expect(levelInfo(xpForLevel(5)).level).toBe(5);
    expect(levelInfo(xpForLevel(5) - 1).level).toBe(4);
  });
});
