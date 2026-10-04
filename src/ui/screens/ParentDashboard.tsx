import { useState } from 'react';
import { CATEGORIES, getSkill, SKILLS } from '../../domain/skills';
import type { ChildProfile } from '../../domain/types';
import { isUnlocked } from '../../engine/adaptiveEngine';
import { ERROR_LABELS } from '../../engine/errorClassifier';
import { skillReport } from '../../engine/masteryEngine';
import { levelInfo, liveStreak, localDay } from '../../engine/progressionEngine';
import { categorySnapshots, growthHighlights, recommend, strongestAndWeakest, weakFacts } from '../../engine/recommendations';
import { useAppStore } from '../../store/useAppStore';
import { ParentGate } from './ParentGate';
import { Avatar, Button, Card, fmtMinutes, fmtPct, fmtSec, MasteryBar, Stat, TopBar } from '../components/ui';

// One dashboard for all children, side by side — but each child is only
// compared with their own baseline, never ranked against the other.

export function ParentDashboard() {
  const { profiles, go } = useAppStore();
  const [changingPin, setChangingPin] = useState(false);
  if (changingPin) return <ParentGate mode="change" onCancel={() => setChangingPin(false)} onDone={() => setChangingPin(false)} />;
  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <TopBar
        onBack={() => go({ name: 'profiles' })}
        title="Parent dashboard"
        right={
          <div className="flex gap-2">
            <Button variant="secondary" className="!px-3 !py-2 text-sm" onClick={() => go({ name: 'setup' })}>+ Add player</Button>
            <Button variant="secondary" className="!px-3 !py-2 text-sm" onClick={() => setChangingPin(true)}>Change PIN</Button>
          </div>
        }
      />
      {profiles.length === 0 && <Card>No players yet.</Card>}
      <div className={`grid gap-5 ${profiles.length > 1 ? 'xl:grid-cols-2' : ''}`}>
        {profiles.map((p) => <ChildPanel key={p.id} profile={p} />)}
      </div>
      <p className="mx-auto mt-6 max-w-2xl text-center text-xs text-ink-soft">
        Each child follows their own path. Numbers here compare a child with their own starting point and skill targets — not with each other.
      </p>
    </div>
  );
}

function ChildPanel({ profile: p }: { profile: ChildProfile }) {
  const [showAll, setShowAll] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { removeProfile, selectProfile, startDiagnostic } = useAppStore();
  const now = Date.now();
  const recs = recommend(p, now, 3);
  const cats = categorySnapshots(p);
  const { strongest, weakest } = strongestAndWeakest(p, now);
  const growth = growthHighlights(p);
  const facts = weakFacts(p).slice(0, 6);
  const recent = p.sessions.slice(0, 20);
  const recentAcc = recent.length ? recent.reduce((a, s) => a + s.correct, 0) / Math.max(1, recent.reduce((a, s) => a + s.questions, 0)) : null;
  const correctTimes = Object.values(p.skills).flatMap((s) => s.recent.filter((r) => r.c === 1).map((r) => r.t));
  const avgMs = correctTimes.length ? correctTimes.reduce((a, b) => a + b, 0) / correctTimes.length : null;
  const pb = p.progression.personalBests.adaptive;
  const practised = SKILLS.filter((s) => p.skills[s.id].attempts > 0 || isUnlocked(s, p));

  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex items-center gap-4 border-b border-line p-5" style={{ background: `linear-gradient(90deg, ${p.color}14, transparent)` }}>
        <Avatar name={p.name} color={p.color} size={56} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-extrabold">{p.name}</div>
          <div className="text-sm text-ink-soft">Age {p.age} · Grade {p.grade} · Level {levelInfo(p.progression.xp).level}</div>
        </div>
        <Button variant="secondary" className="!px-3 !py-2 text-sm" onClick={() => selectProfile(p.id)}>Open</Button>
      </div>

      <div className="space-y-5 p-5">
        {!p.baseline && <div className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Warm-up quest not completed yet — recommendations will sharpen once it’s done.</div>}

        {/* The key question */}
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-ink-soft">What to practise next — and why</h3>
          <div className="space-y-2">
            {recs.length === 0 && <div className="text-sm text-ink-soft">Not enough data yet.</div>}
            {recs.map((r, i) => (
              <div key={r.skillId} className={`rounded-2xl border p-3 ${i === 0 ? 'border-brand/30 bg-brand/5' : 'border-line bg-white'}`}>
                <div className="flex items-center gap-2">
                  {i === 0 && <span className="rounded-md bg-brand px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Focus</span>}
                  <span className="font-bold">{r.title}</span>
                  <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-ink-soft">{KIND_LABEL[r.kind]}</span>
                </div>
                <p className="mt-1 text-sm text-ink-soft">{r.reason}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Accuracy (recent)" value={fmtPct(recentAcc)} sub={p.baseline ? `start: ${fmtPct(avgOf(Object.values(p.baseline.categoryAccuracy)))}` : undefined} />
          <Stat label="Avg response" value={fmtSec(avgMs)} sub="correct answers" />
          <Stat label="Practice time" value={fmtMinutes(p.totals.practiceMs)} sub={`${p.totals.sessions} sessions`} />
          <Stat label="Streak" value={`${liveStreak(p.progression.streak, localDay(now))} d`} sub={`best ${p.progression.streak.best} d`} />
          <Stat label="Personal best" value={pb?.bestScore ?? '—'} sub={pb ? `combo ${pb.bestCombo}` : 'adaptive mode'} />
          <Stat label="Questions" value={p.totals.questions} sub={`${p.totals.correct} correct`} />
        </section>

        {growth.length > 0 && (
          <section className="rounded-2xl bg-emerald-50 p-3 text-sm">
            {growth.map((g) => <div key={g}>📈 {g}</div>)}
          </section>
        )}

        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-ink-soft">Mastery by area</h3>
          <div className="space-y-2">
            {cats.filter((c) => c.attempts > 0).map((c) => (
              <div key={c.category} className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm">
                <div>
                  <div className="font-semibold">{c.label}</div>
                  <div className="tabular text-xs text-ink-soft">{fmtPct(c.accuracy)} · {fmtSec(c.medianMs)}</div>
                </div>
                <MasteryBar value={c.mastery} baseline={null} />
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-ink-soft">Strongest</h3>
            <SkillList items={strongest.map((r) => ({ id: r.skillId, mastery: r.mastery, sub: `${fmtPct(r.recentAccuracy)} · ${fmtSec(r.medianMs)}` }))} />
          </div>
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-ink-soft">Needs work</h3>
            <SkillList items={weakest.map((r) => ({ id: r.skillId, mastery: r.mastery, sub: `${fmtPct(r.recentAccuracy)} · ${fmtSec(r.medianMs)} (target ${fmtSec(r.targetMs)})` }))} />
          </div>
        </section>

        {(facts.length > 0 || p.recentErrors.length > 0) && (
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-ink-soft">Recent errors</h3>
            {facts.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5 text-xs">
                <span className="text-ink-soft">Tricky facts:</span>
                {facts.map((f) => <span key={f.key} className="rounded-md bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">{f.label} ({fmtPct(f.errRate)} wrong)</span>)}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-ink-soft">
                  <tr><th className="py-1 pr-2 font-semibold">Question</th><th className="pr-2 font-semibold">Answered</th><th className="pr-2 font-semibold">Correct</th><th className="font-semibold">Type</th></tr>
                </thead>
                <tbody>
                  {p.recentErrors.slice(0, 8).map((e, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="tabular py-1.5 pr-2 font-medium">{e.prompt}</td>
                      <td className="tabular pr-2 text-bad">{e.given || '—'}</td>
                      <td className="tabular pr-2 text-good">{e.answerText}</td>
                      <td className="text-xs text-ink-soft">{ERROR_LABELS[e.errorType]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section>
          <button onClick={() => setShowAll((s) => !s)} className="text-sm font-semibold text-brand">{showAll ? 'Hide' : 'Show'} all skills ({practised.length})</button>
          {showAll && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-ink-soft">
                  <tr><th className="py-1 font-semibold">Skill</th><th className="font-semibold">Mastery</th><th className="font-semibold">Acc.</th><th className="font-semibold">Median / target</th><th className="font-semibold">Tries</th><th className="font-semibold">Forget risk</th></tr>
                </thead>
                <tbody>
                  {CATEGORIES.flatMap((c) => practised.filter((s) => s.category === c.id)).map((s) => {
                    const r = skillReport(p.skills[s.id], p.age, now);
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="py-1.5 pr-2">{s.label}</td>
                        <td className="w-40 pr-2"><MasteryBar value={r.mastery} baseline={p.skills[s.id].baselineMastery} showLabel={false} thin /></td>
                        <td className="tabular pr-2">{fmtPct(r.recentAccuracy)}</td>
                        <td className="tabular pr-2">{fmtSec(r.medianMs)} / {fmtSec(r.targetMs)}</td>
                        <td className="tabular pr-2">{r.attempts}</td>
                        <td className="tabular">{r.attempts ? fmtPct(r.forgettingRisk) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="!px-3 !py-2 text-sm" onClick={() => { selectProfile(p.id); startDiagnostic(); }}>
            {p.baseline ? 'Re-run warm-up (resets baseline)' : 'Start warm-up'}
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="danger" className="!px-3 !py-2 text-sm" onClick={() => void removeProfile(p.id)}>Yes, delete {p.name} permanently</Button>
              <Button variant="ghost" className="!px-3 !py-2 text-sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </>
          ) : (
            <Button variant="ghost" className="!px-3 !py-2 text-sm text-bad" onClick={() => setConfirmDelete(true)}>Delete player…</Button>
          )}
        </section>
      </div>
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = {
  fact_gaps: 'specific facts',
  accuracy: 'accuracy',
  fluency: 'speed / fluency',
  review: 'spaced review',
  new_skill: 'ready for new',
};

function avgOf(xs: (number | undefined)[]): number | null {
  const v = xs.filter((x): x is number => x !== undefined);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function SkillList({ items }: { items: { id: string; mastery: number; sub: string }[] }) {
  if (!items.length) return <div className="text-sm text-ink-soft">Not enough data yet.</div>;
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.id}>
          <div className="flex justify-between text-sm"><span className="font-medium">{getSkill(i.id).label}</span></div>
          <div className="tabular text-xs text-ink-soft">{i.sub}</div>
          <MasteryBar value={i.mastery} thin />
        </div>
      ))}
    </div>
  );
}
