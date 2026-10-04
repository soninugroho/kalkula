import { describe, expect, it } from 'vitest';
import { comboMultiplier, nextCombo, scoreAnswer, speedBonusRatio } from '../scoringEngine';
import { SCORING_CONFIG } from '../../domain/config';

const base = { difficulty: 0.5, targetMs: 3000, combo: 0 };

describe('scoring', () => {
  it('gives zero points for wrong answers, however fast', () => {
    expect(scoreAnswer({ ...base, correct: false, responseMs: 300, combo: 15 }).points).toBe(0);
    expect(scoreAnswer({ ...base, correct: false, responseMs: 50 }).points).toBe(0);
  });

  it('rewards correct answers, more for faster and harder', () => {
    const slow = scoreAnswer({ ...base, correct: true, responseMs: 9000 }).points;
    const fast = scoreAnswer({ ...base, correct: true, responseMs: 1500 }).points;
    const hard = scoreAnswer({ ...base, correct: true, responseMs: 9000, difficulty: 1 }).points;
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
    expect(hard).toBeGreaterThan(slow);
  });

  it('caps the speed bonus at half the base so accuracy dominates', () => {
    const r = scoreAnswer({ ...base, correct: true, responseMs: 500 });
    expect(r.speedBonus).toBeLessThanOrEqual(r.base * SCORING_CONFIG.maxSpeedBonusRatio + 1);
  });

  it('gives no speed bonus to implausibly fast answers', () => {
    expect(speedBonusRatio(100, 3000)).toBe(0);
    expect(speedBonusRatio(NaN, 3000)).toBe(0);
    expect(speedBonusRatio(2000, 3000)).toBe(1);
    expect(speedBonusRatio(3000 * 2.5, 3000)).toBe(0);
  });

  it('combo: correct +1, incorrect resets; multiplier is capped', () => {
    expect(nextCombo(4, true)).toBe(5);
    expect(nextCombo(4, false)).toBe(0);
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(1000)).toBe(SCORING_CONFIG.comboMaxMultiplier);
    expect(scoreAnswer({ ...base, correct: false, responseMs: 1000, combo: 9 }).comboAfter).toBe(0);
  });

  it('a slow accurate run beats a fast sloppy run', () => {
    const run = (answers: { correct: boolean; ms: number }[]) => {
      let combo = 0;
      let total = 0;
      for (const a of answers) {
        const r = scoreAnswer({ ...base, correct: a.correct, responseMs: a.ms, combo });
        combo = r.comboAfter;
        total += r.points;
      }
      return total;
    };
    const accurate = run(Array.from({ length: 20 }, () => ({ correct: true, ms: 6000 })));
    const sloppy = run(Array.from({ length: 20 }, (_, i) => ({ correct: i % 2 === 0, ms: 800 })));
    expect(accurate).toBeGreaterThan(sloppy);
  });
});
