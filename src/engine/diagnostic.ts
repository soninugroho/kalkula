import { SESSION_CONFIG } from '../domain/config';
import { getSkill } from '../domain/skills';
import type { AttemptRecord, ChildProfile, DiagnosticBaseline, Question, SkillCategory, SkillId } from '../domain/types';
import { computeMastery, median, targetMsFor } from './masteryEngine';
import { generateQuestion } from './questionGenerator';
import type { Rng } from './random';

// Warm-up Quest (diagnostic). Each category is a ladder of rungs; we start a
// little below the child's grade, climb while they succeed, step down once if
// the first rung fails. Ladders are interleaved so it feels like a mixed game,
// not a test. ~25–36 questions, 3–5 minutes.

export interface Ladder {
  category: SkillCategory;
  rungs: SkillId[][];
}

export const LADDERS: Ladder[] = [
  { category: 'addition', rungs: [['add_within_20'], ['add_within_100', 'add_2digit'], ['add_carry'], ['add_3digit'], ['add_mental']] },
  { category: 'subtraction', rungs: [['sub_within_20'], ['sub_within_100', 'sub_2digit'], ['sub_borrow'], ['sub_3digit'], ['sub_mental']] },
  { category: 'multiplication', rungs: [['mul_2', 'mul_5', 'mul_10'], ['mul_3', 'mul_4'], ['mul_6', 'mul_7', 'mul_8', 'mul_9', 'mul_mixed'], ['mul_11', 'mul_12'], ['mul_2d_by_1d']] },
  { category: 'division', rungs: [['div_facts'], ['div_exact'], ['div_mixed']] },
  { category: 'advanced', rungs: [['integers', 'decimals'], ['fractions', 'percentages', 'estimation'], ['ratios', 'order_of_operations']] },
];

interface LadderState {
  category: SkillCategory;
  rungs: SkillId[][];
  rung: number;
  results: boolean[];
  passed: number; // highest passed rung, −1 = none
  failed: number; // lowest failed rung, Infinity = none
  wentDown: boolean;
  done: boolean;
  active: boolean;
}

export interface DiagnosticState {
  ladders: LadderState[];
  turn: number;
  asked: number;
  pending: { ladder: number } | null;
  recentKeys: string[];
}

function startRung(rungs: SkillId[][], grade: number): number {
  let r = 0;
  rungs.forEach((skills, i) => {
    if (skills.every((id) => getSkill(id).grade <= grade - 2)) r = i;
  });
  return r;
}

export function createDiagnostic(profile: ChildProfile): DiagnosticState {
  return {
    ladders: LADDERS.map((l) => ({
      category: l.category,
      rungs: l.rungs,
      rung: startRung(l.rungs, profile.grade),
      results: [],
      passed: -1,
      failed: Infinity,
      wentDown: false,
      done: false,
      // Advanced skills join only from grade 5, or later if the child shows strength.
      active: l.category !== 'advanced' || profile.grade >= 5,
    })),
    turn: 0,
    asked: 0,
    pending: null,
    recentKeys: [],
  };
}

export function diagnosticDone(d: DiagnosticState): boolean {
  return d.asked >= SESSION_CONFIG.diagnosticMaxQuestions || d.ladders.every((l) => !l.active || l.done);
}

export function nextDiagnosticQuestion(d: DiagnosticState, rng: Rng): { question: Question; state: DiagnosticState } | null {
  if (diagnosticDone(d)) return null;
  const n = d.ladders.length;
  for (let k = 0; k < n; k++) {
    const i = (d.turn + k) % n;
    const l = d.ladders[i];
    if (!l.active || l.done) continue;
    const skillId = rng.pick(l.rungs[l.rung]);
    const difficulty = 0.35 + 0.1 * l.results.length;
    const question = generateQuestion(skillId, { rng, difficulty, avoidKeys: new Set(d.recentKeys) });
    return {
      question,
      state: { ...d, turn: i + 1, asked: d.asked + 1, pending: { ladder: i }, recentKeys: [...d.recentKeys, question.key].slice(-20) },
    };
  }
  return null;
}

export function recordDiagnosticResult(d: DiagnosticState, correct: boolean): DiagnosticState {
  if (!d.pending) return d;
  const ladders = d.ladders.map((l) => ({ ...l, results: [...l.results] }));
  const l = ladders[d.pending.ladder];
  l.results.push(correct);
  const r = l.results;
  const right = r.filter(Boolean).length;
  // Three probes per rung (2 of 3 to pass); stop early after two misses to avoid frustration.
  const decided = r.length === 2 && right === 0 ? 'fail' : r.length >= 3 ? (right >= 2 ? 'pass' : 'fail') : null;
  if (decided === 'pass') {
    l.passed = Math.max(l.passed, l.rung);
    if (l.rung + 1 < l.rungs.length && l.rung + 1 < l.failed) l.rung++;
    else l.done = true;
    l.results = [];
  } else if (decided === 'fail') {
    l.failed = Math.min(l.failed, l.rung);
    if (!l.wentDown && l.passed < 0 && l.rung > 0) {
      l.rung--;
      l.wentDown = true;
    } else l.done = true;
    l.results = [];
  }
  // A strong younger child unlocks a short advanced probe.
  const mul = ladders.find((x) => x.category === 'multiplication');
  const adv = ladders.find((x) => x.category === 'advanced');
  if (adv && !adv.active && mul && mul.passed >= 3) adv.active = true;
  return { ...d, ladders, pending: null };
}

export interface DiagnosticOutcome {
  profile: ChildProfile;
  baseline: DiagnosticBaseline;
}

/** Turn ladder results into skill priors and a baseline snapshot. */
export function applyDiagnostic(profile: ChildProfile, d: DiagnosticState, attempts: AttemptRecord[], now: number): DiagnosticOutcome {
  const skills = { ...profile.skills };
  const setPrior = (id: SkillId, prior: number) => {
    const s = skills[id];
    if (!s) return;
    const next = { ...s, prior };
    const { mastery, confidence } = computeMastery(next, targetMsFor(id, profile.age));
    skills[id] = { ...next, mastery, confidence, baselineMastery: mastery };
  };

  for (const l of d.ladders) {
    if (!l.active) {
      // Not probed: keep grade priors but nudge down — evidence needed first.
      l.rungs.flat().forEach((id) => setPrior(id, Math.min(skills[id].prior, 0.2)));
      continue;
    }
    l.rungs.forEach((rung, i) => {
      let prior: number | null = null;
      if (i <= l.passed) prior = i < l.passed - 1 ? 0.8 : 0.7;
      else if (i === l.failed) prior = 0.3;
      else if (i > l.failed) prior = 0.15;
      else if (i > l.passed) prior = 0.35; // between passed and failed / unprobed above
      for (const id of rung) setPrior(id, prior ?? skills[id].prior);
    });
  }

  const categoryAccuracy: DiagnosticBaseline['categoryAccuracy'] = {};
  const categoryMedianMs: DiagnosticBaseline['categoryMedianMs'] = {};
  for (const l of d.ladders) {
    const atts = attempts.filter((a) => getSkill(a.skillId).category === l.category);
    if (!atts.length) continue;
    categoryAccuracy[l.category] = atts.filter((a) => a.correct).length / atts.length;
    const times = atts.filter((a) => a.correct).map((a) => a.responseMs);
    if (times.length) categoryMedianMs[l.category] = median(times);
  }

  const focus = Object.values(skills)
    .filter((s) => s.attempts > 0 || s.prior >= 0.3)
    .filter((s) => s.mastery < 0.75)
    .filter((s) => {
      const sk = getSkill(s.skillId);
      return sk.prereqs.every((p) => (skills[p]?.mastery ?? 0) >= 0.5);
    })
    .sort((a, b) => a.mastery - b.mastery || getSkill(a.skillId).tier - getSkill(b.skillId).tier)
    .slice(0, 4)
    .map((s) => s.skillId);

  const baseline: DiagnosticBaseline = { completedAt: now, categoryAccuracy, categoryMedianMs, focus };
  return { profile: { ...profile, skills, baseline, updatedAt: now }, baseline };
}
