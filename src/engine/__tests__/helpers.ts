import type { ChildProfile, SkillId } from '../../domain/types';
import { createProfile } from '../profile';
import { recordSkillAttempt, targetMsFor } from '../masteryEngine';

export const childA = () => createProfile({ name: 'A', age: 8, grade: 4, color: '#4f46e5' }, 1_700_000_000_000);
export const childB = () => createProfile({ name: 'B', age: 13, grade: 7, color: '#0d9488' }, 1_700_000_000_000);

/** Feed synthetic attempts into a skill. */
export function train(p: ChildProfile, skillId: SkillId, n: number, opts: { acc: number; ms?: number; ts?: number }): ChildProfile {
  let s = p.skills[skillId];
  const target = targetMsFor(skillId, p.age);
  for (let i = 0; i < n; i++) {
    const correct = Math.floor((i + 1) * opts.acc + 1e-9) > Math.floor(i * opts.acc + 1e-9);
    s = recordSkillAttempt(s, { correct, responseMs: opts.ms ?? target * 0.8, ts: opts.ts ?? 1_700_000_000_000, errorType: correct ? undefined : 'wrong_answer' }, target);
  }
  return { ...p, skills: { ...p.skills, [skillId]: s } };
}

/** Independent evaluator for simple "a op b" prompts. */
export function evalSimple(prompt: string): number | null {
  const num = '(−?\\d+(?:\\.\\d+)?)';
  const m = new RegExp(`^${num} ([+−×÷]) \\(?${num}\\)?$`).exec(prompt);
  if (!m) return null;
  const a = Number(m[1].replace('−', '-'));
  const b = Number(m[3].replace('−', '-'));
  switch (m[2]) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    default: return a / b;
  }
}
