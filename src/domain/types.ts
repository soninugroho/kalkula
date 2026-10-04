// Core domain types. Pure data — no framework imports — so the same shapes can
// later be persisted to Supabase/Postgres without change.

export type SkillCategory =
  | 'addition'
  | 'subtraction'
  | 'multiplication'
  | 'division'
  | 'advanced';

export type SkillId = string;

export type Operation = 'add' | 'sub' | 'mul' | 'div' | 'mixed';

/** How the answer must be entered; drives the keypad's extra keys. */
export type AnswerFormat = 'integer' | 'signed' | 'decimal' | 'fraction';

export interface Question {
  id: string;
  skillId: SkillId;
  /** Display text, e.g. "7 × 8". */
  prompt: string;
  /** Optional small hint line, e.g. "nearest 100". */
  subPrompt?: string;
  answer: number;
  /** Canonical answer text shown in feedback, e.g. "3/4". Always parseable as a correct answer. */
  answerText: string;
  /** Optional extra feedback, e.g. "≈ 900 is a good estimate". */
  note?: string;
  answerFormat: AnswerFormat;
  /** Accept answers within ±tolerance (estimation). Defaults to exact. */
  tolerance?: number;
  operation: Operation;
  operands: number[];
  /** Fact-family key shared by related facts, e.g. "f:7x8" for 7×8, 8×7, 56÷7, 56÷8. */
  factKey?: string;
  /** Uniqueness key for dedupe (exact surface form). */
  key: string;
  /** 0..1 overall difficulty used for scoring. */
  difficulty: number;
  /** True when this question was scheduled as reinforcement after an error. */
  reinforcement?: boolean;
}

export type ErrorType =
  | 'wrong_answer'
  | 'near_miss'
  | 'multiplication_fact_error'
  | 'division_fact_error'
  | 'place_value_error'
  | 'timeout'
  | 'blank'
  | 'unusually_fast_wrong_answer'
  | 'repeated_error';

export interface AttemptRecord {
  questionId: string;
  skillId: SkillId;
  factKey?: string;
  prompt: string;
  answerText: string;
  given: string;
  correct: boolean;
  responseMs: number;
  errorType?: ErrorType;
  errorTags?: ErrorType[];
  points: number;
  comboAfter: number;
  ts: number;
}

/** Compact history entry kept per skill for the recent-performance window. */
export interface RecentAttempt {
  c: 0 | 1;
  /** Response time in ms. */
  t: number;
  ts: number;
}

export interface SkillStats {
  skillId: SkillId;
  attempts: number;
  correct: number;
  incorrect: number;
  /** Rolling window of most recent attempts (newest last). */
  recent: RecentAttempt[];
  /** Response times (ms) of recent correct answers (newest last). */
  correctTimes: number[];
  totalCorrectMs: number;
  fastestMs: number | null;
  slowestMs: number | null;
  errorCounts: Partial<Record<ErrorType, number>>;
  /** Prior belief before evidence (from grade baseline or diagnostic). */
  prior: number;
  /** Cached computed mastery 0..1 (pre-decay). */
  mastery: number;
  /** 0..1 — how much evidence backs the mastery estimate. */
  confidence: number;
  lastPracticed: number | null;
  /** Mastery as of the first attempt / diagnostic, for growth reporting. */
  baselineMastery: number | null;
}

export interface FactStats {
  attempts: number;
  wrong: number;
  /** Consecutive wrong answers on this fact family. */
  wrongStreak: number;
  lastWrong: number | null;
  lastSeen: number | null;
}

export type ModeId =
  | 'adaptive'
  | 'quick60'
  | 'challenge90'
  | 'skill'
  | 'tables'
  | 'daily'
  | 'diagnostic';

export interface PersonalBest {
  bestScore: number;
  bestAccuracy: number;
  bestCombo: number;
  bestCorrectPerMin: number;
  /** Lower is better. null until a qualifying session. */
  bestMedianMs: number | null;
  achievedAt: number;
}

export interface SessionSummary {
  id: string;
  mode: ModeId;
  startedAt: number;
  durationMs: number;
  questions: number;
  correct: number;
  accuracy: number;
  score: number;
  maxCombo: number;
  avgMs: number;
  medianMs: number;
  fastestMs: number | null;
  slowestMs: number | null;
  questionsPerMin: number;
  correctPerMin: number;
  /** Median of (response / age-adjusted target) over correct answers; <1 = faster than target. */
  speedIndex: number;
  xpEarned: number;
  categoryAccuracy: Partial<Record<SkillCategory, { correct: number; total: number }>>;
  newPersonalBests: string[];
  badgesEarned: string[];
}

export interface RecentError {
  prompt: string;
  given: string;
  answerText: string;
  skillId: SkillId;
  errorType: ErrorType;
  ts: number;
}

export interface Progression {
  xp: number;
  badges: Record<string, number>;
  streak: { current: number; best: number; lastDay: string | null };
  personalBests: Partial<Record<ModeId, PersonalBest>>;
}

export interface DiagnosticBaseline {
  completedAt: number;
  categoryAccuracy: Partial<Record<SkillCategory, number>>;
  categoryMedianMs: Partial<Record<SkillCategory, number>>;
  focus: SkillId[];
}

export interface ProfileSettings {
  sound: boolean;
  reducedMotion: boolean;
}

export interface ChildProfile {
  id: string;
  schemaVersion: number;
  name: string;
  age: number;
  grade: number;
  color: string;
  createdAt: number;
  updatedAt: number;
  skills: Record<SkillId, SkillStats>;
  facts: Record<string, FactStats>;
  progression: Progression;
  totals: { sessions: number; questions: number; correct: number; practiceMs: number };
  baseline: DiagnosticBaseline | null;
  sessions: SessionSummary[];
  recentErrors: RecentError[];
  settings: ProfileSettings;
}
