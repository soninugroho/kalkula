import { CATEGORIES, SKILLS, getSkill } from '../domain/skills';
import type { ChildProfile, SkillCategory, SkillId } from '../domain/types';
import { isUnlocked, unlockedSkills } from './adaptiveEngine';
import { ERROR_LABELS } from './errorClassifier';
import { median, skillReport, type SkillReport } from './masteryEngine';

// "What should this child practise next, and why?" — plain-language,
// evidence-backed recommendations for the parent dashboard and child home.

export interface Recommendation {
  skillId: SkillId;
  title: string;
  reason: string;
  kind: 'fact_gaps' | 'accuracy' | 'fluency' | 'review' | 'new_skill';
  priority: number;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const DAY = 86_400_000;

/** Weak facts per table, e.g. ×7 → ["7×8", "6×7"]. */
export function weakFacts(profile: ChildProfile): { key: string; label: string; errRate: number; attempts: number }[] {
  return Object.entries(profile.facts)
    .filter(([, f]) => f.attempts >= 2 && (f.wrongStreak >= 2 || f.wrong / f.attempts >= 0.34))
    .map(([key, f]) => ({
      key,
      label: key.startsWith('m:') ? key.slice(2).replace('x', ' × ') : key.slice(2).replace('+', ' + '),
      errRate: f.wrong / f.attempts,
      attempts: f.attempts,
    }))
    .sort((a, b) => b.errRate - a.errRate);
}

export function recommend(profile: ChildProfile, now = Date.now(), limit = 3): Recommendation[] {
  const recs: Recommendation[] = [];
  const reports = unlockedSkills(profile).map((id) => skillReport(profile.skills[id], profile.age, now));

  // 1. Specific fact families missed repeatedly.
  const facts = weakFacts(profile).filter((f) => f.key.startsWith('m:'));
  const byTable = new Map<number, string[]>();
  for (const f of facts) {
    // A fact like 7×8 belongs to both the ×7 and ×8 tables.
    for (const t of new Set(f.key.slice(2).split('x').map(Number))) {
      if (t >= 2 && t <= 12) byTable.set(t, [...(byTable.get(t) ?? []), f.label]);
    }
  }
  const maxCount = Math.max(0, ...[...byTable.values()].map((l) => l.length));
  for (const [t, labels] of byTable) {
    if (labels.length < Math.min(2, maxCount)) continue;
    const id = `mul_${t}`;
    if (!profile.skills[id]) continue;
    recs.push({
      skillId: id,
      title: `Multiplication ×${t}`,
      reason: `Keeps missing ${labels.slice(0, 3).join(', ')} — related facts (e.g. ${labels[0].split(' × ').reverse().join(' × ')} and the matching division) will be mixed in.`,
      kind: 'fact_gaps',
      priority: 3 + labels.length,
    });
  }

  for (const r of reports) {
    const skill = getSkill(r.skillId);
    if (r.attempts >= 4 && r.recentAccuracy !== null && r.recentAccuracy < 0.8) {
      const err = r.topError ? ` Most common slip: ${ERROR_LABELS[r.topError].toLowerCase()}.` : '';
      recs.push({
        skillId: r.skillId,
        title: skill.label,
        reason: `Recent accuracy is ${pct(r.recentAccuracy)} — below the 80% comfort zone, so the focus is getting it right before getting it fast.${err}`,
        kind: 'accuracy',
        priority: 3 + (0.8 - r.recentAccuracy) * 5,
      });
    } else if (r.accurateButSlow && r.medianMs !== null) {
      recs.push({
        skillId: r.skillId,
        title: skill.label,
        reason: `Accuracy is ${pct(r.recentAccuracy ?? 0)}, but typical answer time (${secs(r.medianMs)}) is above the ${secs(r.targetMs)} target — knows it, needs to make recall automatic.`,
        kind: 'fluency',
        priority: 2 + Math.min(2, r.medianMs / r.targetMs - 1),
      });
    } else if (r.mastery >= 0.75 && r.forgettingRisk > 0.35 && r.lastPracticed) {
      const days = Math.round((now - r.lastPracticed) / DAY);
      recs.push({
        skillId: r.skillId,
        title: skill.label,
        reason: `${r.level} but not practised for ${days} day${days === 1 ? '' : 's'} — a short review keeps it from fading.`,
        kind: 'review',
        priority: 1 + r.forgettingRisk,
      });
    }
  }

  // New skills the child has earned access to (prereqs strong) but not tried.
  for (const s of SKILLS) {
    const st = profile.skills[s.id];
    // Only genuinely new material — not skills assumed known from grade/warm-up.
    if (!st || st.attempts > 0 || st.prior >= 0.7 || !isUnlocked(s, profile) || !s.prereqs.length) continue;
    if (s.prereqs.every((p) => profile.skills[p]?.mastery >= 0.75)) {
      recs.push({
        skillId: s.id,
        title: s.label,
        reason: `Ready to start: ${s.prereqs.map((p) => getSkill(p).label.toLowerCase()).join(' and ')} ${s.prereqs.length > 1 ? 'are' : 'is'} strong.`,
        kind: 'new_skill',
        priority: 1 + (s.grade <= profile.grade ? 0.5 : 0),
      });
    }
  }

  // Fallback: lowest mastery practised skill.
  if (!recs.length) {
    const weakest = reports.filter((r) => r.mastery < 0.9).sort((a, b) => a.mastery - b.mastery)[0];
    if (weakest) {
      recs.push({
        skillId: weakest.skillId,
        title: getSkill(weakest.skillId).label,
        reason: weakest.attempts ? `Lowest mastery right now (${pct(weakest.mastery)}).` : 'Not practised yet — collecting evidence.',
        kind: 'accuracy',
        priority: 0,
      });
    }
  }

  const seen = new Set<SkillId>();
  return recs
    .sort((a, b) => b.priority - a.priority)
    .filter((r) => (seen.has(r.skillId) ? false : (seen.add(r.skillId), true)))
    .slice(0, limit);
}

export interface CategorySnapshot {
  category: SkillCategory;
  label: string;
  /** Attempt-weighted recent accuracy across the category, null if no data. */
  accuracy: number | null;
  medianMs: number | null;
  mastery: number;
  baselineAccuracy: number | null;
  baselineMedianMs: number | null;
  attempts: number;
}

export function categorySnapshots(profile: ChildProfile): CategorySnapshot[] {
  return CATEGORIES.map(({ id, label }) => {
    const stats = SKILLS.filter((s) => s.category === id).map((s) => profile.skills[s.id]).filter(Boolean);
    const recent = stats.flatMap((s) => s.recent);
    const practised = stats.filter((s) => s.attempts > 0);
    const times = recent.filter((r) => r.c === 1).map((r) => r.t);
    return {
      category: id,
      label,
      accuracy: recent.length ? recent.reduce((a, r) => a + r.c, 0) / recent.length : null,
      medianMs: times.length ? median(times) : null,
      mastery: practised.length ? practised.reduce((a, s) => a + s.mastery, 0) / practised.length : 0,
      baselineAccuracy: profile.baseline?.categoryAccuracy[id] ?? null,
      baselineMedianMs: profile.baseline?.categoryMedianMs[id] ?? null,
      attempts: stats.reduce((a, s) => a + s.attempts, 0),
    };
  });
}

/** Positive, self-referenced growth messages: "Multiplication accuracy 68% → 91%". */
export function growthHighlights(profile: ChildProfile): string[] {
  const out: string[] = [];
  for (const c of categorySnapshots(profile)) {
    if (c.attempts < 15) continue;
    if (c.baselineAccuracy !== null && c.accuracy !== null && c.accuracy - c.baselineAccuracy >= 0.05) {
      out.push(`${c.label} accuracy improved from ${pct(c.baselineAccuracy)} → ${pct(c.accuracy)}`);
    }
    if (c.baselineMedianMs && c.medianMs && c.medianMs < c.baselineMedianMs * 0.9) {
      out.push(`${c.label} answers are faster: ${secs(c.baselineMedianMs)} → ${secs(c.medianMs)}`);
    }
  }
  const grown = Object.values(profile.skills)
    .filter((s) => s.baselineMastery !== null && s.attempts >= 8 && s.mastery - (s.baselineMastery ?? 0) >= 0.15)
    .sort((a, b) => b.mastery - (b.baselineMastery ?? 0) - (a.mastery - (a.baselineMastery ?? 0)))
    .slice(0, 2);
  for (const s of grown) out.push(`${getSkill(s.skillId).label}: mastery up ${pct(s.mastery - (s.baselineMastery ?? 0))}`);
  return out;
}

export function strongestAndWeakest(profile: ChildProfile, now = Date.now()): { strongest: SkillReport[]; weakest: SkillReport[] } {
  const reports = Object.values(profile.skills)
    .filter((s) => s.attempts >= 3)
    .map((s) => skillReport(s, profile.age, now));
  const sorted = [...reports].sort((a, b) => b.mastery - a.mastery);
  return { strongest: sorted.slice(0, 3), weakest: sorted.slice(-3).reverse().filter((r) => r.mastery < 0.9) };
}
