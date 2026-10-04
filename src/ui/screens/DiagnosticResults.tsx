import { CATEGORIES, getSkill } from '../../domain/skills';
import { useActiveProfile, useAppStore } from '../../store/useAppStore';
import { Button, Card, fmtPct, fmtSec } from '../components/ui';

export function DiagnosticResults() {
  const profile = useActiveProfile()!;
  const { lastResult, go } = useAppStore();
  const baseline = lastResult?.baseline ?? profile.baseline;
  if (!baseline) return null;
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="anim-pop text-center">
        <div className="text-4xl">🗺️</div>
        <h1 className="mt-2 text-3xl font-extrabold">Your starting map, {profile.name}</h1>
        <p className="mt-2 text-ink-soft">This is where you begin. From now on, every session is built just for you.</p>
      </div>
      <Card className="mt-6">
        <div className="space-y-4">
          {CATEGORIES.map((c) => {
            const acc = baseline.categoryAccuracy[c.id];
            if (acc === undefined) return null;
            return (
              <div key={c.id}>
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="font-semibold"><span className="mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-brand/10 font-bold text-brand">{c.icon}</span>{c.label}</span>
                  <span className="tabular text-sm text-ink-soft">{fmtPct(acc)} · {fmtSec(baseline.categoryMedianMs[c.id])}</span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-gradient-to-r from-brand to-teal-500 transition-[width] duration-700" style={{ width: `${acc * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      {baseline.focus.length > 0 && (
        <Card className="mt-4">
          <div className="font-bold">Recommended focus</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {baseline.focus.map((id) => <span key={id} className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">{getSkill(id).label}</span>)}
          </div>
        </Card>
      )}
      <Button onClick={() => go({ name: 'home' })} className="mt-6 w-full py-4 text-lg">Start training</Button>
    </div>
  );
}
