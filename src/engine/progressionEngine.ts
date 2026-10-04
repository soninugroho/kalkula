import { PROGRESSION_CONFIG } from '../domain/config';
import { TIMES_TABLE_SKILLS } from '../domain/skills';
import type { ChildProfile, PersonalBest, Progression, SessionSummary } from '../domain/types';

// XP, levels, streaks, personal bests and badges. Personal bests are per child
// and per mode — children are only ever compared with themselves.

export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(PROGRESSION_CONFIG.levelBase * Math.pow(level - 1, PROGRESSION_CONFIG.levelExponent));
}

export function levelInfo(xp: number) {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  const floor = xpForLevel(level);
  const ceil = xpForLevel(level + 1);
  return { level, xpIntoLevel: xp - floor, xpForNext: ceil - floor, progress: (xp - floor) / (ceil - floor) };
}

export function sessionXp(s: Pick<SessionSummary, 'correct' | 'score' | 'questions'>): number {
  if (s.questions === 0) return 0;
  return Math.round(
    s.correct * PROGRESSION_CONFIG.xpPerCorrect + s.score * PROGRESSION_CONFIG.xpPerScorePoint + PROGRESSION_CONFIG.sessionCompleteXp,
  );
}

/** Local calendar day, YYYY-MM-DD. */
export function localDay(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayDiff(a: string, b: string): number {
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((pb - pa) / 86_400_000);
}

export function updateStreak(streak: Progression['streak'], today: string): Progression['streak'] {
  if (streak.lastDay === today) return streak;
  const gap = streak.lastDay ? dayDiff(streak.lastDay, today) : Infinity;
  const current = gap === 1 ? streak.current + 1 : 1;
  return { current, best: Math.max(streak.best, current), lastDay: today };
}

/** Streak to display: resets to 0 if a day was missed. */
export function liveStreak(streak: Progression['streak'], today: string): number {
  if (!streak.lastDay) return 0;
  return dayDiff(streak.lastDay, today) <= 1 ? streak.current : 0;
}

export interface PbUpdate {
  pb: PersonalBest;
  newRecords: string[];
}

/**
 * Merge a session into the personal best for its mode. Accuracy and speed
 * records need a minimum number of questions so a 3-question session can't
 * claim "100% accuracy". The first session sets the baseline without
 * announcing records.
 */
export function updatePersonalBest(prev: PersonalBest | undefined, s: SessionSummary): PbUpdate {
  const qualifies = s.questions >= PROGRESSION_CONFIG.pbMinQuestions;
  if (!prev) {
    return {
      pb: {
        bestScore: s.score,
        bestAccuracy: qualifies ? s.accuracy : 0,
        bestCombo: s.maxCombo,
        bestCorrectPerMin: qualifies ? s.correctPerMin : 0,
        bestMedianMs: qualifies && s.correct > 0 ? s.medianMs : null,
        achievedAt: s.startedAt,
      },
      newRecords: [],
    };
  }
  const pb = { ...prev };
  const rec: string[] = [];
  if (s.score > prev.bestScore) {
    pb.bestScore = s.score;
    rec.push('score');
  }
  if (s.maxCombo > prev.bestCombo) {
    pb.bestCombo = s.maxCombo;
    rec.push('combo');
  }
  if (qualifies) {
    if (s.accuracy > prev.bestAccuracy) {
      pb.bestAccuracy = s.accuracy;
      if (prev.bestAccuracy > 0) rec.push('accuracy');
    }
    if (s.correctPerMin > prev.bestCorrectPerMin) {
      pb.bestCorrectPerMin = s.correctPerMin;
      if (prev.bestCorrectPerMin > 0) rec.push('correct per minute');
    }
    // Speed record only counts with high accuracy — fast-but-wrong doesn't qualify.
    if (s.correct > 0 && s.accuracy >= 0.85 && (prev.bestMedianMs === null || s.medianMs < prev.bestMedianMs)) {
      if (prev.bestMedianMs !== null) rec.push('speed');
      pb.bestMedianMs = s.medianMs;
    }
  }
  if (rec.length) pb.achievedAt = s.startedAt;
  return { pb, newRecords: rec };
}

export interface BadgeDef {
  id: string;
  label: string;
  description: string;
  icon: string;
  check: (p: ChildProfile, s: SessionSummary | null) => boolean;
}

export const BADGES: BadgeDef[] = [
  { id: 'first_session', label: 'First Steps', description: 'Finish your first training session', icon: '🚀', check: (p) => p.totals.sessions >= 1 },
  { id: 'warmup_done', label: 'Map Maker', description: 'Complete the warm-up quest', icon: '🧭', check: (p) => !!p.baseline },
  { id: 'correct_100', label: 'Century', description: '100 correct answers', icon: '💯', check: (p) => p.totals.correct >= 100 },
  { id: 'correct_500', label: 'Half a Thousand', description: '500 correct answers', icon: '🏔️', check: (p) => p.totals.correct >= 500 },
  { id: 'accuracy_95', label: 'Sharpshooter', description: '95% accuracy in a session of 20+ questions', icon: '🎯', check: (_p, s) => !!s && s.questions >= 20 && s.accuracy >= 0.95 },
  { id: 'combo_20', label: 'On Fire', description: 'Combo of 20', icon: '🔥', check: (_p, s) => !!s && s.maxCombo >= 20 },
  { id: 'speed_master', label: 'Lightning Recall', description: '20+ correct at faster than your target pace, with 90%+ accuracy', icon: '⚡', check: (_p, s) => !!s && s.correct >= 20 && s.accuracy >= 0.9 && s.speedIndex > 0 && s.speedIndex <= 0.8 },
  { id: 'new_pb', label: 'Personal Best', description: 'Beat one of your own records', icon: '🏅', check: (_p, s) => !!s && s.newPersonalBests.length > 0 },
  { id: 'streak_3', label: 'Three in a Row', description: 'Practise 3 days in a row', icon: '📅', check: (p) => p.progression.streak.current >= 3 },
  { id: 'streak_7', label: 'Week Warrior', description: 'Practise 7 days in a row', icon: '🗓️', check: (p) => p.progression.streak.current >= 7 },
  { id: 'mult_master', label: 'Times-Table Master', description: 'Master every table ×2 to ×12', icon: '✖️', check: (p) => TIMES_TABLE_SKILLS.every((id) => (p.skills[id]?.mastery ?? 0) >= 0.9) },
  { id: 'level_5', label: 'Level 5', description: 'Reach level 5', icon: '⭐', check: (p) => levelInfo(p.progression.xp).level >= 5 },
];

export function evaluateBadges(p: ChildProfile, s: SessionSummary | null): string[] {
  return BADGES.filter((b) => !p.progression.badges[b.id] && b.check(p, s)).map((b) => b.id);
}
