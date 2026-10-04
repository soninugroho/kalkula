// Tunable constants for every engine. Kept in one place so thresholds can be
// adjusted (or later loaded per-family from a backend) without touching logic.

export const MASTERY_LEVELS = [
  { id: 'not_learned', label: 'Not Learned', min: 0 },
  { id: 'developing', label: 'Developing', min: 0.4 },
  { id: 'practicing', label: 'Practicing', min: 0.6 },
  { id: 'strong', label: 'Strong', min: 0.75 },
  { id: 'mastered', label: 'Mastered', min: 0.9 },
] as const;

export type MasteryLevelId = (typeof MASTERY_LEVELS)[number]['id'];

export const MASTERY_CONFIG = {
  /** Size of the per-skill recent-attempt window. */
  recentWindow: 20,
  /** How many recent correct response times feed the speed score. */
  speedWindow: 15,
  /** Pseudo-observations of the prior when smoothing accuracy. */
  priorWeight: 3,
  /** Accuracy exponent — >1 makes accuracy dominate. */
  accuracyExponent: 1.5,
  /** Fraction of mastery available from accuracy alone (rest needs speed). */
  accuracyOnlyCeiling: 0.65,
  /** Median slower than target × this ⇒ speed score 0. */
  slowMultiplier: 3,
  /** Attempts scale for confidence = 1 - exp(-attempts / scale). */
  confidenceScale: 8,
  /** Forgetting model: stability (days) = base + gain × mastery² × evidence. */
  stabilityBaseDays: 1.5,
  stabilityGainDays: 30,
  /** Younger children get a gentler speed target (multiplier on targetMs). */
  ageSpeedFactor(age: number): number {
    if (age <= 8) return 1.35;
    if (age <= 10) return 1.2;
    if (age <= 12) return 1.1;
    return 1;
  },
};

export const ADAPTIVE_CONFIG = {
  targetAccuracyLow: 0.8,
  targetAccuracyHigh: 0.95,
  /** Rolling window of session answers used by the accuracy controller. */
  controllerWindow: 10,
  /** Prereq mastery needed to unlock a skill regardless of grade. */
  unlockMastery: 0.6,
  /** Real attempts on each prerequisite before a performance unlock counts. */
  unlockMinAttempts: 3,
  /** Prereq mastery below which a grade-unlocked skill is held back. */
  holdBackMastery: 0.4,
  /** Minimum attempts before a prerequisite can hold a skill back. */
  holdBackMinAttempts: 4,
  /** Questions before an exact surface form may repeat. */
  noRepeatWindow: 15,
  /** Skills shown in the last N questions get damped (session balance). */
  recentSkillWindow: 3,
  /** Max share one skill should take within a session. */
  maxSkillShare: 0.35,
  /** Base floor weight so mastered skills still return (spaced retrieval). */
  reviewFloor: 0.06,
  /** Randomness range: weight × (1 - j/2 .. 1 + j/2). */
  jitter: 0.5,
  /** Reinforcement after an error is scheduled this many questions later. */
  reinforceDelayMin: 2,
  reinforceDelayMax: 4,
  /** Size of the "active set" of candidate skills per session. */
  maxActiveSkills: 8,
};

export const SCORING_CONFIG = {
  basePoints: 10,
  difficultyPoints: 40,
  /** Speed bonus is at most this fraction of base — accuracy dominates. */
  maxSpeedBonusRatio: 0.5,
  /** Speed bonus reaches 0 at target × this. */
  speedBonusZeroAt: 2.5,
  /** Answers faster than this are treated as implausible: no speed bonus. */
  minPlausibleMs: 250,
  comboStep: 0.05,
  comboMaxMultiplier: 2,
};

export const ERROR_CONFIG = {
  /** A wrong answer faster than max(minMs, target × ratio) is "unusually fast". */
  fastWrongMinMs: 700,
  fastWrongRatio: 0.3,
  nearMissAbs: 2,
  nearMissRel: 0.02,
  /** wrongStreak on a fact family ≥ this ⇒ repeated_error. */
  repeatedThreshold: 2,
};

export const SESSION_CONFIG = {
  adaptiveDurationMs: 6 * 60_000,
  quickDurationMs: 60_000,
  challengeDurationMs: 90_000,
  practiceDurationMs: 4 * 60_000,
  dailyQuestions: 20,
  /** Per-question timeout = clamp(target × factor, min, max). */
  questionTimeoutFactor: 5,
  questionTimeoutMinMs: 12_000,
  questionTimeoutMaxMs: 40_000,
  diagnosticMaxQuestions: 36,
};

export const PROGRESSION_CONFIG = {
  xpPerCorrect: 2,
  xpPerScorePoint: 0.1,
  sessionCompleteXp: 20,
  /** Level n requires 60 × n^1.6 cumulative XP. */
  levelBase: 60,
  levelExponent: 1.6,
  /** Minimum questions for accuracy/speed personal bests to count. */
  pbMinQuestions: 15,
};
