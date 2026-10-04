import type { SkillCategory, SkillId } from './types';

// Skill taxonomy. To add a skill: append an entry here and register a
// generator in engine/questionGenerator.ts under the same `gen.kind`.

export type GeneratorSpec =
  | { kind: 'add_within_20' | 'add_within_100' | 'add_2digit' | 'add_carry' | 'add_3digit' | 'add_mental' }
  | { kind: 'sub_within_20' | 'sub_within_100' | 'sub_2digit' | 'sub_borrow' | 'sub_3digit' | 'sub_mental' }
  | { kind: 'mul_table'; n: number }
  | { kind: 'mul_mixed' | 'mul_2d_by_1d' }
  | { kind: 'div_facts' | 'div_exact' | 'div_mixed' }
  | { kind: 'fractions' | 'decimals' | 'percentages' | 'ratios' | 'integers' | 'order_of_operations' | 'estimation' };

export interface SkillDef {
  id: SkillId;
  category: SkillCategory;
  label: string;
  /** Grade at which the skill is typically introduced — baseline only. */
  grade: number;
  prereqs: SkillId[];
  /** Target response time (ms) for automatic recall, for a ~13-year-old. */
  targetMs: number;
  /** Intrinsic difficulty 0..1, used for scoring and ordering. */
  tier: number;
  gen: GeneratorSpec;
}

const table = (n: number, grade: number, tier: number, targetMs: number): SkillDef => ({
  id: `mul_${n}`,
  category: 'multiplication',
  label: `×${n} table`,
  grade,
  prereqs: n <= 5 || n === 10 ? ['add_within_20'] : ['mul_2', 'mul_5', 'mul_10'],
  targetMs,
  tier,
  gen: { kind: 'mul_table', n },
});

export const SKILLS: SkillDef[] = [
  // Addition
  { id: 'add_within_20', category: 'addition', label: 'Addition within 20', grade: 1, prereqs: [], targetMs: 2000, tier: 0.05, gen: { kind: 'add_within_20' } },
  { id: 'add_within_100', category: 'addition', label: 'Addition within 100', grade: 2, prereqs: ['add_within_20'], targetMs: 3500, tier: 0.15, gen: { kind: 'add_within_100' } },
  { id: 'add_2digit', category: 'addition', label: 'Two-digit addition', grade: 2, prereqs: ['add_within_20'], targetMs: 4500, tier: 0.25, gen: { kind: 'add_2digit' } },
  { id: 'add_carry', category: 'addition', label: 'Addition with carrying', grade: 3, prereqs: ['add_within_100', 'add_2digit'], targetMs: 5500, tier: 0.35, gen: { kind: 'add_carry' } },
  { id: 'add_3digit', category: 'addition', label: 'Three-digit addition', grade: 3, prereqs: ['add_carry'], targetMs: 8000, tier: 0.5, gen: { kind: 'add_3digit' } },
  { id: 'add_mental', category: 'addition', label: 'Mental addition strategies', grade: 4, prereqs: ['add_carry'], targetMs: 7000, tier: 0.55, gen: { kind: 'add_mental' } },

  // Subtraction
  { id: 'sub_within_20', category: 'subtraction', label: 'Subtraction within 20', grade: 1, prereqs: [], targetMs: 2200, tier: 0.08, gen: { kind: 'sub_within_20' } },
  { id: 'sub_within_100', category: 'subtraction', label: 'Subtraction within 100', grade: 2, prereqs: ['sub_within_20'], targetMs: 3800, tier: 0.18, gen: { kind: 'sub_within_100' } },
  { id: 'sub_2digit', category: 'subtraction', label: 'Two-digit subtraction', grade: 2, prereqs: ['sub_within_20'], targetMs: 4800, tier: 0.28, gen: { kind: 'sub_2digit' } },
  { id: 'sub_borrow', category: 'subtraction', label: 'Subtraction with borrowing', grade: 3, prereqs: ['sub_within_100', 'sub_2digit'], targetMs: 6000, tier: 0.4, gen: { kind: 'sub_borrow' } },
  { id: 'sub_3digit', category: 'subtraction', label: 'Three-digit subtraction', grade: 3, prereqs: ['sub_borrow'], targetMs: 9000, tier: 0.55, gen: { kind: 'sub_3digit' } },
  { id: 'sub_mental', category: 'subtraction', label: 'Mental subtraction strategies', grade: 4, prereqs: ['sub_borrow'], targetMs: 7500, tier: 0.58, gen: { kind: 'sub_mental' } },

  // Multiplication
  table(2, 2, 0.12, 2000),
  table(3, 3, 0.22, 2500),
  table(4, 3, 0.25, 2500),
  table(5, 2, 0.15, 2000),
  table(6, 3, 0.38, 2800),
  table(7, 3, 0.42, 2800),
  table(8, 3, 0.42, 2800),
  table(9, 3, 0.4, 2800),
  table(10, 2, 0.1, 1800),
  table(11, 5, 0.3, 2500),
  table(12, 5, 0.45, 3000),
  { id: 'mul_mixed', category: 'multiplication', label: 'Mixed times tables', grade: 4, prereqs: ['mul_3', 'mul_4', 'mul_6'], targetMs: 3000, tier: 0.45, gen: { kind: 'mul_mixed' } },
  { id: 'mul_2d_by_1d', category: 'multiplication', label: 'Two-digit × one-digit', grade: 5, prereqs: ['mul_mixed', 'add_carry'], targetMs: 8000, tier: 0.6, gen: { kind: 'mul_2d_by_1d' } },

  // Division
  { id: 'div_facts', category: 'division', label: 'Division facts', grade: 3, prereqs: ['mul_2', 'mul_5', 'mul_10'], targetMs: 3200, tier: 0.45, gen: { kind: 'div_facts' } },
  { id: 'div_exact', category: 'division', label: 'Exact division', grade: 5, prereqs: ['div_facts'], targetMs: 8000, tier: 0.62, gen: { kind: 'div_exact' } },
  { id: 'div_mixed', category: 'division', label: 'Mixed division', grade: 6, prereqs: ['div_exact', 'mul_12'], targetMs: 9000, tier: 0.7, gen: { kind: 'div_mixed' } },

  // Advanced
  { id: 'integers', category: 'advanced', label: 'Integers (negatives)', grade: 6, prereqs: ['sub_within_100'], targetMs: 4500, tier: 0.55, gen: { kind: 'integers' } },
  { id: 'fractions', category: 'advanced', label: 'Fractions', grade: 5, prereqs: ['mul_mixed', 'div_facts'], targetMs: 9000, tier: 0.78, gen: { kind: 'fractions' } },
  { id: 'decimals', category: 'advanced', label: 'Decimals', grade: 5, prereqs: ['add_carry', 'sub_borrow', 'mul_mixed'], targetMs: 7000, tier: 0.7, gen: { kind: 'decimals' } },
  { id: 'percentages', category: 'advanced', label: 'Percentages', grade: 6, prereqs: ['div_facts', 'mul_mixed'], targetMs: 8000, tier: 0.75, gen: { kind: 'percentages' } },
  { id: 'ratios', category: 'advanced', label: 'Ratios', grade: 6, prereqs: ['div_facts', 'mul_mixed'], targetMs: 8500, tier: 0.76, gen: { kind: 'ratios' } },
  { id: 'order_of_operations', category: 'advanced', label: 'Order of operations', grade: 6, prereqs: ['mul_mixed', 'add_within_100'], targetMs: 8000, tier: 0.7, gen: { kind: 'order_of_operations' } },
  { id: 'estimation', category: 'advanced', label: 'Estimation', grade: 5, prereqs: ['add_3digit', 'mul_mixed'], targetMs: 9000, tier: 0.65, gen: { kind: 'estimation' } },
];

export const SKILL_MAP: Record<SkillId, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s]));

export const CATEGORIES: { id: SkillCategory; label: string; icon: string }[] = [
  { id: 'addition', label: 'Addition', icon: '+' },
  { id: 'subtraction', label: 'Subtraction', icon: '−' },
  { id: 'multiplication', label: 'Multiplication', icon: '×' },
  { id: 'division', label: 'Division', icon: '÷' },
  { id: 'advanced', label: 'Advanced', icon: '%' },
];

export function getSkill(id: SkillId): SkillDef {
  const s = SKILL_MAP[id];
  if (!s) throw new Error(`Unknown skill: ${id}`);
  return s;
}

export const TIMES_TABLE_SKILLS = SKILLS.filter((s) => s.gen.kind === 'mul_table').map((s) => s.id);
