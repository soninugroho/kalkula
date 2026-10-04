import { MASTERY_CONFIG, MASTERY_LEVELS, type MasteryLevelId } from '../domain/config';
import { getSkill, type SkillDef } from '../domain/skills';
import type { ErrorType, FactStats, SkillId, SkillStats } from '../domain/types';

// Mastery = f(accuracy, speed), blended with a prior by confidence, and decayed
// by time since practice (forgetting). Accuracy dominates: a perfectly accurate
// but slow child caps at ~0.65 ("can answer correctly"); reaching ≥0.9 requires
// fast, accurate retrieval ("automatic").

const DAY = 86_400_000;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function median(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function mean(xs: readonly number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Age-adjusted automatic-recall target for a skill. */
export function targetMsFor(skillId: SkillId, age: number): number {
  return Math.round(getSkill(skillId).targetMs * MASTERY_CONFIG.ageSpeedFactor(age));
}

/** Baseline belief from grade alone, before any evidence. Deliberately modest. */
export function gradePrior(skill: SkillDef, grade: number): number {
  const gap = grade - skill.grade;
  if (gap >= 3) return 0.6;
  if (gap === 2) return 0.5;
  if (gap === 1) return 0.4;
  if (gap === 0) return 0.3;
  return 0.15;
}

export function createSkillStats(skillId: SkillId, prior: number): SkillStats {
  return {
    skillId,
    attempts: 0,
    correct: 0,
    incorrect: 0,
    recent: [],
    correctTimes: [],
    totalCorrectMs: 0,
    fastestMs: null,
    slowestMs: null,
    errorCounts: {},
    prior: clamp01(prior),
    mastery: clamp01(prior),
    confidence: 0,
    lastPracticed: null,
    baselineMastery: null,
  };
}

/** 1 when median ≤ target, falling linearly to 0 at target × slowMultiplier. */
export function speedScore(medianMs: number, targetMs: number): number {
  if (medianMs <= targetMs) return 1;
  const span = targetMs * (MASTERY_CONFIG.slowMultiplier - 1);
  return clamp01(1 - (medianMs - targetMs) / span);
}

export interface MasteryBreakdown {
  mastery: number;
  confidence: number;
  recentAccuracy: number;
  speed: number;
  observed: number;
}

export function computeMastery(stats: SkillStats, targetMs: number): MasteryBreakdown {
  const n = stats.recent.length;
  const confidence = 1 - Math.exp(-stats.attempts / MASTERY_CONFIG.confidenceScale);
  if (n === 0) return { mastery: stats.prior, confidence: 0, recentAccuracy: 0, speed: 0, observed: stats.prior };
  const recentAccuracy = stats.recent.reduce((s, a) => s + a.c, 0) / n;
  const times = stats.correctTimes.slice(-MASTERY_CONFIG.speedWindow);
  const speed = times.length ? speedScore(median(times), targetMs) : 0;
  const ceiling = MASTERY_CONFIG.accuracyOnlyCeiling;
  const observed = Math.pow(recentAccuracy, MASTERY_CONFIG.accuracyExponent) * (ceiling + (1 - ceiling) * speed);
  const mastery = clamp01(confidence * observed + (1 - confidence) * stats.prior);
  return { mastery, confidence, recentAccuracy, speed, observed };
}

export interface AttemptInput {
  correct: boolean;
  responseMs: number;
  errorType?: ErrorType;
  ts: number;
}

/** Returns a new SkillStats with the attempt folded in and mastery recomputed. */
export function recordSkillAttempt(stats: SkillStats, attempt: AttemptInput, targetMs: number): SkillStats {
  const ms = Math.max(0, Math.round(attempt.responseMs));
  const timedOut = attempt.errorType === 'timeout' || attempt.errorType === 'blank';
  const next: SkillStats = {
    ...stats,
    attempts: stats.attempts + 1,
    correct: stats.correct + (attempt.correct ? 1 : 0),
    incorrect: stats.incorrect + (attempt.correct ? 0 : 1),
    recent: [...stats.recent, { c: attempt.correct ? 1 : 0, t: ms, ts: attempt.ts } as const].slice(-MASTERY_CONFIG.recentWindow),
    correctTimes: attempt.correct ? [...stats.correctTimes, ms].slice(-MASTERY_CONFIG.speedWindow * 2) : stats.correctTimes,
    totalCorrectMs: stats.totalCorrectMs + (attempt.correct ? ms : 0),
    fastestMs: attempt.correct ? (stats.fastestMs === null ? ms : Math.min(stats.fastestMs, ms)) : stats.fastestMs,
    slowestMs: attempt.correct && !timedOut ? (stats.slowestMs === null ? ms : Math.max(stats.slowestMs, ms)) : stats.slowestMs,
    errorCounts: attempt.errorType
      ? { ...stats.errorCounts, [attempt.errorType]: (stats.errorCounts[attempt.errorType] ?? 0) + 1 }
      : stats.errorCounts,
    lastPracticed: attempt.ts,
  };
  const { mastery, confidence } = computeMastery(next, targetMs);
  next.mastery = mastery;
  next.confidence = confidence;
  if (next.baselineMastery === null) next.baselineMastery = stats.mastery;
  return next;
}

export function recordFactAttempt(fact: FactStats | undefined, correct: boolean, ts: number): FactStats {
  const f = fact ?? { attempts: 0, wrong: 0, wrongStreak: 0, lastWrong: null, lastSeen: null };
  return {
    attempts: f.attempts + 1,
    wrong: f.wrong + (correct ? 0 : 1),
    wrongStreak: correct ? 0 : f.wrongStreak + 1,
    lastWrong: correct ? f.lastWrong : ts,
    lastSeen: ts,
  };
}

/** Weight multiplier for a fact family: weak/recently missed facts appear more. */
export function factWeight(fact: FactStats | undefined, now: number): number {
  if (!fact) return 1.2; // unseen facts get a mild exploration boost
  const errRate = fact.wrong / (fact.attempts + 1);
  const recentMiss = fact.lastWrong !== null && now - fact.lastWrong < DAY ? 1 : 0;
  return 1 + 4 * errRate + 1.5 * Math.min(fact.wrongStreak, 2) + recentMiss;
}

// ---------- forgetting ----------

export function stabilityDays(stats: SkillStats): number {
  const evidence = Math.min(1, stats.attempts / 20);
  return MASTERY_CONFIG.stabilityBaseDays + MASTERY_CONFIG.stabilityGainDays * stats.mastery ** 2 * evidence;
}

export function retention(stats: SkillStats, now: number): number {
  if (stats.lastPracticed === null) return 1;
  const days = Math.max(0, now - stats.lastPracticed) / DAY;
  return Math.exp(-days / stabilityDays(stats));
}

export function forgettingRisk(stats: SkillStats, now: number): number {
  return stats.lastPracticed === null ? 0 : 1 - retention(stats, now);
}

/** Mastery adjusted for forgetting — what we expect right now. */
export function effectiveMastery(stats: SkillStats, now: number): number {
  return stats.mastery * (0.6 + 0.4 * retention(stats, now));
}

export function masteryLevel(m: number): { id: MasteryLevelId; label: string } {
  let level: (typeof MASTERY_LEVELS)[number] = MASTERY_LEVELS[0];
  for (const l of MASTERY_LEVELS) if (m >= l.min) level = l;
  return { id: level.id, label: level.label };
}

export interface SkillReport {
  skillId: SkillId;
  mastery: number;
  effective: number;
  level: string;
  confidence: number;
  accuracy: number | null;
  recentAccuracy: number | null;
  avgMs: number | null;
  medianMs: number | null;
  targetMs: number;
  attempts: number;
  forgettingRisk: number;
  lastPracticed: number | null;
  /** True when accurate but not yet automatic. */
  accurateButSlow: boolean;
  topError: ErrorType | null;
}

export function skillReport(stats: SkillStats, age: number, now: number): SkillReport {
  const targetMs = targetMsFor(stats.skillId, age);
  const b = computeMastery(stats, targetMs);
  const times = stats.correctTimes.slice(-MASTERY_CONFIG.speedWindow);
  const med = times.length ? median(times) : null;
  const topError = (Object.entries(stats.errorCounts) as [ErrorType, number][])
    .filter(([t]) => t !== 'wrong_answer')
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    skillId: stats.skillId,
    mastery: stats.mastery,
    effective: effectiveMastery(stats, now),
    level: masteryLevel(stats.mastery).label,
    confidence: b.confidence,
    accuracy: stats.attempts ? stats.correct / stats.attempts : null,
    recentAccuracy: stats.recent.length ? b.recentAccuracy : null,
    avgMs: stats.correct ? stats.totalCorrectMs / stats.correct : null,
    medianMs: med,
    targetMs,
    attempts: stats.attempts,
    forgettingRisk: forgettingRisk(stats, now),
    lastPracticed: stats.lastPracticed,
    accurateButSlow: stats.recent.length >= 5 && b.recentAccuracy >= 0.85 && med !== null && med > targetMs,
    topError,
  };
}
