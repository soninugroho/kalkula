import { ERROR_CONFIG } from '../domain/config';
import type { ErrorType, FactStats, Question } from '../domain/types';
import { parseAnswer } from './answerValidation';

export interface ClassifyInput {
  question: Question;
  raw: string;
  responseMs: number;
  timedOut: boolean;
  /** Target response time for this skill (ms), already age-adjusted. */
  targetMs: number;
  /** Stats for the question's fact family before this attempt, if any. */
  fact?: FactStats;
}

export interface Classification {
  correct: boolean;
  /** Primary error type (undefined when correct). */
  type?: ErrorType;
  /** All applicable error types, primary first. */
  tags: ErrorType[];
}

const isPow10Ratio = (a: number, b: number) => {
  if (a === 0 || b === 0) return false;
  const r = a / b;
  return [10, 100, 1000, 0.1, 0.01, 0.001].some((k) => Math.abs(r - k) < 1e-9);
};

const digitsTransposed = (a: number, b: number) => {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return false;
  const sa = String(Math.abs(a));
  const sb = String(Math.abs(b));
  return sa.length === sb.length && sa.length >= 2 && [...sa].sort().join('') === [...sb].sort().join('');
};

/** Off by exactly a single power of ten (e.g. forgot to carry: 54 + 27 = 71). */
const offByPow10 = (a: number, b: number) => {
  const d = Math.abs(a - b);
  return d === 10 || d === 100 || d === 1000;
};

/**
 * Classify an attempt. Primary-type precedence:
 * timeout → blank → unusually fast wrong → repeated → specific pattern → near miss → wrong.
 */
export function classifyAttempt(input: ClassifyInput): Classification {
  const { question, raw, responseMs, timedOut, targetMs, fact } = input;
  const parsed = parseAnswer(raw);

  if (timedOut) return { correct: false, type: 'timeout', tags: ['timeout'] };
  if (parsed.kind === 'empty') return { correct: false, type: 'blank', tags: ['blank'] };

  const tol = question.tolerance ?? 0;
  if (parsed.kind === 'ok' && Math.abs(parsed.value - question.answer) <= tol + 1e-6) {
    return { correct: true, tags: [] };
  }

  const tags: ErrorType[] = [];
  const fastLimit = Math.max(ERROR_CONFIG.fastWrongMinMs, targetMs * ERROR_CONFIG.fastWrongRatio);
  if (responseMs < fastLimit) tags.push('unusually_fast_wrong_answer');
  if (fact && fact.wrongStreak + 1 >= ERROR_CONFIG.repeatedThreshold) tags.push('repeated_error');

  if (parsed.kind === 'ok') {
    const v = parsed.value;
    const ans = question.answer;
    const [x, y] = question.operands;

    if (isPow10Ratio(v, ans) || digitsTransposed(v, ans) || ((question.operation === 'add' || question.operation === 'sub') && offByPow10(v, ans))) {
      tags.push('place_value_error');
    }
    if (question.operation === 'mul' && question.factKey && Number.isInteger(v) && v > 0) {
      // A product from a neighbouring fact, e.g. 7 × 8 → 48 (6 × 8) or 63 (7 × 9).
      const neighbour = [x, y].some((f) => f !== 0 && v % f === 0 && Math.abs(v / f - (f === x ? y : x)) <= 2);
      if (neighbour) tags.push('multiplication_fact_error');
    }
    if (question.operation === 'div' && question.factKey && Number.isInteger(v)) {
      if (Math.abs(v - ans) <= 2) tags.push('division_fact_error');
    }
    const nearLimit = Math.max(ERROR_CONFIG.nearMissAbs, Math.abs(ans) * ERROR_CONFIG.nearMissRel);
    if (Math.abs(v - ans) <= nearLimit + tol && !tags.includes('multiplication_fact_error') && !tags.includes('division_fact_error')) {
      tags.push('near_miss');
    }
  }
  tags.push('wrong_answer');

  const precedence: ErrorType[] = [
    'unusually_fast_wrong_answer',
    'repeated_error',
    'multiplication_fact_error',
    'division_fact_error',
    'place_value_error',
    'near_miss',
    'wrong_answer',
  ];
  const type = precedence.find((t) => tags.includes(t)) ?? 'wrong_answer';
  const ordered = [type, ...tags.filter((t) => t !== type)];
  return { correct: false, type, tags: ordered };
}

export const ERROR_LABELS: Record<ErrorType, string> = {
  wrong_answer: 'Wrong answer',
  near_miss: 'Near miss',
  multiplication_fact_error: 'Times-table mix-up',
  division_fact_error: 'Division fact mix-up',
  place_value_error: 'Place value / carrying slip',
  timeout: 'Ran out of time',
  blank: 'Skipped',
  unusually_fast_wrong_answer: 'Rushed (very fast, wrong)',
  repeated_error: 'Repeated mistake',
};
