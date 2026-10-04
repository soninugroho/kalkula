import { SCORING_CONFIG } from '../domain/config';

// Points = (base + difficulty) × combo multiplier + bounded speed bonus.
// Wrong answers always score 0 (however fast), and the speed bonus is capped at
// half the base so accuracy dominates.

export interface ScoreInput {
  correct: boolean;
  /** 0..1 */
  difficulty: number;
  responseMs: number;
  targetMs: number;
  /** Combo *before* this answer. */
  combo: number;
}

export interface ScoreResult {
  points: number;
  base: number;
  speedBonus: number;
  multiplier: number;
  comboAfter: number;
}

export function comboMultiplier(combo: number): number {
  return Math.min(SCORING_CONFIG.comboMaxMultiplier, 1 + Math.max(0, combo) * SCORING_CONFIG.comboStep);
}

export function speedBonusRatio(responseMs: number, targetMs: number): number {
  if (!Number.isFinite(responseMs) || responseMs < SCORING_CONFIG.minPlausibleMs) return 0;
  if (responseMs <= targetMs) return 1;
  const zero = targetMs * SCORING_CONFIG.speedBonusZeroAt;
  if (responseMs >= zero) return 0;
  return 1 - (responseMs - targetMs) / (zero - targetMs);
}

export function nextCombo(combo: number, correct: boolean): number {
  return correct ? combo + 1 : 0;
}

export function scoreAnswer(input: ScoreInput): ScoreResult {
  const comboAfter = nextCombo(input.combo, input.correct);
  if (!input.correct) return { points: 0, base: 0, speedBonus: 0, multiplier: 1, comboAfter };
  const d = Math.max(0, Math.min(1, input.difficulty));
  const base = SCORING_CONFIG.basePoints + SCORING_CONFIG.difficultyPoints * d;
  const speedBonus = base * SCORING_CONFIG.maxSpeedBonusRatio * speedBonusRatio(input.responseMs, input.targetMs);
  // Multiplier uses the combo *including* this answer, so the first correct is ×1.05.
  const multiplier = comboMultiplier(comboAfter);
  const points = Math.round((base + speedBonus) * multiplier);
  return { points, base: Math.round(base), speedBonus: Math.round(speedBonus), multiplier, comboAfter };
}
