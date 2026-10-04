import { useState } from 'react';
import { CATEGORIES, getSkill, SKILLS } from '../../domain/skills';
import type { ModeId } from '../../domain/types';
import { unlockedSkills } from '../../engine/adaptiveEngine';
import { modeConfig } from '../../engine/gameSession';
import { BADGES, levelInfo, liveStreak, localDay } from '../../engine/progressionEngine';
import { growthHighlights, recommend } from '../../engine/recommendations';
import { useActiveProfile, useAppStore } from '../../store/useAppStore';
import { Avatar, Card, fmtPct, MasteryBar, Toggle, TopBar } from '../components/ui';

export function HomeScreen() {
  const profile = useActiveProfile()!;
  const { go, startMode, updateSettings } = useAppStore();
  const [picker, setPicker] = useState<'tables' | 'skill' | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const now = Date.now();
  const lvl = levelInfo(profile.progression.xp);
  const streak = liveStreak(profile.progression.streak, localDay(now));
  const recs = recommend(profile, now);
  const growth = growthHighlights(profile);
  const pb = profile.progression.personalBests.adaptive;
  const dailyDone = profile.sessions.some((s) => s.mode === 'daily' && localDay(s.startedAt) === localDay(now));
  const unlocked = new Set(unlockedSkills(profile));

  const quick: { mode: ModeId; title: string; sub: string; icon: string; done?: boolean }[] = [
    { mode: 'quick60', title: 'Quick Challenge', sub: '60 seconds', icon: '⚡' },
    { mode: 'challenge90', title: '90-Second Challenge', sub: 'Beat your best', icon: '⏱️' },
    { mode: 'daily', title: 'Daily Challenge', sub: dailyDone ? 'Done today ✓' : '20 questions · bonus XP', icon: '📅', done: dailyDone },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <TopBar
        onBack={() => go({ name: 'profiles' })}
        right={<button onClick={() => setShowSettings((s) => !s)} className="grid h-10 w-10 place-items-center rounded-xl bg-white/80 text-lg shadow-sm hover:bg-white" aria-label="Settings">⚙️</button>}
      />

      {showSettings && (
        <Card className="anim-rise mb-4 max-w-sm">
          <Toggle label="Sound effects" checked={profile.settings.sound} onChange={(v) => updateSettings(profile.id, { sound: v })} />
          <Toggle label="Reduce motion" checked={profile.settings.reducedMotion} onChange={(v) => updateSettings(profile.id, { reducedMotion: v })} />
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          {/* Player header */}
          <Card className="flex items-center gap-4">
            <Avatar name={profile.name} color={profile.color} size={64} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <h1 className="truncate text-2xl font-extrabold">{profile.name}</h1>
                <div className="shrink-0 text-sm font-semibold text-ink-soft">{streak > 0 ? `🔥 ${streak}-day streak` : 'Start a streak today'}</div>
              </div>
              <div className="mt-1 flex items-center gap-3">
                <span className="rounded-lg bg-brand/10 px-2 py-0.5 text-sm font-bold text-brand">Lv {lvl.level}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${lvl.progress * 100}%` }} />
                </div>
                <span className="tabular text-xs text-ink-soft">{lvl.xpIntoLevel}/{lvl.xpForNext} XP</span>
              </div>
            </div>
          </Card>

          {/* Main mode */}
          <Card className="relative overflow-hidden !bg-gradient-to-br from-brand to-indigo-800 text-white">
            <div className="pointer-events-none absolute -right-6 -top-10 select-none text-[160px] font-black leading-none text-white/10">×</div>
            <div className="relative">
              <div className="text-sm font-semibold uppercase tracking-widest text-white/70">Adaptive Training · ~6 min</div>
              <h2 className="mt-1 text-2xl font-extrabold sm:text-3xl">Your personal session</h2>
              {recs.length > 0 && (
                <div className="mt-3">
                  <div className="mb-1.5 text-sm text-white/80">Today’s focus</div>
                  <div className="flex flex-wrap gap-2">
                    {recs.map((r) => (
                      <span key={r.skillId} className="rounded-full bg-white/15 px-3 py-1 text-sm font-medium backdrop-blur">{r.title}</span>
                    ))}
                  </div>
                </div>
              )}
              <button
                onClick={() => startMode(modeConfig('adaptive'))}
                className="mt-5 w-full rounded-2xl bg-white py-4 text-lg font-bold text-brand shadow-[0_6px_0_0_rgb(0_0_0/0.2)] transition-all hover:brightness-105 active:translate-y-[3px] active:shadow-[0_3px_0_0_rgb(0_0_0/0.2)] sm:w-auto sm:px-10"
              >
                Start training
              </button>
            </div>
          </Card>

          {/* Other modes */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {quick.map((m) => (
              <button key={m.mode} onClick={() => startMode(modeConfig(m.mode))} className="text-left">
                <Card className="h-full !p-4 transition-transform hover:-translate-y-0.5">
                  <div className="text-2xl">{m.icon}</div>
                  <div className="mt-1 font-bold leading-tight">{m.title}</div>
                  <div className={`text-xs ${m.done ? 'font-semibold text-good' : 'text-ink-soft'}`}>{m.sub}</div>
                </Card>
              </button>
            ))}
            <button onClick={() => setPicker(picker === 'tables' ? null : 'tables')} className="text-left">
              <Card className="h-full !p-4 transition-transform hover:-translate-y-0.5">
                <div className="text-2xl">✖️</div>
                <div className="mt-1 font-bold leading-tight">Times Tables</div>
                <div className="text-xs text-ink-soft">Pick a table</div>
              </Card>
            </button>
            <button onClick={() => setPicker(picker === 'skill' ? null : 'skill')} className="text-left">
              <Card className="h-full !p-4 transition-transform hover:-translate-y-0.5">
                <div className="text-2xl">🎯</div>
                <div className="mt-1 font-bold leading-tight">Skill Practice</div>
                <div className="text-xs text-ink-soft">Choose a skill</div>
              </Card>
            </button>
          </div>

          {picker === 'tables' && (
            <Card className="anim-rise">
              <div className="mb-3 font-bold">Which table?</div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => {
                  const m = profile.skills[`mul_${n}`]?.mastery ?? 0;
                  return (
                    <button key={n} onClick={() => startMode(modeConfig('tables', { table: n }))} className="rounded-2xl border border-line bg-white py-3 font-bold shadow-sm hover:border-brand">
                      ×{n}
                      <div className="mx-auto mt-1.5 h-1.5 w-10 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-emerald-400" style={{ width: `${m * 100}%` }} /></div>
                    </button>
                  );
                })}
                <button onClick={() => startMode(modeConfig('tables'))} className="rounded-2xl border border-line bg-white py-3 text-sm font-bold shadow-sm hover:border-brand">All</button>
              </div>
            </Card>
          )}

          {picker === 'skill' && (
            <Card className="anim-rise">
              <div className="mb-3 font-bold">Choose a skill</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SKILLS.filter((s) => unlocked.has(s.id)).map((s) => (
                  <button key={s.id} onClick={() => startMode(modeConfig('skill', { skillId: s.id }))} className="rounded-2xl border border-line bg-white px-3 py-2 text-left shadow-sm hover:border-brand">
                    <div className="text-sm font-semibold">{s.label}</div>
                    <MasteryBar value={profile.skills[s.id].mastery} thin />
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <div className="mb-2 font-bold">Your growth</div>
            {growth.length ? (
              <ul className="space-y-2 text-sm">
                {growth.map((g) => <li key={g} className="flex gap-2"><span>📈</span><span>{g}</span></li>)}
              </ul>
            ) : (
              <p className="text-sm text-ink-soft">Keep training — your improvements (compared to your own start) will show up here.</p>
            )}
            {pb && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper p-2"><div className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Best score</div><div className="tabular font-bold">{pb.bestScore}</div></div>
                <div className="rounded-xl bg-paper p-2"><div className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Best combo</div><div className="tabular font-bold">{pb.bestCombo}</div></div>
                <div className="rounded-xl bg-paper p-2"><div className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Best accuracy</div><div className="tabular font-bold">{pb.bestAccuracy ? fmtPct(pb.bestAccuracy) : '—'}</div></div>
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-3 font-bold">My skills</div>
            <div className="space-y-3">
              {CATEGORIES.map((c) => {
                const skills = SKILLS.filter((s) => s.category === c.id && profile.skills[s.id].attempts > 0);
                if (!skills.length) return null;
                return (
                  <div key={c.id}>
                    <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-soft">{c.label}</div>
                    <div className="space-y-1.5">
                      {skills.map((s) => (
                        <div key={s.id} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-2 text-sm">
                          <span className="truncate" title={getSkill(s.id).label}>{s.label}</span>
                          <MasteryBar value={profile.skills[s.id].mastery} thin />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <div className="mb-3 font-bold">Badges</div>
            <div className="grid grid-cols-4 gap-2">
              {BADGES.map((b) => {
                const earned = !!profile.progression.badges[b.id];
                return (
                  <div key={b.id} title={`${b.label} — ${b.description}`} className={`flex flex-col items-center rounded-xl p-2 text-center ${earned ? 'bg-amber-50' : 'opacity-35 grayscale'}`}>
                    <div className="text-2xl">{b.icon}</div>
                    <div className="mt-0.5 text-[10px] font-semibold leading-tight">{b.label}</div>
                  </div>
                );
              })}
            </div>
          </Card>

        </div>
      </div>
    </div>
  );
}
