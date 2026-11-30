# Kalkula — personal mental-math trainer

A browser game that trains mental arithmetic with a separate, adaptive learning path per child.
Accuracy first, then automatic recall, then speed.

> The [`autolog/`](autolog/) folder is a separate project (AutoLog, a vehicle logbook spec) and is
> not part of Kalkula; Kalkula's build, tests and deploy cover only `src/`.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine test suite (Vitest)
npm run build      # typecheck + production build
```

## Architecture

```
src/
  domain/        types, skill taxonomy (skills.ts), all tunable thresholds (config.ts)
  engine/        pure TypeScript — no React, no storage
    questionGenerator.ts   per-skill generators, fact families, no-repeat
    answerValidation.ts    parsing (ints, negatives, decimals, fractions), tolerance
    errorClassifier.ts     timeout / blank / fast-wrong / repeated / fact / place-value / near-miss
    masteryEngine.ts       mastery = accuracy × speed, confidence, forgetting risk
    adaptiveEngine.ts      unlocking, weighted skill selection, accuracy controller, reinforcement
    scoringEngine.ts       points, combo, bounded speed bonus
    progressionEngine.ts   XP, levels, streaks, personal bests, badges
    diagnostic.ts          "Warm-up Quest" ladders → initial priors + baseline
    gameSession.ts         the game loop as pure functions
    recommendations.ts     "what to practise next, and why", growth vs. own baseline
    timer.ts               countdown with injectable clock
  persistence/   ProfileRepository interface + localStorage implementation
  store/         Zustand store: wires UI events → engine → repository
  ui/            React screens/components (render only; no game rules)
```

### Adaptive model (short version)

- **Mastery** per skill = `accuracy^1.5 × (0.65 + 0.35 × speedScore)`, where accuracy covers the last 20 attempts and the speed score compares median response time with the skill's age-adjusted target.
  - Correct but slow caps at about 0.65 ("can answer"). Reaching 0.9 or more needs automatic recall.
  - The result is blended with a prior until there's evidence: `confidence = 1 − e^(−attempts/8)`.
- **Forgetting:** retention decays as `exp(−days / stability)`, and stability grows with mastery and practice. Mastered skills come back as spaced review.
- **Next question:** a weighted draw over unlocked skills. The weights come from:
  - weakness
  - recent slips on otherwise-secure skills
  - "accurate but slow"
  - forgetting risk
  - exploration
  - session balance
  - jitter
- **Accuracy target:** a rolling controller over the last 10 answers steers each skill's weight by its predicted accuracy, aiming for 80–95%.
- **Errors:** a wrong answer schedules a fact-family follow-up 2–4 questions later (7×8 → 8×7 / 56÷7 / 56÷8). Per-fact error stats bias which multipliers come up.
- **Unlocking:** a skill opens either by grade baseline (unless a prerequisite has *shown* weakness) or by performance (prerequisites ≥ 0.6 with real attempts). So performance can open skills above grade and hold back skills at grade.

Every threshold lives in `src/domain/config.ts`.

## Adding a skill

1. Add an entry to `SKILLS` in `src/domain/skills.ts` (category, grade, prerequisites, target time, tier).
2. Register a generator for its `gen.kind` in `engine/questionGenerator.ts`.

Existing profiles pick up the new skill automatically (`migrateProfile`).

## Moving to Supabase later

Implement `ProfileRepository` (`loadAll / save / remove`) against Supabase and pass it to `setRepository()` in the store. Suggested tables:

- `children`: id, family_id, name, age, grade, settings
- `skill_stats`: child_id, skill_id, jsonb
- `fact_stats`: child_id, fact_key, jsonb
- `sessions`: summary rows
- `attempts`: optional raw log

The engines are pure, so they can run unchanged on the client or in an edge function.

## Notes

- All data stays in this browser's localStorage. Clearing site data erases progress.
- The parent dashboard has no PIN in this MVP.

## Deployment (GitHub Pages)

Every push to `main` runs the tests, builds, and publishes to
https://soninugroho.github.io/kalkula/ via `.github/workflows/deploy.yml`.

**On the iPad:** open the URL in Safari → Share → **Add to Home Screen**. It then
opens full-screen like an app and works offline.

Privacy:
- Children's data (profiles, progress, PIN hash) lives only in that device's browser storage. It never reaches GitHub or any server.
- Each device is separate: profiles made on one device don't appear on another.
- **Use it from the Home Screen icon.** In a normal Safari tab, Safari can delete a site's stored data after 7 days without use. Home Screen apps are exempt.
- Removing the Home Screen app or clearing Safari's website data erases the progress on that device.
- The production build sets a strict Content-Security-Policy, bundles its own font, and makes no third-party requests.
- It asks search engines not to index the site (a `noindex` tag; the bundled `robots.txt` only takes effect if the site is ever served from a domain root).
