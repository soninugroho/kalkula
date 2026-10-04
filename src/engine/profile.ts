import { SKILLS } from '../domain/skills';
import type { ChildProfile, SkillId, SkillStats } from '../domain/types';
import { createSkillStats, gradePrior } from './masteryEngine';
import { uid } from './random';

export const PROFILE_SCHEMA_VERSION = 1;

export interface NewChildInput {
  name: string;
  age: number;
  grade: number;
  color: string;
}

export function createProfile(input: NewChildInput, now = Date.now()): ChildProfile {
  const skills: Record<SkillId, SkillStats> = {};
  for (const s of SKILLS) skills[s.id] = createSkillStats(s.id, gradePrior(s, input.grade));
  return {
    id: uid('child'),
    schemaVersion: PROFILE_SCHEMA_VERSION,
    name: input.name.trim() || 'Player',
    age: input.age,
    grade: input.grade,
    color: input.color,
    createdAt: now,
    updatedAt: now,
    skills,
    facts: {},
    progression: { xp: 0, badges: {}, streak: { current: 0, best: 0, lastDay: null }, personalBests: {} },
    totals: { sessions: 0, questions: 0, correct: 0, practiceMs: 0 },
    baseline: null,
    sessions: [],
    recentErrors: [],
    settings: { sound: true, reducedMotion: false },
  };
}

/** Add stats for skills introduced after the profile was created (taxonomy is extensible). */
export function migrateProfile(p: ChildProfile): ChildProfile {
  let changed = false;
  const skills = { ...p.skills };
  for (const s of SKILLS) {
    if (!skills[s.id]) {
      skills[s.id] = createSkillStats(s.id, gradePrior(s, p.grade));
      changed = true;
    }
  }
  return changed ? { ...p, skills, schemaVersion: PROFILE_SCHEMA_VERSION } : p;
}
