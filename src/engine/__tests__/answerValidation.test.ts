import { describe, expect, it } from 'vitest';
import { allowedChars, parseAnswer, validateAnswer } from '../answerValidation';
import type { Question } from '../../domain/types';

const q = (answer: number, extra: Partial<Question> = {}): Question => ({
  id: 'q', skillId: 'mul_7', prompt: 'x', answer, answerText: String(answer), answerFormat: 'integer',
  operation: 'mul', operands: [], key: 'x', difficulty: 0.5, ...extra,
});

describe('answer validation', () => {
  it('treats empty and whitespace as empty', () => {
    expect(parseAnswer('')).toEqual({ kind: 'empty' });
    expect(parseAnswer('   ')).toEqual({ kind: 'empty' });
    expect(validateAnswer(q(56), '').status).toBe('empty');
  });

  it('rejects invalid input', () => {
    for (const bad of ['abc', '5-', '--5', '1.2.3', '5/', '/5', '12a', '1/2/3']) {
      expect(parseAnswer(bad).kind).toBe('invalid');
    }
    expect(parseAnswer('1234567890123').kind).toBe('invalid');
  });

  it('rejects division by zero in fractional input', () => {
    expect(parseAnswer('3/0')).toEqual({ kind: 'invalid', reason: 'division by zero' });
  });

  it('parses integers, negatives (incl. unicode minus), decimals, fractions', () => {
    expect(parseAnswer('56')).toEqual({ kind: 'ok', value: 56 });
    expect(parseAnswer('-5')).toEqual({ kind: 'ok', value: -5 });
    expect(parseAnswer('−5')).toEqual({ kind: 'ok', value: -5 });
    expect(parseAnswer('.5')).toEqual({ kind: 'ok', value: 0.5 });
    expect(parseAnswer('3,5')).toEqual({ kind: 'ok', value: 3.5 });
    expect(parseAnswer('3/4')).toEqual({ kind: 'ok', value: 0.75 });
    expect(parseAnswer('-6/8')).toEqual({ kind: 'ok', value: -0.75 });
  });

  it('checks correctness exactly, with float safety and equivalent forms', () => {
    expect(validateAnswer(q(56), '56')).toMatchObject({ status: 'checked', correct: true });
    expect(validateAnswer(q(56), '056')).toMatchObject({ correct: true });
    expect(validateAnswer(q(56), '56.0')).toMatchObject({ correct: true });
    expect(validateAnswer(q(56), '57')).toMatchObject({ correct: false });
    expect(validateAnswer(q(0.3, { answerFormat: 'decimal' }), '0.3')).toMatchObject({ correct: true });
    expect(validateAnswer(q(0.75, { answerFormat: 'fraction' }), '6/8')).toMatchObject({ correct: true });
    expect(validateAnswer(q(0.75, { answerFormat: 'fraction' }), '0.75')).toMatchObject({ correct: true });
  });

  it('honours tolerance for estimation', () => {
    const est = q(1029, { tolerance: 103 });
    expect(validateAnswer(est, '1000')).toMatchObject({ correct: true });
    expect(validateAnswer(est, '900')).toMatchObject({ correct: false });
  });

  it('exposes allowed keypad characters per format', () => {
    expect(allowedChars({ answerFormat: 'integer' })).not.toContain('-');
    expect(allowedChars({ answerFormat: 'signed' })).toContain('-');
    expect(allowedChars({ answerFormat: 'fraction' })).toContain('/');
    expect(allowedChars({ answerFormat: 'decimal' })).toContain('.');
  });
});
