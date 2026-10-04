import { useAppStore } from '../../store/useAppStore';
import { levelInfo, liveStreak, localDay } from '../../engine/progressionEngine';
import { Avatar, Button, Card } from '../components/ui';

export function ProfilesScreen() {
  const { profiles, selectProfile, go } = useAppStore();
  const today = localDay(Date.now());
  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 py-8 sm:py-14">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-3xl bg-brand text-2xl font-bold text-white shadow-lg">∑</div>
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Who's training?</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {profiles.map((p) => {
          const lvl = levelInfo(p.progression.xp);
          const streak = liveStreak(p.progression.streak, today);
          return (
            <button key={p.id} onClick={() => selectProfile(p.id)} className="group text-left">
              <Card className="anim-rise flex items-center gap-4 transition-transform group-hover:-translate-y-0.5 group-active:translate-y-0">
                <Avatar name={p.name} color={p.color} size={64} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-bold">{p.name}</div>
                  <div className="text-sm text-ink-soft">Level {lvl.level}{streak > 0 && <> · 🔥 {streak} day{streak > 1 ? 's' : ''}</>}</div>
                  {!p.baseline && <div className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Warm-up quest waiting</div>}
                </div>
                <span className="text-2xl text-ink-soft transition-transform group-hover:translate-x-1">→</span>
              </Card>
            </button>
          );
        })}
      </div>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="secondary" onClick={() => go({ name: 'setup' })}>+ Add player</Button>
        <Button variant="secondary" onClick={() => go({ name: 'parent' })}>Parent dashboard</Button>
      </div>
    </div>
  );
}
