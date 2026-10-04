import { ADAPTIVE_CONFIG } from '../domain/config';
import { SKILLS, getSkill, type SkillDef } from '../domain/skills';
import type { ChildProfile, Question, SkillId } from '../domain/types';
import { generateFamilyVariant, generateQuestion } from './questionGenerator';
import { computeMastery, effectiveMastery, factWeight, forgettingRisk, skillReport, targetMsFor } from './masteryEngine';
import type { Rng } from './random';

// Adaptive question selection. Not "correct ⇒ harder": each next question is
// drawn from a weighted distribution over unlocked skills, where weights come
// from weakness, recent errors, slowness, forgetting risk, exploration need and
// session balance — then steered by a rolling-accuracy controller that aims for
// 80–95% correct.

export interface AdaptiveState {
  index: number;
  /** Skill of each question asked this session, in order. */
  skillHistory: SkillId[];
  /** Surface keys of recent questions (for no-repeat). */
  recentKeys: string[];
  /** 1/0 results this session, in order. */
  results: (0 | 1)[];
  /** Skills chosen for focus at session start. Empty = no focus restriction. */
  focus: SkillId[];
  /** Restrict to these skills (mode scope). Empty = all unlocked. */
  scope: SkillId[];
  reinforcement: { due: number; question: Question }[];
}

export function createAdaptiveState(scope: SkillId[] = [], focus: SkillId[] = []): AdaptiveState {
  return { index: 0, skillHistory: [], recentKeys: [], results: [], focus, scope, reinforcement: [] };
}

// ---------- unlocking ----------

/**
 * A skill is available when either
 *  (a) performance: every prerequisite is at least "Practicing", or
 *  (b) baseline: the child's grade covers it and no prerequisite has been
 *      *shown* to be weak (enough attempts and low mastery).
 * So performance can both open skills above grade and hold back skills at grade.
 */
export function isUnlocked(skill: SkillDef, profile: ChildProfile): boolean {
  if (!skill.prereqs.length) return true;
  const pre = skill.prereqs.map((id) => profile.skills[id]);
  // Performance unlock needs real evidence, not just a prior from grade/diagnostic.
  if (pre.every((s) => s && s.attempts >= ADAPTIVE_CONFIG.unlockMinAttempts && s.mastery >= ADAPTIVE_CONFIG.unlockMastery)) return true;
  if (skill.grade > profile.grade) return false;
  return pre.every((s) => !s || s.attempts < ADAPTIVE_CONFIG.holdBackMinAttempts || s.mastery >= ADAPTIVE_CONFIG.holdBackMastery);
}

export function unlockedSkills(profile: ChildProfile, scope: SkillId[] = []): SkillId[] {
  if (scope.length) return scope.filter((id) => profile.skills[id]);
  return SKILLS.filter((s) => isUnlocked(s, profile)).map((s) => s.id);
}

// ---------- accuracy controller ----------

/** −1 (make it easier) … 0 (in band) … +1 (make it harder). */
export function challengeBias(results: readonly (0 | 1)[]): number {
  const w = results.slice(-ADAPTIVE_CONFIG.controllerWindow);
  if (w.length < 4) return 0;
  const acc = w.reduce<number>((s, r) => s + r, 0) / w.length;
  if (acc < ADAPTIVE_CONFIG.targetAccuracyLow) return -Math.min(1, (ADAPTIVE_CONFIG.targetAccuracyLow - acc) / 0.3);
  if (acc > ADAPTIVE_CONFIG.targetAccuracyHigh) return Math.min(1, (acc - ADAPTIVE_CONFIG.targetAccuracyHigh) / 0.05);
  return 0;
}

// ---------- weighting ----------

export interface WeightDetail {
  skillId: SkillId;
  weight: number;
  reasons: string[];
}

/** Deterministic part of a skill's selection weight (no jitter). */
export function skillWeight(skillId: SkillId, profile: ChildProfile, state: AdaptiveState, now: number): WeightDetail {
  const stats = profile.skills[skillId];
  const skill = getSkill(skillId);
  const reasons: string[] = [];
  const m = effectiveMastery(stats, now);
  const target = targetMsFor(skillId, profile.age);
  const b = computeMastery(stats, target);
  let w: number;

  if (stats.attempts === 0 && stats.prior >= 0.7) {
    // Assumed known (well below the child's level per grade/warm-up): only an occasional check.
    w = ADAPTIVE_CONFIG.reviewFloor * 1.5;
    reasons.push('quick check of an assumed skill');
  } else if (stats.mastery >= 0.9 && stats.confidence > 0.5) {
    // Mastered: rare, but returns as forgetting risk grows (spaced retrieval).
    w = ADAPTIVE_CONFIG.reviewFloor + forgettingRisk(stats, now) * 0.8;
    reasons.push('spaced review');
  } else {
    w = 0.15 + (1 - m);
    if (m < 0.6) reasons.push('weak skill');
  }

  const n = stats.recent.length;
  const predicted = (stats.recent.reduce((s, a) => s + a.c, 0) + 3 * Math.min(0.95, stats.prior + 0.3)) / (n + 3);

  // Recent slips on an otherwise-secure skill → revisit soon. (Low-accuracy
  // skills are handled by easing off below, not by piling on more.)
  const recentErrors = stats.recent.slice(-5).filter((a) => a.c === 0).length;
  if (recentErrors && predicted >= 0.7) {
    w += 0.25 * recentErrors;
    reasons.push(`${recentErrors} recent error${recentErrors > 1 ? 's' : ''}`);
  }

  // Accurate but not automatic yet → more fluency practice.
  if (stats.recent.length >= 5 && b.recentAccuracy >= 0.85 && b.speed < 0.7) {
    w += 0.3;
    reasons.push('accurate but slow');
  }

  // Too hard right now (sustained low accuracy) → back off; prerequisites take over.
  if (n >= 5 && b.recentAccuracy < 0.65) {
    w *= 0.35;
    reasons.push('too hard — easing off');
  }

  // Need evidence on untested skills.
  if (stats.confidence < 0.3 && stats.prior < 0.7) {
    w += 0.25;
    reasons.push('exploring');
  }

  // Accuracy controller: steer by each skill's predicted accuracy so the
  // session stays in the 80–95% band.
  const bias = challengeBias(state.results);
  if (bias > 0) w *= 1 + bias * (1.5 * (1 - predicted) + 0.5 * skill.tier);
  if (bias < 0) w *= Math.pow(predicted, 8 * -bias);

  // Session balance.
  const last = state.skillHistory.slice(-ADAPTIVE_CONFIG.recentSkillWindow);
  if (state.skillHistory[state.skillHistory.length - 1] === skillId) w *= 0.15;
  else if (last.includes(skillId)) w *= 0.4;
  if (state.skillHistory.length >= 6) {
    const share = state.skillHistory.filter((s) => s === skillId).length / state.skillHistory.length;
    if (share > ADAPTIVE_CONFIG.maxSkillShare) w *= 0.3;
  }

  // Outside the session focus: only occasional review — unless the controller
  // needs easier material, in which case the whole unlocked pool opens up.
  if (state.focus.length && !state.focus.includes(skillId)) w *= 0.2 + 0.8 * Math.max(0, -bias);

  return { skillId, weight: Math.max(0.001, w), reasons };
}

/**
 * Choose a session focus: the highest-need skills, introducing at most two
 * never-practised skills at once so new material arrives gradually.
 */
export function planFocus(profile: ChildProfile, scope: SkillId[] = [], now = Date.now()): SkillId[] {
  const pool = unlockedSkills(profile, scope);
  const empty = createAdaptiveState(scope);
  const ranked = pool
    .map((id) => skillWeight(id, profile, empty, now))
    .sort((a, b) => b.weight - a.weight)
    .map((d) => d.skillId);
  // Two "anchor" skills the child is fairly secure in (practising/strong) keep
  // momentum and fluency up between harder items.
  const anchors = ranked
    .filter((id) => { const m = profile.skills[id].mastery; return m >= 0.55 && m < 0.9; })
    .slice(0, 2);
  const focus: SkillId[] = [...anchors];
  let fresh = 0;
  for (const id of ranked) {
    if (focus.length >= ADAPTIVE_CONFIG.maxActiveSkills) break;
    if (focus.includes(id)) continue;
    const st = profile.skills[id];
    // "New material" = never practised and not assumed known from grade/diagnostic.
    if (st.attempts === 0 && st.prior <= 0.35) {
      if (fresh >= 2) continue;
      fresh++;
    }
    focus.push(id);
  }
  return focus;
}

/** Within-skill difficulty: a little above current mastery, steered by the controller. */
export function difficultyFor(profile: ChildProfile, skillId: SkillId, state: AdaptiveState, rng: Rng, now: number): number {
  const m = effectiveMastery(profile.skills[skillId], now);
  const d = m + 0.1 + 0.25 * challengeBias(state.results) + (rng.next() - 0.5) * 0.2;
  return Math.max(0, Math.min(1, d));
}

export interface Selection {
  question: Question;
  state: AdaptiveState;
  reasons: string[];
}

export function selectNextQuestion(profile: ChildProfile, state: AdaptiveState, rng: Rng, now = Date.now()): Selection {
  const avoid = new Set(state.recentKeys.slice(-ADAPTIVE_CONFIG.noRepeatWindow));

  // 1. Due reinforcement (fact-family follow-up after an error).
  const dueIdx = state.reinforcement.findIndex((r) => r.due <= state.index);
  if (dueIdx >= 0) {
    const r = state.reinforcement[dueIdx];
    const rest = state.reinforcement.filter((_, i) => i !== dueIdx);
    if (!avoid.has(r.question.key)) {
      return { question: r.question, state: advance({ ...state, reinforcement: rest }, r.question), reasons: ['reinforcing a recent mistake'] };
    }
    state = { ...state, reinforcement: rest };
  }

  // 2. Weighted skill choice with controlled randomness.
  const pool = unlockedSkills(profile, state.scope);
  if (!pool.length) throw new Error('No skills available');
  const details = pool.map((id) => skillWeight(id, profile, state, now));
  const j = ADAPTIVE_CONFIG.jitter;
  const chosen = rng.weighted(details, (d) => d.weight * (1 - j / 2 + rng.next() * j));

  // 3. Generate a question targeted at weak facts within the skill.
  const difficulty = difficultyFor(profile, chosen.skillId, state, rng, now);
  const question = generateQuestion(chosen.skillId, {
    rng,
    difficulty,
    avoidKeys: avoid,
    factWeight: (k) => factWeight(profile.facts[k], now),
  });
  return { question, state: advance(state, question), reasons: chosen.reasons };
}

function advance(state: AdaptiveState, q: Question): AdaptiveState {
  return {
    ...state,
    index: state.index + 1,
    skillHistory: [...state.skillHistory, q.skillId],
    recentKeys: [...state.recentKeys, q.key].slice(-ADAPTIVE_CONFIG.noRepeatWindow * 2),
  };
}

/** Record the result and, after an error, schedule a related follow-up question. */
export function recordResult(state: AdaptiveState, question: Question, correct: boolean, rng: Rng): AdaptiveState {
  let next: AdaptiveState = { ...state, results: [...state.results, correct ? 1 : 0] };
  if (!correct && !question.reinforcement) {
    const avoid = new Set(next.recentKeys);
    const inScope = (q: Question) => !next.scope.length || next.scope.includes(q.skillId);
    // Prefer a related fact (8 × 7, 56 ÷ 7) that fits the mode's scope; else an easier item of the same skill.
    let variant: Question | null = null;
    for (let i = 0; i < 6 && !variant; i++) {
      const v = generateFamilyVariant(question, rng, avoid);
      if (!v) break;
      if (inScope(v)) variant = v;
    }
    variant ??= generateQuestion(question.skillId, { rng, difficulty: Math.max(0, question.difficulty - 0.3), avoidKeys: avoid });
    const due = next.index + rng.int(ADAPTIVE_CONFIG.reinforceDelayMin, ADAPTIVE_CONFIG.reinforceDelayMax) - 1;
    next = { ...next, reinforcement: [...next.reinforcement, { due, question: { ...variant, reinforcement: true } }] };
  }
  return next;
}

/** Explain current weights — used by the parent dashboard for transparency. */
export function explainWeights(profile: ChildProfile, now = Date.now()) {
  const state = createAdaptiveState();
  return unlockedSkills(profile)
    .map((id) => ({ ...skillWeight(id, profile, state, now), report: skillReport(profile.skills[id], profile.age, now) }))
    .sort((a, b) => b.weight - a.weight);
}
