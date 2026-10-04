import { getSkill } from '../../domain/skills';
import { BADGES, levelInfo } from '../../engine/progressionEngine';
import { masteryLevel } from '../../engine/masteryEngine';
import { useActiveProfile, useAppStore } from '../../store/useAppStore';
import { Button, Card, fmtPct, fmtSec, Stat } from '../components/ui';

export function ResultsScreen() {
  const profile = useActiveProfile()!;
  const { lastResult, go, startMode } = useAppStore();
  if (!lastResult) return null;
  const { summary: s, changes, config } = lastResult;
  const lvl = levelInfo(profile.progression.xp);
  const prevPb = profile.progression.personalBests[s.mode];
  const grew = changes.filter((c) => c.after - c.before >= 0.01).slice(0, 5);
  const levelUps = changes.filter((c) => masteryLevel(c.after).id !== masteryLevel(c.before).id && c.after > c.before);
  const headline = s.accuracy >= 0.95 ? 'Superb accuracy!' : s.accuracy >= 0.85 ? 'Great session!' : s.accuracy >= 0.7 ? 'Good work!' : 'Every mistake teaches us something!';

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="anim-pop text-center">
        <div className="text-sm font-semibold uppercase tracking-widest text-ink-soft">{config.label}</div>
        <h1 className="mt-1 text-3xl font-extrabold sm:text-4xl">{headline}</h1>
        <div className="tabular mt-3 text-6xl font-black text-brand">{s.score}</div>
        <div className="text-sm text-ink-soft">points · +{s.xpEarned} XP</div>
      </div>

      {(s.newPersonalBests.length > 0 || s.badgesEarned.length > 0) && (
        <div className="mt-6 space-y-2">
          {s.newPersonalBests.length > 0 && (
            <Card className="anim-rise flex items-center gap-3 !bg-amber-50">
              <span className="text-3xl">🏅</span>
              <div>
                <div className="font-bold">New personal best!</div>
                <div className="text-sm text-ink-soft">You beat your own record for {s.newPersonalBests.join(', ')}.</div>
              </div>
            </Card>
          )}
          {s.badgesEarned.map((id) => {
            const b = BADGES.find((x) => x.id === id);
            if (!b) return null;
            return (
              <Card key={id} className="anim-rise flex items-center gap-3">
                <span className="text-3xl">{b.icon}</span>
                <div><div className="font-bold">Badge unlocked: {b.label}</div><div className="text-sm text-ink-soft">{b.description}</div></div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Accuracy" value={fmtPct(s.accuracy)} sub={`${s.correct} of ${s.questions}`} />
        <Stat label="Typical time" value={fmtSec(s.medianMs)} sub={`avg ${fmtSec(s.avgMs)}`} />
        <Stat label="Correct / min" value={s.correctPerMin.toFixed(1)} sub={`${s.questionsPerMin.toFixed(1)} answered / min`} />
        <Stat label="Best combo" value={s.maxCombo} sub={prevPb ? `record ${prevPb.bestCombo}` : undefined} />
      </div>

      {grew.length > 0 && (
        <Card className="mt-4">
          <div className="mb-3 font-bold">Skills that grew</div>
          <div className="space-y-2">
            {grew.map((c) => (
              <div key={c.skillId} className="flex items-center gap-3 text-sm">
                <span className="w-44 truncate sm:w-56">{getSkill(c.skillId).label}</span>
                <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div className="absolute h-full bg-emerald-200" style={{ width: `${c.after * 100}%` }} />
                  <div className="absolute h-full bg-emerald-500" style={{ width: `${c.before * 100}%` }} />
                </div>
                <span className="tabular w-14 text-right font-semibold text-good">+{Math.round((c.after - c.before) * 100)}</span>
              </div>
            ))}
          </div>
          {levelUps.length > 0 && (
            <div className="mt-3 text-sm text-ink-soft">
              Level up: {levelUps.map((c) => `${getSkill(c.skillId).label} → ${masteryLevel(c.after).label}`).join(' · ')}
            </div>
          )}
        </Card>
      )}

      <Card className="mt-4 flex items-center gap-3">
        <span className="rounded-lg bg-brand/10 px-2 py-0.5 text-sm font-bold text-brand">Lv {lvl.level}</span>
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand" style={{ width: `${lvl.progress * 100}%` }} /></div>
        <span className="tabular text-xs text-ink-soft">{lvl.xpIntoLevel}/{lvl.xpForNext} XP</span>
      </Card>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
        <Button onClick={() => startMode(config)} className="py-4 sm:px-10">Play again</Button>
        <Button variant="secondary" onClick={() => go({ name: 'home' })} className="py-4 sm:px-10">Home</Button>
      </div>
    </div>
  );
}
