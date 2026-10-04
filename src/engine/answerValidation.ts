import type { Question } from '../domain/types';

export type ParsedAnswer =
  | { kind: 'empty' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'ok'; value: number };

const MAX_LEN = 12;

/**
 * Parse raw input into a number. Accepts integers, negatives (- or −),
 * decimals (".5", "3.25") and simple fractions ("3/4", "-6/8").
 */
export function parseAnswer(raw: string): ParsedAnswer {
  const s = raw.replace(/−/g, '-').replace(/,/g, '.').replace(/\s+/g, '');
  if (s === '') return { kind: 'empty' };
  if (s.length > MAX_LEN) return { kind: 'invalid', reason: 'too long' };

  const frac = /^(-?)(\d+)\/(\d+)$/.exec(s);
  if (frac) {
    const den = Number(frac[3]);
    if (den === 0) return { kind: 'invalid', reason: 'division by zero' };
    const v = Number(frac[2]) / den;
    return { kind: 'ok', value: frac[1] ? -v : v };
  }
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) {
    const v = Number(s);
    if (!Number.isFinite(v)) return { kind: 'invalid', reason: 'not a number' };
    return { kind: 'ok', value: v };
  }
  return { kind: 'invalid', reason: 'not a number' };
}

const EPS = 1e-6;

export function isCorrect(question: Question, value: number): boolean {
  const tol = question.tolerance ?? 0;
  return Math.abs(value - question.answer) <= tol + EPS;
}

export type ValidationResult =
  | { status: 'empty' }
  | { status: 'invalid'; reason: string }
  | { status: 'checked'; correct: boolean; value: number };

export function validateAnswer(question: Question, raw: string): ValidationResult {
  const parsed = parseAnswer(raw);
  if (parsed.kind === 'empty') return { status: 'empty' };
  if (parsed.kind === 'invalid') return { status: 'invalid', reason: parsed.reason };
  return { status: 'checked', correct: isCorrect(question, parsed.value), value: parsed.value };
}

/** Characters allowed for a question's answer format — used by the keypad/keyboard filter. */
export function allowedChars(question: Pick<Question, 'answerFormat'>): string {
  switch (question.answerFormat) {
    case 'signed':
      return '0123456789-';
    case 'decimal':
      return '0123456789.-';
    case 'fraction':
      return '0123456789/-';
    default:
      return '0123456789';
  }
}
