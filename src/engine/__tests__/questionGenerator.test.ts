import { describe, expect, it } from 'vitest';
import { SKILLS } from '../../domain/skills';
import { generateFamilyVariant, generateQuestion } from '../questionGenerator';
import { createRng } from '../random';
import { evalSimple } from './helpers';
import { parseAnswer, isCorrect } from '../answerValidation';

describe('question generation', () => {
  it.each(SKILLS.map((s) => s.id))('%s produces valid questions across difficulties', (skillId) => {
    const rng = createRng(42);
    for (let i = 0; i < 300; i++) {
      const q = generateQuestion(skillId, { rng, difficulty: (i % 11) / 10 });
      expect(q.skillId).toBe(skillId);
      expect(Number.isFinite(q.answer)).toBe(true);
      expect(q.prompt.length).toBeGreaterThan(0);
      expect(q.difficulty).toBeGreaterThanOrEqual(0);
      expect(q.difficulty).toBeLessThanOrEqual(1);
      if (q.answerFormat === 'integer') {
        expect(Number.isInteger(q.answer)).toBe(true);
        expect(q.answer).toBeGreaterThanOrEqual(0);
      }
      // Independent check of arithmetic for simple binary prompts.
      const expected = evalSimple(q.prompt);
      if (expected !== null && q.tolerance === undefined) expect(q.answer).toBeCloseTo(expected, 9);
      // The canonical answer text must itself validate as correct.
      const parsed = parseAnswer(q.answerText);
      expect(parsed.kind).toBe('ok');
      if (parsed.kind === 'ok') expect(isCorrect(q, parsed.value)).toBe(true);
    }
  });

  it('never divides by zero and division is always exact', () => {
    const rng = createRng(7);
    for (const id of ['div_facts', 'div_exact', 'div_mixed', 'integers']) {
      for (let i = 0; i < 500; i++) {
        const q = generateQuestion(id, { rng, difficulty: rng.next() });
        if (q.operation !== 'div') continue;
        const [dividend, divisor] = q.operands;
        expect(divisor).not.toBe(0);
        expect(Number.isInteger(dividend / divisor)).toBe(true);
        expect(q.answer).toBe(dividend / divisor);
      }
    }
  });

  it('is deterministic for a given seed', () => {
    const a = generateQuestion('mul_mixed', { rng: createRng(99), difficulty: 0.5 });
    const b = generateQuestion('mul_mixed', { rng: createRng(99), difficulty: 0.5 });
    expect(a.key).toBe(b.key);
  });

  it('avoids recently shown questions', () => {
    const rng = createRng(1);
    const avoid = new Set<string>();
    for (let i = 0; i < 15; i++) {
      const q = generateQuestion('mul_mixed', { rng, difficulty: 0.8, avoidKeys: avoid });
      expect(avoid.has(q.key)).toBe(false);
      avoid.add(q.key);
    }
  });

  it('targets weak facts when a factWeight is supplied', () => {
    const rng = createRng(3);
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const q = generateQuestion('mul_7', { rng, difficulty: 0.7, factWeight: (k) => (k === 'm:7x8' ? 25 : 1) });
      if (q.factKey === 'm:7x8') hits++;
    }
    expect(hits / 400).toBeGreaterThan(0.4); // vs ~1/11 uniformly
  });

  it('builds fact-family variants (7×8 → 8×7, 56÷7, 56÷8)', () => {
    const rng = createRng(5);
    const orig = { ...generateQuestion('mul_7', { rng, difficulty: 0.5 }), prompt: '7 × 8', key: '7 × 8', answer: 56, operands: [7, 8], factKey: 'm:7x8', operation: 'mul' as const };
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const v = generateFamilyVariant(orig, rng)!;
      expect(v).not.toBeNull();
      expect(v.prompt).not.toBe('7 × 8');
      expect(v.reinforcement).toBe(true);
      expect(v.factKey).toBe('m:7x8');
      expect(evalSimple(v.prompt)).toBe(v.answer);
      seen.add(v.prompt);
    }
    expect([...seen].sort()).toEqual(['56 ÷ 7', '56 ÷ 8', '8 × 7']);
  });

  it('returns null variant for questions without a fact family', () => {
    const q = generateQuestion('add_3digit', { rng: createRng(1), difficulty: 0.5 });
    expect(generateFamilyVariant(q, createRng(1))).toBeNull();
  });
});
