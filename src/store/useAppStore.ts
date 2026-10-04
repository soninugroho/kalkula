import { create } from 'zustand';
import type { ChildProfile, DiagnosticBaseline, ProfileSettings, SessionSummary, SkillId } from '../domain/types';
import { applyDiagnostic } from '../engine/diagnostic';
import {
  advanceToNext,
  finishSession,
  masteryChanges,
  modeConfig,
  startSession,
  submitAnswer,
  type Feedback,
  type ModeConfig,
  type SessionState,
} from '../engine/gameSession';
import { createProfile, type NewChildInput } from '../engine/profile';
import { createRng } from '../engine/random';
import { defaultClock, isExpired, pauseTimer, resumeTimer } from '../engine/timer';
import { createDefaultRepository, getDefaultStore, type ProfileRepository } from '../persistence/repository';
import { hasPin, lockRemainingMs, registerFailure, setPin, verifyPin, type Lockout } from '../persistence/parentPin';

// Thin orchestration layer: wires UI events to pure engine functions and
// persists the profile after every change. No game rules live here.

export type Screen =
  | { name: 'profiles' }
  | { name: 'setup' }
  | { name: 'home' }
  | { name: 'diagnosticIntro' }
  | { name: 'play' }
  | { name: 'results' }
  | { name: 'diagnosticResults' }
  | { name: 'parent' };

export interface LastResult {
  summary: SessionSummary;
  changes: { skillId: SkillId; before: number; after: number }[];
  config: ModeConfig;
  baseline?: DiagnosticBaseline;
}

interface AppState {
  loaded: boolean;
  profiles: ChildProfile[];
  activeId: string | null;
  screen: Screen;
  session: SessionState | null;
  lastResult: LastResult | null;
  hasParentPin: boolean;
  parentUnlocked: boolean;
  pinLockout: Lockout;

  init(): Promise<void>;
  go(screen: Screen): void;
  addProfiles(inputs: NewChildInput[]): Promise<void>;
  removeProfile(id: string): Promise<void>;
  selectProfile(id: string): void;
  updateSettings(id: string, patch: Partial<ProfileSettings>): void;

  startMode(config: ModeConfig): void;
  startDiagnostic(): void;
  submit(raw: string, timedOut?: boolean): Feedback | null;
  next(): void;
  endSession(): void;

  createParentPin(pin: string): Promise<void>;
  unlockParent(pin: string): Promise<'ok' | 'wrong' | 'locked'>;
}

const rng = createRng();
let repo: ProfileRepository = createDefaultRepository();
export const setRepository = (r: ProfileRepository) => {
  repo = r;
};

export const useAppStore = create<AppState>((set, get) => {
  const active = () => get().profiles.find((p) => p.id === get().activeId) ?? null;

  const putProfile = (p: ChildProfile) => {
    set({ profiles: get().profiles.map((x) => (x.id === p.id ? p : x)) });
    void repo.save(p).catch((e) => console.error('save failed', e));
  };

  const finalize = (session: SessionState) => {
    let profile = active();
    if (!profile) return;
    const now = defaultClock();
    let baseline: DiagnosticBaseline | undefined;
    if (session.diagnostic && session.attempts.length) {
      const out = applyDiagnostic(profile, session.diagnostic, session.attempts, Date.now());
      profile = out.profile;
      baseline = out.baseline;
    }
    const done = finishSession(session, profile, now);
    if (!done) {
      if (baseline) putProfile(profile);
      set({ session: null, screen: { name: 'home' } });
      return;
    }
    putProfile(done.profile);
    set({
      session: null,
      lastResult: { summary: done.summary, changes: masteryChanges(session, done.profile), config: session.config, baseline },
      screen: { name: baseline ? 'diagnosticResults' : 'results' },
    });
  };

  return {
    loaded: false,
    profiles: [],
    activeId: null,
    screen: { name: 'profiles' },
    session: null,
    lastResult: null,
    hasParentPin: hasPin(getDefaultStore()),
    parentUnlocked: false,
    pinLockout: { failures: 0, lockedUntil: 0 },

    async init() {
      const profiles = await repo.loadAll();
      set({ profiles, loaded: true, screen: profiles.length ? { name: 'profiles' } : { name: 'setup' } });
    },

    go(screen) {
      set({ screen });
    },

    async addProfiles(inputs) {
      const created = inputs.map((i, k) => createProfile(i, Date.now() + k));
      for (const p of created) await repo.save(p);
      set({ profiles: [...get().profiles, ...created], screen: { name: 'profiles' } });
    },

    async removeProfile(id) {
      await repo.remove(id);
      set({ profiles: get().profiles.filter((p) => p.id !== id), activeId: get().activeId === id ? null : get().activeId });
    },

    selectProfile(id) {
      const p = get().profiles.find((x) => x.id === id);
      if (!p) return;
      set({ activeId: id, screen: p.baseline ? { name: 'home' } : { name: 'diagnosticIntro' } });
    },

    updateSettings(id, patch) {
      const p = get().profiles.find((x) => x.id === id);
      if (p) putProfile({ ...p, settings: { ...p.settings, ...patch } });
    },

    startMode(config) {
      const p = active();
      if (!p) return;
      const session = startSession(p, config, rng, defaultClock());
      set({ session, screen: { name: 'play' } });
    },

    startDiagnostic() {
      get().startMode(modeConfig('diagnostic'));
    },

    submit(raw, timedOut = false) {
      const { session } = get();
      const p = active();
      if (!session || !p) return null;
      const now = defaultClock();
      const out = submitAnswer(session, p, raw, rng, now, { timedOut });
      if (!out) return null;
      // Pause the session clock while feedback is on screen.
      putProfile(out.profile);
      set({ session: { ...out.session, timer: pauseTimer(out.session.timer, now) } });
      return out.feedback;
    },

    next() {
      const { session } = get();
      const p = active();
      if (!session || !p || session.phase !== 'feedback') return;
      const now = defaultClock();
      const resumed = { ...session, timer: resumeTimer(session.timer, now) };
      const nextState = advanceToNext(resumed, p, rng, now);
      if (nextState.phase === 'ended') finalize(nextState);
      else set({ session: nextState });
    },

    endSession() {
      const { session } = get();
      if (!session) return;
      finalize(session);
    },

    async createParentPin(pin) {
      await setPin(getDefaultStore(), pin);
      set({ hasParentPin: true, parentUnlocked: true });
    },

    async unlockParent(pin) {
      if (lockRemainingMs(get().pinLockout, Date.now()) > 0) return 'locked';
      if (await verifyPin(getDefaultStore(), pin)) {
        set({ parentUnlocked: true, pinLockout: { failures: 0, lockedUntil: 0 } });
        return 'ok';
      }
      const pinLockout = registerFailure(get().pinLockout, Date.now());
      set({ pinLockout });
      return lockRemainingMs(pinLockout, Date.now()) > 0 ? 'locked' : 'wrong';
    },
  };
});

// The dashboard relocks as soon as the parent navigates anywhere else.
useAppStore.subscribe((s) => {
  if (s.parentUnlocked && s.screen.name !== 'parent') useAppStore.setState({ parentUnlocked: false });
});

/** For the UI clock tick: has the session run out of time? */
export function sessionExpired(s: SessionState | null): boolean {
  return !!s && s.phase === 'question' && isExpired(s.timer, defaultClock());
}

export function useActiveProfile(): ChildProfile | null {
  return useAppStore((s) => s.profiles.find((p) => p.id === s.activeId) ?? null);
}
