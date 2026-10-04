import { describe, expect, it } from 'vitest';
import { getSkill, SKILLS, TIMES_TABLE_SKILLS } from '../../domain/skills';
import type { ChildProfile, SkillId } from '../../domain/types';
import {
  challengeBias, createAdaptiveState, difficultyFor, isUnlocked, planFocus, recordResult, selectNextQuestion, unlockedSkills,
  type AdaptiveState,
} from '../adaptiveEngine';
import { recordFactAttempt, recordSkillAttempt, targetMsFor } from '../masteryEngine';
import { createRng } from '../random';
import { childA, childB, train } from './helpers';

const NOW = 1_700_000_000_000;

function masterAll(p: ChildProfile, ids: SkillId[]): ChildProfile {
  for (const id of ids) p = train(p, id, 25, { acc: 1, ms: 500 + targetMsFor(id, p.age) * 0.3, ts: NOW });
  return p;
}

describe('accuracy controller', () => {
  it('needs a few answers before acting', () => {
    expect(challengeBias([1, 1, 1])).toBe(0);
  });
  it('pushes harder when accuracy is above 95% and easier below 80%', () => {
    expect(challengeBias([1, 1, 1, 1, 1, 1, 1, 1, 1, 1])).toBe(1);
    expect(challengeBias([1, 0, 1, 0, 1, 0, 1, 0, 1, 0])).toBeLessThan(0);
    expect(challengeBias([1, 1, 1, 1, 1, 1, 1, 1, 1, 0])).toBe(0); // 90% is in band
  });
  it('difficulty rises with positive bias', () => {
    const p = childB();
    const rngA = createRng(1);
    const rngB = createRng(1);
    const easy = { ...createAdaptiveState(), results: [1, 0, 1, 0, 1, 0, 1, 0] as (0 | 1)[] };
    const hard = { ...createAdaptiveState(), results: [1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[] };
    expect(difficultyFor(p, 'mul_7', hard, rngB, NOW)).toBeGreaterThan(difficultyFor(p, 'mul_7', easy, rngA, NOW));
  });
});

describe('unlocking: grade is a baseline, performance overrides', () => {
  it('grade 4 starts without advanced skills; grade 7 has them', () => {
    expect(isUnlocked(getSkill('fractions'), childA())).toBe(false);
    expect(isUnlocked(getSkill('percentages'), childA())).toBe(false);
    expect(isUnlocked(getSkill('fractions'), childB())).toBe(true);
  });
  it('a strong grade-4 child unlocks skills above grade', () => {
    const p = masterAll(childA(), ['mul_mixed', 'div_facts']);
    expect(isUnlocked(getSkill('fractions'), p)).toBe(true);
  });
  it('a grade-7 child with weak prerequisites is held back', () => {
    const p = train(childB(), 'div_facts', 10, { acc: 0.3, ms: 9000 });
    expect(p.skills.div_facts.mastery).toBeLessThan(0.4);
    expect(isUnlocked(getSkill('percentages'), p)).toBe(false);
  });
});

function simulate(p: ChildProfile, n: number, seed: number, answer?: (skillId: SkillId) => boolean) {
  const rng = createRng(seed);
  let state: AdaptiveState = createAdaptiveState([], planFocus(p, [], NOW));
  const counts: Record<string, number> = {};
  const keys: string[] = [];
  for (let i = 0; i < n; i++) {
    const sel = selectNextQuestion(p, state, rng, NOW);
    state = sel.state;
    counts[sel.question.skillId] = (counts[sel.question.skillId] ?? 0) + 1;
    keys.push(sel.question.key);
    if (answer) {
      const correct = answer(sel.question.skillId);
      const s = recordSkillAttempt(p.skills[sel.question.skillId], { correct, responseMs: 2000, ts: NOW }, targetMsFor(sel.question.skillId, p.age));
      p = { ...p, skills: { ...p.skills, [s.skillId]: s } };
      if (sel.question.factKey) p = { ...p, facts: { ...p.facts, [sel.question.factKey]: recordFactAttempt(p.facts[sel.question.factKey], correct, NOW) } };
      state = recordResult(state, sel.question, correct, rng);
    }
  }
  return { counts, keys, state, profile: p };
}

describe('adaptive selection', () => {
  it('weak skills appear more often than mastered ones', () => {
    let p = masterAll(childA(), TIMES_TABLE_SKILLS.filter((id) => id !== 'mul_7'));
    p = train(p, 'mul_7', 12, { acc: 0.5, ms: 7000, ts: NOW });
    const { counts } = simulate(p, 600, 11);
    const tableCounts = TIMES_TABLE_SKILLS.map((id) => counts[id] ?? 0);
    expect(counts.mul_7).toBe(Math.max(...tableCounts));
    expect(counts.mul_7).toBeGreaterThan(3 * (counts.mul_5 ?? 0));
  });

  it('mastered skills still return via spaced retrieval', () => {
    const p = masterAll(childB(), SKILLS.map((s) => s.id).filter((id) => id !== 'fractions'));
    const { counts } = simulate(p, 600, 12);
    const masteredShown = Object.entries(counts).filter(([id]) => id !== 'fractions').reduce((a, [, c]) => a + c, 0);
    expect(counts.fractions).toBeGreaterThan(masteredShown * 0.2);
    expect(masteredShown).toBeGreaterThan(0);
  });

  it('does not repeat the exact same question within the window', () => {
    const p = childB();
    const rng = createRng(4);
    let state = createAdaptiveState(['mul_mixed']);
    const keys: string[] = [];
    for (let i = 0; i < 200; i++) {
      const sel = selectNextQuestion(p, state, rng, NOW);
      state = sel.state;
      keys.push(sel.question.key);
    }
    for (let i = 0; i < keys.length; i++) {
      expect(keys.slice(Math.max(0, i - 15), i)).not.toContain(keys[i]);
    }
  });

  it('balances the session (no skill hogs consecutive slots)', () => {
    const { keys, state } = simulate(childB(), 60, 21);
    expect(keys.length).toBe(60);
    let maxRun = 1;
    let run = 1;
    for (let i = 1; i < state.skillHistory.length; i++) {
      run = state.skillHistory[i] === state.skillHistory[i - 1] ? run + 1 : 1;
      maxRun = Math.max(maxRun, run);
    }
    expect(maxRun).toBeLessThanOrEqual(3);
  });

  it('schedules a fact-family follow-up after an error', () => {
    const p = childA();
    const rng = createRng(8);
    let state = createAdaptiveState(['mul_7']);
    const first = selectNextQuestion(p, state, rng, NOW);
    state = recordResult(first.state, first.question, false, rng);
    expect(state.reinforcement).toHaveLength(1);
    const follow: string[] = [];
    for (let i = 0; i < 4; i++) {
      const s = selectNextQuestion(p, state, rng, NOW);
      state = recordResult(s.state, s.question, true, rng);
      if (s.question.reinforcement) follow.push(s.question.prompt);
    }
    expect(follow).toHaveLength(1);
    expect(follow[0]).not.toBe(first.question.prompt);
    expect(state.reinforcement).toHaveLength(0);
  });

  it('two children receive different learning paths', () => {
    const a = simulate(childA(), 80, 30);
    const b = simulate(childB(), 80, 30);
    const advanced = (c: Record<string, number>) => Object.entries(c).filter(([id]) => getSkill(id).category === 'advanced').reduce((s, [, n]) => s + n, 0);
    expect(advanced(a.counts)).toBe(0);
    expect(unlockedSkills(childB()).length).toBeGreaterThan(unlockedSkills(childA()).length);
    expect(Object.keys(a.counts).sort()).not.toEqual(Object.keys(b.counts).sort());
  });

  it('keeps a learner who is weak at multiplication in the 80–95% band', () => {
    const ability = (id: SkillId) => (getSkill(id).category === 'multiplication' ? 0.55 : 0.95);
    let total = 0;
    for (const seed of [1, 2, 3]) {
      const rng = createRng(seed * 7);
      const { state } = simulate(childA(), 200, seed, (id) => rng.next() < ability(id));
      const tail = state.results.slice(-100);
      total += tail.reduce<number>((s, r) => s + r, 0) / tail.length;
    }
    const acc = total / 3;
    expect(acc).toBeGreaterThanOrEqual(0.78);
    expect(acc).toBeLessThanOrEqual(0.95);
  });

  it('does not collapse for a learner who finds most skills hard', () => {
    const ability = (id: SkillId) => Math.max(0.35, 1 - getSkill(id).tier * 0.75);
    const rng = createRng(99);
    const { state } = simulate(childB(), 300, 31, (id) => rng.next() < ability(id));
    const tail = state.results.slice(-150);
    expect(tail.reduce<number>((s, r) => s + r, 0) / tail.length).toBeGreaterThan(0.62);
  });
});

describe('unlocking needs evidence', () => {
  it('assumed priors (no attempts) do not unlock above-grade skills', () => {
    const p = childA();
    for (const id of ['mul_mixed', 'div_facts', 'mul_2', 'mul_5', 'mul_10']) {
      p.skills[id] = { ...p.skills[id], prior: 0.8, mastery: 0.8 };
    }
    expect(isUnlocked(getSkill('fractions'), p)).toBe(false);
    expect(isUnlocked(getSkill('mul_11'), p)).toBe(false);
    expect(unlockedSkills(p).filter((id) => getSkill(id).grade > p.grade)).toEqual([]);
  });
});
