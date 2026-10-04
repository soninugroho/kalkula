import { describe, expect, it } from 'vitest';
import { computeMastery, createSkillStats, effectiveMastery, forgettingRisk, masteryLevel, recordFactAttempt, speedScore, targetMsFor } from '../masteryEngine';
import { childB, train } from './helpers';

const DAY = 86_400_000;

describe('mastery', () => {
  it('distinguishes "can answer correctly" from "automatic"', () => {
    const p = childB();
    const target = targetMsFor('mul_7', p.age);
    const slow = train(p, 'mul_7', 30, { acc: 1, ms: target * 3 }).skills.mul_7;
    const fast = train(p, 'mul_7', 30, { acc: 1, ms: target * 0.7 }).skills.mul_7;
    expect(slow.mastery).toBeGreaterThan(0.55);
    expect(slow.mastery).toBeLessThan(0.7);
    expect(fast.mastery).toBeGreaterThanOrEqual(0.9);
    expect(masteryLevel(fast.mastery).label).toBe('Mastered');
  });

  it('fast but inaccurate is not proficient', () => {
    const p = childB();
    const s = train(p, 'mul_7', 30, { acc: 0.5, ms: 600 }).skills.mul_7;
    expect(s.mastery).toBeLessThan(0.4);
  });

  it('confidence grows with attempts and blends from the prior', () => {
    const p = childB();
    const s0 = p.skills.mul_7;
    expect(computeMastery(s0, 3000)).toMatchObject({ confidence: 0, mastery: s0.prior });
    const s3 = train(p, 'mul_7', 3, { acc: 1 }).skills.mul_7;
    const s20 = train(p, 'mul_7', 20, { acc: 1 }).skills.mul_7;
    expect(s20.confidence).toBeGreaterThan(s3.confidence);
    expect(s20.mastery).toBeGreaterThan(s3.mastery);
  });

  it('tracks counts, times and errors', () => {
    const s = train(childB(), 'mul_7', 10, { acc: 0.8, ms: 2000 }).skills.mul_7;
    expect(s.attempts).toBe(10);
    expect(s.correct + s.incorrect).toBe(10);
    expect(s.correct).toBe(8);
    expect(s.errorCounts.wrong_answer).toBe(2);
    expect(s.fastestMs).toBe(2000);
    expect(s.baselineMastery).not.toBeNull();
  });

  it('speed score is bounded', () => {
    expect(speedScore(1000, 3000)).toBe(1);
    expect(speedScore(9000, 3000)).toBe(0);
    expect(speedScore(6000, 3000)).toBeCloseTo(0.5);
  });

  it('level thresholds', () => {
    expect(masteryLevel(0.1).label).toBe('Not Learned');
    expect(masteryLevel(0.4).label).toBe('Developing');
    expect(masteryLevel(0.6).label).toBe('Practicing');
    expect(masteryLevel(0.75).label).toBe('Strong');
    expect(masteryLevel(0.9).label).toBe('Mastered');
  });

  it('forgetting risk grows with time and well-practised skills decay slower', () => {
    const t0 = 1_700_000_000_000;
    const strong = train(childB(), 'mul_7', 30, { acc: 1, ms: 1000, ts: t0 }).skills.mul_7;
    const weak = train(childB(), 'mul_8', 4, { acc: 0.75, ms: 5000, ts: t0 }).skills.mul_8;
    expect(forgettingRisk(strong, t0)).toBe(0);
    expect(forgettingRisk(strong, t0 + 10 * DAY)).toBeGreaterThan(forgettingRisk(strong, t0 + DAY));
    expect(forgettingRisk(weak, t0 + 3 * DAY)).toBeGreaterThan(forgettingRisk(strong, t0 + 3 * DAY));
    expect(effectiveMastery(strong, t0 + 60 * DAY)).toBeLessThan(strong.mastery);
    expect(forgettingRisk(createSkillStats('x', 0.3), t0)).toBe(0);
  });

  it('fact stats track wrong streaks', () => {
    let f = recordFactAttempt(undefined, false, 1);
    f = recordFactAttempt(f, false, 2);
    expect(f.wrongStreak).toBe(2);
    f = recordFactAttempt(f, true, 3);
    expect(f).toMatchObject({ attempts: 3, wrong: 2, wrongStreak: 0, lastWrong: 2 });
  });
});
