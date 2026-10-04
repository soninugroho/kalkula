import { SESSION_CONFIG } from '../domain/config';
import { getSkill, TIMES_TABLE_SKILLS } from '../domain/skills';
import type { AttemptRecord, ChildProfile, ErrorType, ModeId, Question, SessionSummary, SkillCategory, SkillId } from '../domain/types';
import { createAdaptiveState, planFocus, recordResult, selectNextQuestion, type AdaptiveState } from './adaptiveEngine';
import { validateAnswer } from './answerValidation';
import { createDiagnostic, nextDiagnosticQuestion, recordDiagnosticResult, type DiagnosticState } from './diagnostic';
import { classifyAttempt } from './errorClassifier';
import { mean, median, recordFactAttempt, recordSkillAttempt, targetMsFor } from './masteryEngine';
import { evaluateBadges, localDay, sessionXp, updatePersonalBest, updateStreak } from './progressionEngine';
import { uid, type Rng } from './random';
import { scoreAnswer } from './scoringEngine';
import { elapsed, isExpired, startTimer, type TimerState } from './timer';

// The game loop as pure functions:
//   QUESTION → ANSWER → FEEDBACK → NEXT → UPDATE PROFILE → SCORE → PROGRESS
// The UI calls these and renders the returned state; it holds no game logic.

export interface ModeConfig {
  mode: ModeId;
  label: string;
  durationMs: number | null;
  maxQuestions: number | null;
  scope: SkillId[];
}

export function modeConfig(mode: ModeId, opts: { skillId?: SkillId; table?: number } = {}): ModeConfig {
  switch (mode) {
    case 'quick60':
      return { mode, label: 'Quick Challenge', durationMs: SESSION_CONFIG.quickDurationMs, maxQuestions: null, scope: [] };
    case 'challenge90':
      return { mode, label: '90-Second Challenge', durationMs: SESSION_CONFIG.challengeDurationMs, maxQuestions: null, scope: [] };
    case 'skill':
      if (!opts.skillId) throw new Error('Skill practice needs a skill');
      return { mode, label: `Practice: ${getSkill(opts.skillId).label}`, durationMs: SESSION_CONFIG.practiceDurationMs, maxQuestions: null, scope: [opts.skillId] };
    case 'tables': {
      const scope = opts.table ? [`mul_${opts.table}`] : TIMES_TABLE_SKILLS;
      return { mode, label: opts.table ? `×${opts.table} Table` : 'All Times Tables', durationMs: SESSION_CONFIG.practiceDurationMs, maxQuestions: null, scope };
    }
    case 'daily':
      return { mode, label: 'Daily Challenge', durationMs: null, maxQuestions: SESSION_CONFIG.dailyQuestions, scope: [] };
    case 'diagnostic':
      return { mode, label: 'Warm-up Quest', durationMs: null, maxQuestions: SESSION_CONFIG.diagnosticMaxQuestions, scope: [] };
    default:
      return { mode: 'adaptive', label: 'Adaptive Training', durationMs: SESSION_CONFIG.adaptiveDurationMs, maxQuestions: null, scope: [] };
  }
}

export interface Feedback {
  correct: boolean;
  given: string;
  answerText: string;
  prompt: string;
  points: number;
  errorType?: ErrorType;
  responseMs: number;
}

export interface SessionState {
  id: string;
  profileId: string;
  config: ModeConfig;
  timer: TimerState;
  startedAtWall: number;
  phase: 'question' | 'feedback' | 'ended';
  current: Question | null;
  /** Clock time (performance.now) when the current question appeared. */
  shownAt: number;
  adaptive: AdaptiveState;
  diagnostic: DiagnosticState | null;
  attempts: AttemptRecord[];
  score: number;
  combo: number;
  maxCombo: number;
  lastFeedback: Feedback | null;
  masteryBefore: Record<SkillId, number>;
}

export function questionTimeoutMs(q: Question, age: number): number {
  const t = targetMsFor(q.skillId, age) * SESSION_CONFIG.questionTimeoutFactor;
  return Math.max(SESSION_CONFIG.questionTimeoutMinMs, Math.min(SESSION_CONFIG.questionTimeoutMaxMs, t));
}

export function startSession(profile: ChildProfile, config: ModeConfig, rng: Rng, now: number, wallNow = Date.now()): SessionState {
  const focus = config.mode === 'diagnostic' || config.scope.length === 1 ? [] : planFocus(profile, config.scope, wallNow);
  const base: SessionState = {
    id: uid('s'),
    profileId: profile.id,
    config,
    timer: startTimer(config.durationMs, now),
    startedAtWall: wallNow,
    phase: 'question',
    current: null,
    shownAt: now,
    adaptive: createAdaptiveState(config.scope, focus),
    diagnostic: config.mode === 'diagnostic' ? createDiagnostic(profile) : null,
    attempts: [],
    score: 0,
    combo: 0,
    maxCombo: 0,
    lastFeedback: null,
    masteryBefore: Object.fromEntries(Object.values(profile.skills).map((s) => [s.skillId, s.mastery])),
  };
  return advanceToNext(base, profile, rng, now, wallNow);
}

export function isSessionOver(s: SessionState, now: number): boolean {
  if (isExpired(s.timer, now)) return true;
  if (s.config.maxQuestions !== null && s.attempts.length >= s.config.maxQuestions) return true;
  return false;
}

/** Move to the next question, or end the session. */
export function advanceToNext(s: SessionState, profile: ChildProfile, rng: Rng, now: number, wallNow = Date.now()): SessionState {
  if (isSessionOver(s, now)) return { ...s, phase: 'ended', current: null };
  if (s.diagnostic) {
    const next = nextDiagnosticQuestion(s.diagnostic, rng);
    if (!next) return { ...s, phase: 'ended', current: null };
    return { ...s, diagnostic: next.state, current: next.question, shownAt: now, phase: 'question', lastFeedback: null };
  }
  const sel = selectNextQuestion(profile, s.adaptive, rng, wallNow);
  return { ...s, adaptive: sel.state, current: sel.question, shownAt: now, phase: 'question', lastFeedback: null };
}

export interface AnswerOutcome {
  session: SessionState;
  profile: ChildProfile;
  feedback: Feedback;
}

/**
 * Submit an answer for the current question. Returns null when the input is
 * empty or unparseable and the question hasn't timed out — the UI should just
 * ignore it (no penalty for a stray Enter).
 */
export function submitAnswer(
  s: SessionState,
  profile: ChildProfile,
  raw: string,
  rng: Rng,
  now: number,
  opts: { timedOut?: boolean; wallNow?: number } = {},
): AnswerOutcome | null {
  const q = s.current;
  if (!q || s.phase !== 'question') return null;
  const timedOut = !!opts.timedOut;
  const wallNow = opts.wallNow ?? Date.now();
  const v = validateAnswer(q, raw);
  if (!timedOut && v.status !== 'checked') return null;

  const responseMs = Math.max(0, now - s.shownAt);
  const targetMs = targetMsFor(q.skillId, profile.age);
  const cls = classifyAttempt({ question: q, raw, responseMs, timedOut, targetMs, fact: q.factKey ? profile.facts[q.factKey] : undefined });
  const correct = cls.correct;
  const sc = scoreAnswer({ correct, difficulty: q.difficulty, responseMs, targetMs, combo: s.combo });

  const attempt: AttemptRecord = {
    questionId: q.id,
    skillId: q.skillId,
    factKey: q.factKey,
    prompt: q.subPrompt ? `${q.prompt} (${q.subPrompt})` : q.prompt,
    answerText: q.answerText,
    given: raw,
    correct,
    responseMs,
    errorType: cls.type,
    errorTags: cls.tags,
    points: sc.points,
    comboAfter: sc.comboAfter,
    ts: wallNow,
  };

  // Update the learning profile immediately (per-answer, not per-session).
  const skillStats = recordSkillAttempt(profile.skills[q.skillId], { correct, responseMs, errorType: cls.type, ts: wallNow }, targetMs);
  const facts = q.factKey ? { ...profile.facts, [q.factKey]: recordFactAttempt(profile.facts[q.factKey], correct, wallNow) } : profile.facts;
  const recentErrors = correct
    ? profile.recentErrors
    : [{ prompt: attempt.prompt, given: raw || '—', answerText: q.answerText, skillId: q.skillId, errorType: cls.type!, ts: wallNow }, ...profile.recentErrors].slice(0, 40);
  const nextProfile: ChildProfile = {
    ...profile,
    skills: { ...profile.skills, [q.skillId]: skillStats },
    facts,
    recentErrors,
    totals: { ...profile.totals, questions: profile.totals.questions + 1, correct: profile.totals.correct + (correct ? 1 : 0) },
    updatedAt: wallNow,
  };

  const feedback: Feedback = { correct, given: raw, answerText: q.answerText, prompt: q.prompt, points: sc.points, errorType: cls.type, responseMs };
  const session: SessionState = {
    ...s,
    phase: 'feedback',
    attempts: [...s.attempts, attempt],
    score: s.score + sc.points,
    combo: sc.comboAfter,
    maxCombo: Math.max(s.maxCombo, sc.comboAfter),
    lastFeedback: feedback,
    adaptive: s.diagnostic ? s.adaptive : recordResult(s.adaptive, q, correct, rng),
    diagnostic: s.diagnostic ? recordDiagnosticResult(s.diagnostic, correct) : null,
  };
  return { session, profile: nextProfile, feedback };
}

// ---------- end of session ----------

export function summarize(s: SessionState, profile: ChildProfile, now: number): Omit<SessionSummary, 'xpEarned' | 'newPersonalBests' | 'badgesEarned'> {
  const a = s.attempts;
  const correct = a.filter((x) => x.correct);
  const durationMs = Math.max(1, elapsed(s.timer, now));
  const minutes = durationMs / 60_000;
  const rts = a.filter((x) => x.errorType !== 'timeout').map((x) => x.responseMs);
  const correctRts = correct.map((x) => x.responseMs);
  const categoryAccuracy: SessionSummary['categoryAccuracy'] = {};
  for (const x of a) {
    const c: SkillCategory = getSkill(x.skillId).category;
    const e = categoryAccuracy[c] ?? { correct: 0, total: 0 };
    categoryAccuracy[c] = { correct: e.correct + (x.correct ? 1 : 0), total: e.total + 1 };
  }
  return {
    id: s.id,
    mode: s.config.mode,
    startedAt: s.startedAtWall,
    durationMs,
    questions: a.length,
    correct: correct.length,
    accuracy: a.length ? correct.length / a.length : 0,
    score: s.score,
    maxCombo: s.maxCombo,
    avgMs: Math.round(mean(rts)),
    medianMs: Math.round(median(correctRts)),
    fastestMs: correctRts.length ? Math.min(...correctRts) : null,
    slowestMs: rts.length ? Math.max(...rts) : null,
    questionsPerMin: a.length / minutes,
    correctPerMin: correct.length / minutes,
    speedIndex: correct.length ? median(correct.map((x) => x.responseMs / targetMsFor(x.skillId, profile.age))) : 0,
    categoryAccuracy,
  };
}

export interface FinishOutcome {
  profile: ChildProfile;
  summary: SessionSummary;
}

/** Apply progression (XP, streak, PBs, badges, totals). Sessions with no answers are discarded. */
export function finishSession(s: SessionState, profile: ChildProfile, now: number, wallNow = Date.now()): FinishOutcome | null {
  if (!s.attempts.length) return null;
  const base = summarize(s, profile, now);
  const mode = s.config.mode;
  const isDailyFirst = mode === 'daily' && !profile.sessions.some((x) => x.mode === 'daily' && localDay(x.startedAt) === localDay(wallNow));
  const xp = sessionXp(base) + (isDailyFirst ? 30 : 0);

  const pbResult = mode === 'diagnostic' ? null : updatePersonalBest(profile.progression.personalBests[mode], { ...base, xpEarned: xp, newPersonalBests: [], badgesEarned: [] });
  const summary: SessionSummary = { ...base, xpEarned: xp, newPersonalBests: pbResult?.newRecords ?? [], badgesEarned: [] };

  let next: ChildProfile = {
    ...profile,
    progression: {
      ...profile.progression,
      xp: profile.progression.xp + xp,
      streak: updateStreak(profile.progression.streak, localDay(wallNow)),
      personalBests: pbResult ? { ...profile.progression.personalBests, [mode]: pbResult.pb } : profile.progression.personalBests,
    },
    totals: { ...profile.totals, sessions: profile.totals.sessions + 1, practiceMs: profile.totals.practiceMs + base.durationMs },
    updatedAt: wallNow,
  };
  const earned = evaluateBadges(next, summary);
  summary.badgesEarned = earned;
  next = {
    ...next,
    progression: { ...next.progression, badges: { ...next.progression.badges, ...Object.fromEntries(earned.map((id) => [id, wallNow])) } },
    sessions: [summary, ...next.sessions].slice(0, 200),
  };
  return { profile: next, summary };
}

/** Mastery changes during the session, biggest gains first — for the results screen. */
export function masteryChanges(s: SessionState, profile: ChildProfile) {
  const touched = [...new Set(s.attempts.map((a) => a.skillId))];
  return touched
    .map((id) => ({ skillId: id, before: s.masteryBefore[id] ?? 0, after: profile.skills[id].mastery }))
    .sort((a, b) => b.after - b.before - (a.after - a.before));
}
