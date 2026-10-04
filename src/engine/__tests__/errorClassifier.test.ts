import { describe, expect, it } from 'vitest';
import { classifyAttempt, type ClassifyInput } from '../errorClassifier';
import type { Question } from '../../domain/types';

const mul: Question = { id: 'q', skillId: 'mul_7', prompt: '7 × 8', answer: 56, answerText: '56', answerFormat: 'integer', operation: 'mul', operands: [7, 8], factKey: 'm:7x8', key: '7 × 8', difficulty: 0.5 };
const div: Question = { ...mul, skillId: 'div_facts', prompt: '56 ÷ 7', answer: 8, operation: 'div', operands: [56, 7] };
const add: Question = { ...mul, skillId: 'add_carry', prompt: '54 + 27', answer: 81, operation: 'add', operands: [54, 27], factKey: undefined };
const at = (q: Question, raw: string, extra: Partial<ClassifyInput> = {}) =>
  classifyAttempt({ question: q, raw, responseMs: 3000, timedOut: false, targetMs: 3000, ...extra });

describe('error classification', () => {
  it('correct answers have no error', () => {
    expect(at(mul, '56')).toEqual({ correct: true, tags: [] });
  });
  it('timeout and blank', () => {
    expect(at(mul, '', { timedOut: true }).type).toBe('timeout');
    expect(at(mul, '56', { timedOut: true }).type).toBe('timeout');
    expect(at(mul, '').type).toBe('blank');
  });
  it('unusually fast wrong answers', () => {
    expect(at(mul, '12', { responseMs: 200 }).type).toBe('unusually_fast_wrong_answer');
    expect(at(mul, '48', { responseMs: 200 }).tags).toContain('multiplication_fact_error');
  });
  it('multiplication fact errors (neighbouring facts)', () => {
    expect(at(mul, '48').type).toBe('multiplication_fact_error'); // 6×8
    expect(at(mul, '63').type).toBe('multiplication_fact_error'); // 7×9
  });
  it('division fact errors', () => {
    expect(at(div, '9').type).toBe('division_fact_error');
    expect(at(div, '7').type).toBe('division_fact_error');
  });
  it('place value errors', () => {
    expect(at(mul, '560').type).toBe('place_value_error');
    expect(at(mul, '65').type).toBe('place_value_error'); // transposed digits
    expect(at(add, '71').type).toBe('place_value_error'); // forgot to carry
  });
  it('near misses', () => {
    expect(at(add, '82').type).toBe('near_miss');
  });
  it('generic wrong answers', () => {
    expect(at(add, '40').type).toBe('wrong_answer');
  });
  it('repeated errors on the same fact family', () => {
    const fact = { attempts: 3, wrong: 2, wrongStreak: 1, lastWrong: 1, lastSeen: 1 };
    const r = at(mul, '54', { fact });
    expect(r.type).toBe('repeated_error');
    expect(r.tags).toContain('wrong_answer');
  });
  it('invalid input counts as wrong (not a crash)', () => {
    expect(at(mul, 'abc').correct).toBe(false);
  });
});
