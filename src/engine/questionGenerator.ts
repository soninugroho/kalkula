import { getSkill, type GeneratorSpec } from '../domain/skills';
import type { AnswerFormat, Operation, Question, SkillId } from '../domain/types';
import { uid, type Rng } from './random';

// Question generation. Each skill's `gen.kind` maps to a pure generator that
// receives a difficulty in [0,1] (from the adaptive engine) and an RNG.

export interface GenContext {
  rng: Rng;
  /** 0 = easiest variant of this skill, 1 = hardest. */
  difficulty: number;
  /** Relative weight for a fact family (higher = more likely). Used to target weak facts. */
  factWeight?: (factKey: string) => number;
  /** Surface keys to avoid (recently shown). */
  avoidKeys?: ReadonlySet<string>;
}

interface Draft {
  prompt: string;
  subPrompt?: string;
  answer: number;
  answerText?: string;
  note?: string;
  answerFormat?: AnswerFormat;
  tolerance?: number;
  operation: Operation;
  operands: number[];
  factKey?: string;
  /** Within-skill difficulty 0..1 of this particular item. */
  local: number;
}

type Generator = (ctx: GenContext, spec: GeneratorSpec) => Draft;

// ---------- formatting helpers ----------

export function fmtNum(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  const s = Number.isInteger(rounded) ? String(Math.abs(rounded)) : String(Math.abs(rounded));
  return rounded < 0 ? `−${s}` : s;
}

/** Parenthesise negatives inside expressions: 8 − (−3). */
const p = (n: number) => (n < 0 ? `(${fmtNum(n)})` : fmtNum(n));

export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function fracText(num: number, den: number): string {
  const g = gcd(num, den);
  const n = num / g;
  const d = den / g;
  return d === 1 ? fmtNum(n) : `${fmtNum(n)}/${d}`;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * clamp01(t));

export const mulFactKey = (a: number, b: number) => `m:${Math.min(a, b)}x${Math.max(a, b)}`;
export const addFactKey = (a: number, b: number) => `a:${Math.min(a, b)}+${Math.max(a, b)}`;

/** Pick a multiplier for table n, favouring weak facts and (with difficulty) harder ones. */
function pickFactor(ctx: GenContext, n: number, lo: number, hi: number): number {
  const options: number[] = [];
  for (let i = lo; i <= hi; i++) options.push(i);
  const hard = new Set([6, 7, 8, 9, 12]);
  return ctx.rng.weighted(options, (m) => {
    let w = 1;
    if (hard.has(m)) w += ctx.difficulty * 1.5;
    if (m <= 2 || m === 10) w *= 1 - ctx.difficulty * 0.6;
    if (ctx.factWeight) w *= ctx.factWeight(mulFactKey(n, m));
    return w;
  });
}

// ---------- generators ----------

const GENERATORS: Record<GeneratorSpec['kind'], Generator> = {
  add_within_20: ({ rng, difficulty: d, factWeight }) => {
    // Low difficulty: sums ≤ 10. High: crossing ten (e.g. 8 + 7).
    const cross = rng.chance(0.2 + d * 0.7);
    let a: number, b: number;
    const pickPair = () => {
      if (cross) {
        a = rng.int(2, 9);
        b = rng.int(Math.max(11 - a, 2), 9);
      } else {
        a = rng.int(1, 9);
        b = rng.int(1, Math.max(1, 10 - a));
      }
      return [a!, b!] as const;
    };
    let [x, y] = pickPair();
    if (factWeight) {
      // Light resample toward weak facts.
      for (let i = 0; i < 3 && rng.next() > Math.min(1, factWeight(addFactKey(x, y)) / 3); i++) [x, y] = pickPair();
    }
    return { prompt: `${x} + ${y}`, answer: x + y, operation: 'add', operands: [x, y], factKey: addFactKey(x, y), local: x + y > 10 ? 0.6 : 0.2 };
  },
  add_within_100: ({ rng, difficulty: d }) => {
    const cross = rng.chance(0.3 + d * 0.6);
    const b = rng.int(2, 9);
    let a: number;
    do {
      a = rng.int(11, 89);
    } while (cross !== (a % 10) + b >= 10 || a + b > 100);
    return { prompt: `${a} + ${b}`, answer: a + b, operation: 'add', operands: [a, b], local: cross ? 0.6 : 0.3 };
  },
  add_2digit: ({ rng, difficulty: d }) => {
    const ta = rng.int(1, lerp(4, 8, d));
    const tb = rng.int(1, 9 - ta);
    const oa = rng.int(0, 9);
    const ob = rng.int(0, 9 - oa);
    const a = ta * 10 + oa;
    const b = tb * 10 + ob;
    return { prompt: `${a} + ${b}`, answer: a + b, operation: 'add', operands: [a, b], local: (a + b) / 100 };
  },
  add_carry: ({ rng, difficulty: d }) => {
    const big = rng.chance(d * 0.6); // allow sums over 100
    let a: number, b: number;
    do {
      a = rng.int(12, big ? 89 : 79);
      b = rng.int(12, big ? 89 : 89 - a + 10);
    } while ((a % 10) + (b % 10) < 10 || (!big && a + b > 99));
    return { prompt: `${a} + ${b}`, answer: a + b, operation: 'add', operands: [a, b], local: big ? 0.8 : 0.5 };
  },
  add_3digit: ({ rng, difficulty: d }) => {
    const a = rng.int(101, 899);
    const b = d < 0.4 ? rng.int(11, 99) : rng.int(101, 999 - a);
    return { prompt: `${a} + ${b}`, answer: a + b, operation: 'add', operands: [a, b], local: b > 99 ? 0.8 : 0.4 };
  },
  add_mental: ({ rng, difficulty: d }) => {
    // Compensation & friendly-number strategies.
    const style = rng.int(0, d < 0.5 ? 1 : 3);
    let a: number, b: number;
    if (style === 0) {
      a = rng.pick([19, 29, 39, 49, 59, 99]);
      b = rng.int(12, 68);
    } else if (style === 1) {
      a = rng.int(1, 9) * 10 + 5;
      b = rng.int(1, 8) * 10 + 5;
    } else if (style === 2) {
      a = rng.pick([198, 199, 298, 299, 399, 499, 598]);
      b = rng.int(23, 287);
    } else {
      a = rng.int(1, 9) * 25;
      b = rng.int(1, 15) * 25;
    }
    if (rng.chance(0.5)) [a, b] = [b, a];
    return { prompt: `${a} + ${b}`, answer: a + b, operation: 'add', operands: [a, b], local: style / 3 };
  },
  sub_within_20: ({ rng, difficulty: d }) => {
    const cross = rng.chance(0.2 + d * 0.7);
    let a: number, b: number;
    if (cross) {
      a = rng.int(11, 18);
      b = rng.int(a - 9, 9);
      if (b <= a % 10) b = Math.min(9, (a % 10) + 1);
    } else {
      a = rng.int(3, 19);
      b = rng.int(1, a % 10 === 0 ? Math.min(a - 1, 9) : Math.max(1, Math.min(a % 10, a - 1)));
    }
    const c = a - b;
    return { prompt: `${a} − ${b}`, answer: c, operation: 'sub', operands: [a, b], factKey: b <= 10 && c <= 10 ? addFactKey(b, c) : undefined, local: cross ? 0.6 : 0.2 };
  },
  sub_within_100: ({ rng, difficulty: d }) => {
    const cross = rng.chance(0.3 + d * 0.6);
    const b = rng.int(2, 9);
    let a: number;
    do {
      a = rng.int(21, 99);
    } while (cross !== a % 10 < b);
    return { prompt: `${a} − ${b}`, answer: a - b, operation: 'sub', operands: [a, b], local: cross ? 0.6 : 0.3 };
  },
  sub_2digit: ({ rng }) => {
    const ta = rng.int(3, 9);
    const tb = rng.int(1, ta - 1);
    const oa = rng.int(1, 9);
    const ob = rng.int(0, oa);
    const a = ta * 10 + oa;
    const b = tb * 10 + ob;
    return { prompt: `${a} − ${b}`, answer: a - b, operation: 'sub', operands: [a, b], local: 0.4 };
  },
  sub_borrow: ({ rng, difficulty: d }) => {
    let a: number, b: number;
    do {
      a = rng.int(d < 0.5 ? 31 : 41, d < 0.5 ? 99 : 199);
      b = rng.int(12, Math.min(a - 2, 98));
    } while (a % 10 >= b % 10);
    return { prompt: `${a} − ${b}`, answer: a - b, operation: 'sub', operands: [a, b], local: a > 99 ? 0.8 : 0.5 };
  },
  sub_3digit: ({ rng, difficulty: d }) => {
    const a = rng.int(201, 999);
    const b = d < 0.4 ? rng.int(11, 99) : rng.int(101, a - 1);
    return { prompt: `${a} − ${b}`, answer: a - b, operation: 'sub', operands: [a, b], local: b > 99 ? 0.8 : 0.4 };
  },
  sub_mental: ({ rng, difficulty: d }) => {
    const style = rng.int(0, d < 0.5 ? 1 : 2);
    let a: number, b: number;
    if (style === 0) {
      a = rng.int(120, 480);
      b = rng.pick([9, 19, 29, 49, 99]);
    } else if (style === 1) {
      a = rng.pick([100, 200, 300, 500]);
      b = rng.int(12, a - 11);
    } else {
      a = 1000;
      b = rng.int(105, 895);
    }
    return { prompt: `${a} − ${b}`, answer: a - b, operation: 'sub', operands: [a, b], local: style / 2 };
  },
  mul_table: (ctx, spec) => {
    const n = (spec as { n: number }).n;
    const m = pickFactor(ctx, n, ctx.difficulty < 0.5 ? 1 : 2, ctx.difficulty < 0.5 ? 10 : 12);
    const [a, b] = ctx.rng.chance(0.5) ? [n, m] : [m, n];
    return { prompt: `${a} × ${b}`, answer: a * b, operation: 'mul', operands: [a, b], factKey: mulFactKey(a, b), local: m > 10 || [6, 7, 8, 9].includes(m) ? 0.7 : 0.3 };
  },
  mul_mixed: (ctx) => {
    const hi = ctx.difficulty < 0.5 ? 9 : 12;
    const n = ctx.rng.int(3, hi);
    const m = pickFactor(ctx, n, 3, hi);
    return { prompt: `${n} × ${m}`, answer: n * m, operation: 'mul', operands: [n, m], factKey: mulFactKey(n, m), local: (n + m) / (2 * hi) };
  },
  mul_2d_by_1d: ({ rng, difficulty: d }) => {
    const a = rng.int(11, d < 0.5 ? 49 : 99);
    const b = rng.int(d < 0.5 ? 2 : 3, 9);
    return { prompt: `${a} × ${b}`, answer: a * b, operation: 'mul', operands: [a, b], local: (a * b) / 891 };
  },
  div_facts: (ctx) => {
    const hi = ctx.difficulty < 0.5 ? 10 : 12;
    const divisor = ctx.rng.int(2, hi); // never 0
    const quotient = pickFactor(ctx, divisor, 1, hi);
    const dividend = divisor * quotient;
    return { prompt: `${dividend} ÷ ${divisor}`, answer: quotient, operation: 'div', operands: [dividend, divisor], factKey: mulFactKey(divisor, quotient), local: dividend / 144 };
  },
  div_exact: ({ rng, difficulty: d }) => {
    const divisor = rng.int(2, 9);
    const quotient = rng.int(11, d < 0.5 ? 30 : 99);
    return { prompt: `${divisor * quotient} ÷ ${divisor}`, answer: quotient, operation: 'div', operands: [divisor * quotient, divisor], local: quotient / 99 };
  },
  div_mixed: ({ rng }) => {
    const style = rng.int(0, 2);
    let divisor: number, quotient: number;
    if (style === 0) {
      divisor = rng.int(11, 15);
      quotient = rng.int(2, 12);
    } else if (style === 1) {
      divisor = rng.int(3, 9);
      quotient = rng.int(21, 125);
    } else {
      divisor = rng.pick([10, 100]);
      quotient = rng.int(3, 99);
    }
    return { prompt: `${divisor * quotient} ÷ ${divisor}`, answer: quotient, operation: 'div', operands: [divisor * quotient, divisor], local: style === 2 ? 0.3 : 0.7 };
  },
  integers: ({ rng, difficulty: d }) => {
    const style = rng.int(0, d < 0.5 ? 1 : 3);
    const a = rng.int(-15, 15) || -4;
    const b = rng.int(-12, 12) || 7;
    if (style === 0) return { prompt: `${fmtNum(a)} + ${p(b)}`, answer: a + b, answerFormat: 'signed', operation: 'add', operands: [a, b], local: 0.3 };
    if (style === 1) return { prompt: `${fmtNum(a)} − ${p(b)}`, answer: a - b, answerFormat: 'signed', operation: 'sub', operands: [a, b], local: 0.5 };
    const x = rng.int(-9, 9) || -3;
    const y = rng.int(-9, 9) || 6;
    if (style === 2) return { prompt: `${fmtNum(x)} × ${p(y)}`, answer: x * y, answerFormat: 'signed', operation: 'mul', operands: [x, y], local: 0.6 };
    return { prompt: `${fmtNum(x * y)} ÷ ${p(y)}`, answer: x, answerFormat: 'signed', operation: 'div', operands: [x * y, y], local: 0.7 };
  },
  fractions: ({ rng, difficulty: d }) => {
    const style = rng.int(0, d < 0.4 ? 1 : 2);
    if (style === 0) {
      // Fraction of an amount: 3/4 of 20
      const den = rng.pick([2, 3, 4, 5, 6, 8, 10]);
      let num = rng.int(1, den - 1);
      while (gcd(num, den) !== 1) num = rng.int(1, den - 1); // simplest form: 3/4, not 6/8
      const whole = den * rng.int(2, 12);
      return { prompt: `${num}/${den} of ${whole}`, answer: (num * whole) / den, operation: 'mul', operands: [num, den, whole], local: num > 1 ? 0.5 : 0.2 };
    }
    if (style === 1) {
      const den = rng.int(3, 12);
      const a = rng.int(1, den - 2);
      const b = rng.int(1, den - a);
      return { prompt: `${a}/${den} + ${b}/${den}`, answer: (a + b) / den, answerText: fracText(a + b, den), answerFormat: 'fraction', operation: 'add', operands: [a, den, b, den], local: 0.4 };
    }
    // Different denominators where one divides the other: 1/2 + 1/4
    const d1 = rng.pick([2, 3, 4, 5]);
    const d2 = d1 * rng.pick([2, 3]);
    const a = rng.int(1, d1 - 1);
    const b = rng.int(1, d2 - 1);
    const sub = rng.chance(0.4) && a / d1 > b / d2;
    const num = sub ? a * (d2 / d1) - b : a * (d2 / d1) + b;
    return { prompt: `${a}/${d1} ${sub ? '−' : '+'} ${b}/${d2}`, answer: num / d2, answerText: fracText(num, d2), answerFormat: 'fraction', operation: sub ? 'sub' : 'add', operands: [a, d1, b, d2], local: 0.85 };
  },
  decimals: ({ rng, difficulty: d }) => {
    const style = rng.int(0, d < 0.5 ? 1 : 3);
    if (style === 0) {
      const a = rng.int(1, 9);
      const b = rng.int(1, 9);
      return { prompt: `0.${a} + 0.${b}`, answer: (a + b) / 10, answerFormat: 'decimal', operation: 'add', operands: [a / 10, b / 10], local: 0.2 };
    }
    if (style === 1) {
      const a = rng.int(15, 95); // tenths
      const b = rng.int(5, a - 1);
      return { prompt: `${fmtNum(a / 10)} − ${fmtNum(b / 10)}`, answer: (a - b) / 10, answerFormat: 'decimal', operation: 'sub', operands: [a / 10, b / 10], local: 0.5 };
    }
    if (style === 2) {
      const a = rng.int(2, 25); // tenths
      const b = rng.int(2, 9);
      return { prompt: `${fmtNum(a / 10)} × ${b}`, answer: (a * b) / 10, answerFormat: 'decimal', operation: 'mul', operands: [a / 10, b], local: 0.7 };
    }
    const a = rng.int(101, 999); // hundredths
    const b = rng.int(11, 99);
    return { prompt: `${fmtNum(a / 100)} + ${fmtNum(b / 100)}`, answer: (a + b) / 100, answerFormat: 'decimal', operation: 'add', operands: [a / 100, b / 100], local: 0.8 };
  },
  percentages: ({ rng, difficulty: d }) => {
    const easy = [10, 50, 25];
    const hard = [5, 15, 20, 75, 30, 40];
    const pct = d < 0.4 || rng.chance(0.3) ? rng.pick(easy) : rng.pick(hard);
    // Choose a base that gives an integer answer.
    const step = 100 / gcd(pct, 100);
    const base = step * rng.int(1, Math.max(2, Math.floor(400 / step)));
    return { prompt: `${pct}% of ${base}`, answer: (pct * base) / 100, operation: 'mul', operands: [pct, base], local: easy.includes(pct) ? 0.3 : 0.75 };
  },
  ratios: ({ rng, difficulty: d }) => {
    const a = rng.int(1, 6);
    let b = rng.int(2, 9);
    if (b === a) b++;
    if (d < 0.5 || rng.chance(0.4)) {
      const k = rng.int(2, 9);
      return { prompt: `${a} : ${b} = ${a * k} : ?`, answer: b * k, operation: 'mul', operands: [a, b, k], local: 0.4 };
    }
    const k = rng.int(2, 12);
    const total = (a + b) * k;
    return { prompt: `Share ${total} in ${a} : ${b}`, subPrompt: 'larger share?', answer: Math.max(a, b) * k, operation: 'mixed', operands: [total, a, b], local: 0.8 };
  },
  order_of_operations: ({ rng, difficulty: d }) => {
    const style = rng.int(0, d < 0.5 ? 1 : 3);
    const a = rng.int(2, 9);
    const b = rng.int(2, 9);
    const c = rng.int(2, 9);
    if (style === 0) return { prompt: `${a} + ${b} × ${c}`, answer: a + b * c, operation: 'mixed', operands: [a, b, c], local: 0.3 };
    if (style === 1) return { prompt: `(${a} + ${b}) × ${c}`, answer: (a + b) * c, operation: 'mixed', operands: [a, b, c], local: 0.4 };
    if (style === 2) {
      const big = b * c + rng.int(1, 20);
      return { prompt: `${big} − ${b * c} ÷ ${c}`, answer: big - b, operation: 'mixed', operands: [big, b * c, c], local: 0.7 };
    }
    const e = rng.int(2, 6);
    return { prompt: `${a} × ${b} − ${c} × ${e}`, answer: a * b - c * e, answerFormat: 'signed', operation: 'mixed', operands: [a, b, c, e], local: 0.8 };
  },
  estimation: ({ rng, difficulty: d }) => {
    // Tolerance always admits the classic "round then compute" estimate,
    // and otherwise anything within 10% (capped at 25%).
    const tol = (exact: number, rounded: number) =>
      Math.round(Math.min(exact * 0.25, Math.max(exact * 0.1, Math.abs(rounded - exact))));
    const noteFor = (expr: string, rounded: number, exact: number) =>
      Math.abs(rounded - exact) <= tol(exact, rounded) ? `${expr} = ${rounded} is a good estimate (exact ${exact})` : `Exact answer: ${exact}`;
    if (d < 0.5 || rng.chance(0.5)) {
      const a = rng.int(110, 890);
      const b = rng.int(110, 890);
      const exact = a + b;
      const est = Math.round(a / 100) * 100 + Math.round(b / 100) * 100;
      return { prompt: `≈ ${a} + ${b}`, subPrompt: 'estimate — get close', answer: exact, note: noteFor(`${Math.round(a / 100) * 100} + ${Math.round(b / 100) * 100}`, est, exact), tolerance: tol(exact, est), operation: 'add', operands: [a, b], local: 0.4 };
    }
    const a = rng.int(18, 98);
    const b = rng.int(11, 49);
    const exact = a * b;
    const ra = Math.round(a / 10) * 10;
    const rb = Math.round(b / 10) * 10;
    return { prompt: `≈ ${a} × ${b}`, subPrompt: 'estimate — get close', answer: exact, note: noteFor(`${ra} × ${rb}`, ra * rb, exact), tolerance: tol(exact, ra * rb), operation: 'mul', operands: [a, b], local: 0.8 };
  },
};

function defaultFormat(answer: number): AnswerFormat {
  if (!Number.isInteger(answer)) return 'decimal';
  return answer < 0 ? 'signed' : 'integer';
}

function finalize(skillId: SkillId, draft: Draft, reinforcement = false): Question {
  const skill = getSkill(skillId);
  const answer = Math.round(draft.answer * 1e9) / 1e9;
  const prompt = draft.subPrompt ? `${draft.prompt} | ${draft.subPrompt}` : draft.prompt;
  return {
    id: uid('q'),
    skillId,
    prompt: draft.prompt,
    subPrompt: draft.subPrompt,
    answer,
    answerText: draft.answerText ?? fmtNum(answer),
    note: draft.note,
    answerFormat: draft.answerFormat ?? defaultFormat(answer),
    tolerance: draft.tolerance,
    operation: draft.operation,
    operands: draft.operands,
    factKey: draft.factKey,
    key: prompt,
    difficulty: clamp01(skill.tier * 0.75 + clamp01(draft.local) * 0.25),
    reinforcement,
  };
}

/** Generate a question for a skill, avoiding recently shown surface forms. */
export function generateQuestion(skillId: SkillId, ctx: GenContext): Question {
  const skill = getSkill(skillId);
  const gen = GENERATORS[skill.gen.kind];
  if (!gen) throw new Error(`No generator for ${skill.gen.kind}`);
  let draft = gen(ctx, skill.gen);
  for (let i = 0; i < 25 && ctx.avoidKeys?.has(draft.subPrompt ? `${draft.prompt} | ${draft.subPrompt}` : draft.prompt); i++) {
    draft = gen(ctx, skill.gen);
  }
  return finalize(skillId, draft);
}

/**
 * Build a related-but-different question from the same fact family, used to
 * reinforce after an error: 7 × 8 → 8 × 7, 56 ÷ 7, 56 ÷ 8; 7 + 8 → 15 − 8 …
 */
export function generateFamilyVariant(original: Question, rng: Rng, avoidKeys?: ReadonlySet<string>): Question | null {
  const fk = original.factKey;
  if (!fk) return null;
  const candidates: { skillId: SkillId; draft: Draft }[] = [];
  const m = /^m:(\d+)x(\d+)$/.exec(fk);
  const s = /^a:(\d+)\+(\d+)$/.exec(fk);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const prod = a * b;
    const mulSkill = original.operation === 'mul' ? original.skillId : `mul_${Math.min(Math.max(a, 2), 12)}`;
    candidates.push({ skillId: mulSkill, draft: { prompt: `${a} × ${b}`, answer: prod, operation: 'mul', operands: [a, b], factKey: fk, local: 0.5 } });
    candidates.push({ skillId: mulSkill, draft: { prompt: `${b} × ${a}`, answer: prod, operation: 'mul', operands: [b, a], factKey: fk, local: 0.5 } });
    if (a > 0) candidates.push({ skillId: 'div_facts', draft: { prompt: `${prod} ÷ ${a}`, answer: b, operation: 'div', operands: [prod, a], factKey: fk, local: 0.5 } });
    if (b > 0 && a !== b) candidates.push({ skillId: 'div_facts', draft: { prompt: `${prod} ÷ ${b}`, answer: a, operation: 'div', operands: [prod, b], factKey: fk, local: 0.5 } });
  } else if (s) {
    const a = Number(s[1]);
    const b = Number(s[2]);
    const sum = a + b;
    candidates.push({ skillId: 'add_within_20', draft: { prompt: `${a} + ${b}`, answer: sum, operation: 'add', operands: [a, b], factKey: fk, local: 0.5 } });
    candidates.push({ skillId: 'add_within_20', draft: { prompt: `${b} + ${a}`, answer: sum, operation: 'add', operands: [b, a], factKey: fk, local: 0.5 } });
    candidates.push({ skillId: 'sub_within_20', draft: { prompt: `${sum} − ${a}`, answer: b, operation: 'sub', operands: [sum, a], factKey: fk, local: 0.5 } });
    if (a !== b) candidates.push({ skillId: 'sub_within_20', draft: { prompt: `${sum} − ${b}`, answer: a, operation: 'sub', operands: [sum, b], factKey: fk, local: 0.5 } });
  } else {
    return null;
  }
  const fresh = candidates.filter((c) => c.draft.prompt !== original.prompt && !avoidKeys?.has(c.draft.prompt));
  const pool = fresh.length ? fresh : candidates.filter((c) => c.draft.prompt !== original.prompt);
  if (!pool.length) return null;
  const pick = rng.pick(pool);
  return finalize(pick.skillId, pick.draft, true);
}
