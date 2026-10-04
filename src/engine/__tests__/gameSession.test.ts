import { describe, expect, it } from 'vitest';
import { advanceToNext, finishSession, modeConfig, startSession, submitAnswer, type SessionState } from '../gameSession';
import { createRng } from '../random';
import { childA, childB } from './helpers';
import type { ChildProfile } from '../../domain/types';
import { applyDiagnostic } from '../diagnostic';

function play(p: ChildProfile, s: SessionState, n: number, pick: (i: number, s: SessionState) => string, clock: { t: number }, rng = createRng(2)) {
  for (let i = 0; i < n && s.phase !== 'ended'; i++) {
    clock.t += 1500;
    const out = submitAnswer(s, p, pick(i, s), rng, clock.t)!;
    expect(out).not.toBeNull();
    p = out.profile;
    s = advanceToNext(out.session, p, rng, clock.t);
  }
  return { p, s };
}

describe('game session', () => {
  it('runs the full loop and updates the profile per answer', () => {
    const rng = createRng(1);
    const clock = { t: 0 };
    let p = childA();
    let s = startSession(p, modeConfig('adaptive'), rng, clock.t);
    expect(s.phase).toBe('question');
    expect(s.current).not.toBeNull();
    ({ p, s } = play(p, s, 10, (_i, s) => s.current!.answerText, clock, rng));
    expect(s.attempts).toHaveLength(10);
    expect(s.attempts.every((a) => a.correct)).toBe(true);
    expect(s.combo).toBe(10);
    expect(s.score).toBeGreaterThan(0);
    expect(p.totals.questions).toBe(10);
    const done = finishSession(s, p, clock.t)!;
    expect(done.summary.accuracy).toBe(1);
    expect(done.profile.totals.sessions).toBe(1);
    expect(done.profile.progression.xp).toBeGreaterThan(0);
    expect(done.summary.badgesEarned).toContain('first_session');
    expect(done.profile.progression.personalBests.adaptive?.bestScore).toBe(s.score);
  });

  it('ignores empty or invalid submissions (no penalty)', () => {
    const rng = createRng(1);
    const p = childA();
    const s = startSession(p, modeConfig('adaptive'), rng, 0);
    expect(submitAnswer(s, p, '', rng, 100)).toBeNull();
    expect(submitAnswer(s, p, '   ', rng, 100)).toBeNull();
    expect(submitAnswer(s, p, '1/0', rng, 100)).toBeNull();
    expect(submitAnswer(s, p, 'abc', rng, 100)).toBeNull();
  });

  it('records a timeout when the question times out empty', () => {
    const rng = createRng(1);
    const p = childA();
    const s = startSession(p, modeConfig('adaptive'), rng, 0);
    const out = submitAnswer(s, p, '', rng, 30_000, { timedOut: true })!;
    expect(out.feedback.correct).toBe(false);
    expect(out.feedback.errorType).toBe('timeout');
    expect(out.session.combo).toBe(0);
    expect(out.profile.recentErrors[0].errorType).toBe('timeout');
  });

  it('cannot answer twice (double submit)', () => {
    const rng = createRng(1);
    const p = childA();
    const s = startSession(p, modeConfig('adaptive'), rng, 0);
    const out = submitAnswer(s, p, s.current!.answerText, rng, 1000)!;
    expect(submitAnswer(out.session, out.profile, s.current!.answerText, rng, 1100)).toBeNull();
  });

  it('wrong answers reset the combo and score zero; very fast wrong answers are flagged', () => {
    const rng = createRng(1);
    const p = childB();
    let s = startSession(p, modeConfig('adaptive'), rng, 0);
    const a = submitAnswer(s, p, s.current!.answerText, rng, 2000)!;
    s = advanceToNext(a.session, a.profile, rng, 2000);
    const b = submitAnswer(s, a.profile, '999999', rng, 2100)!;
    expect(b.feedback.points).toBe(0);
    expect(b.session.combo).toBe(0);
    expect(b.feedback.errorType).toBe('unusually_fast_wrong_answer');
  });

  it('timed sessions end on expiry', () => {
    const rng = createRng(1);
    const p = childB();
    const s = startSession(p, modeConfig('quick60'), rng, 0);
    const out = submitAnswer(s, p, s.current!.answerText, rng, 61_000)!;
    expect(advanceToNext(out.session, out.profile, rng, 61_000).phase).toBe('ended');
  });

  it('daily challenge ends after a fixed number of questions', () => {
    const clock = { t: 0 };
    const p = childB();
    const s = startSession(p, modeConfig('daily'), createRng(3), 0);
    const r = play(p, s, 50, (_i, s) => s.current!.answerText, clock);
    expect(r.s.phase).toBe('ended');
    expect(r.s.attempts).toHaveLength(20);
  });

  it('empty sessions are discarded', () => {
    const p = childA();
    const s = startSession(p, modeConfig('adaptive'), createRng(1), 0);
    expect(finishSession(s, p, 1000)).toBeNull();
  });

  it('does not repeat a question back-to-back within a session', () => {
    const clock = { t: 0 };
    const p = childA();
    const s = startSession(p, modeConfig('tables', { table: 7 }), createRng(9), 0);
    const r = play(p, s, 40, (i, s) => (i % 3 === 0 ? '1' : s.current!.answerText), clock);
    const prompts = r.s.attempts.map((a) => a.prompt);
    for (let i = 1; i < prompts.length; i++) expect(prompts[i]).not.toBe(prompts[i - 1]);
  });
});

describe('diagnostic', () => {
  it('finishes in a bounded number of questions and builds a profile', () => {
    const clock = { t: 0 };
    let p = childA();
    let s = startSession(p, modeConfig('diagnostic'), createRng(5), 0);
    // A child who knows addition/subtraction but struggles with division.
    const r = play(p, s, 60, (_i, s) => (s.current!.operation === 'div' ? '0' : s.current!.answerText), clock);
    s = r.s;
    p = r.p;
    expect(s.phase).toBe('ended');
    expect(s.attempts.length).toBeGreaterThanOrEqual(12);
    expect(s.attempts.length).toBeLessThanOrEqual(36);
    const out = applyDiagnostic(p, s.diagnostic!, s.attempts, Date.now());
    expect(out.baseline.categoryAccuracy.addition).toBe(1);
    expect(out.baseline.categoryAccuracy.division).toBe(0);
    expect(out.profile.skills.div_facts.mastery).toBeLessThan(out.profile.skills.add_within_20.mastery);
    expect(out.baseline.focus.length).toBeGreaterThan(0);
    // Advanced skills are not probed for a grade-4 child who isn't (yet) strong enough.
    expect(s.attempts.some((a) => a.skillId === 'fractions')).toBe(false);
  });

  it('a 13-year-old is probed on advanced skills', () => {
    const clock = { t: 0 };
    const p = childB();
    const s = startSession(p, modeConfig('diagnostic'), createRng(6), 0);
    const r = play(p, s, 60, (_i, s) => s.current!.answerText, clock);
    expect(r.s.attempts.some((a) => a.skillId === 'integers' || a.skillId === 'decimals')).toBe(true);
  });
});
