import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Card, CHILD_COLORS, TopBar } from '../components/ui';

interface Draft { name: string; age: number; grade: number; color: string }

export function SetupScreen() {
  const { profiles, addProfiles, go } = useAppStore();
  const firstRun = profiles.length === 0;
  const used = new Set(profiles.map((p) => p.color));
  const free = CHILD_COLORS.filter((c) => !used.has(c));
  const [drafts, setDrafts] = useState<Draft[]>(
    firstRun
      ? [
          { name: '', age: 8, grade: 4, color: CHILD_COLORS[0] },
          { name: '', age: 13, grade: 7, color: CHILD_COLORS[1] },
        ]
      : [{ name: '', age: 10, grade: 5, color: free[0] ?? CHILD_COLORS[0] }],
  );
  const update = (i: number, patch: Partial<Draft>) => setDrafts((d) => d.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const valid = drafts.every((d) => d.name.trim().length > 0 && d.age >= 5 && d.age <= 18 && d.grade >= 1 && d.grade <= 12);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
      {!firstRun && <TopBar onBack={() => go({ name: 'profiles' })} />}
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-brand text-3xl font-bold text-white shadow-lg">∑</div>
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{firstRun ? 'Welcome to Kalkula' : 'Add a player'}</h1>
        <p className="mt-2 text-ink-soft">
          {firstRun ? 'A personal mental-math trainer. Each player gets their own learning path.' : 'Age and grade are only a starting point — the warm-up and practice decide the real path.'}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {drafts.map((d, i) => (
          <Card key={i} className="anim-rise">
            <div className="mb-4 flex items-center gap-3">
              <Avatar name={d.name || '?'} color={d.color} />
              <div className="text-sm font-semibold text-ink-soft">Player {profiles.length + i + 1}</div>
            </div>
            <label className="mb-3 block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-soft">Name</span>
              <input
                value={d.name}
                onChange={(e) => update(i, { name: e.target.value })}
                placeholder="First name or nickname"
                maxLength={20}
                className="w-full rounded-xl border border-line bg-white px-4 py-3 text-lg outline-none focus:border-brand"
              />
            </label>
            <div className="mb-3 grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-soft">Age</span>
                <input type="number" min={5} max={18} value={d.age} onChange={(e) => update(i, { age: Number(e.target.value) })} className="w-full rounded-xl border border-line bg-white px-4 py-3 text-lg outline-none focus:border-brand" />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-soft">Grade</span>
                <input type="number" min={1} max={12} value={d.grade} onChange={(e) => update(i, { grade: Number(e.target.value) })} className="w-full rounded-xl border border-line bg-white px-4 py-3 text-lg outline-none focus:border-brand" />
              </label>
            </div>
            <div className="flex gap-2" role="radiogroup" aria-label="Colour">
              {CHILD_COLORS.map((c) => (
                <button key={c} role="radio" aria-checked={d.color === c} aria-label={`Colour ${c}`} onClick={() => update(i, { color: c })}
                  className={`h-8 w-8 rounded-full transition-transform ${d.color === c ? 'scale-110 ring-4 ring-offset-2' : 'opacity-70 hover:opacity-100'}`}
                  style={{ background: c, ['--tw-ring-color' as string]: `${c}55` }} />
              ))}
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-6 flex flex-col items-center gap-3">
        {firstRun && drafts.length < 4 && (
          <Button variant="ghost" onClick={() => setDrafts((d) => [...d, { name: '', age: 10, grade: 5, color: CHILD_COLORS[d.length % CHILD_COLORS.length] }])}>+ Another player</Button>
        )}
        <Button disabled={!valid} onClick={() => void addProfiles(drafts)} className="w-full max-w-sm py-4 text-lg">
          {firstRun ? "Let's go" : 'Add player'}
        </Button>
      </div>
    </div>
  );
}
