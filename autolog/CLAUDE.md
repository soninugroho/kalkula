# CLAUDE.md — AutoLog

Guidance for Claude Code and other contributors working on AutoLog. Read this before changing code
or docs. Specification: [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) ·
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) ·
[docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md) · [docs/IMPLEMENTATION_CHECKLIST.md](docs/IMPLEMENTATION_CHECKLIST.md).

## Repository layout

AutoLog lives entirely in `autolog/` inside the Kalkula repository and is a **separate project**:

- All AutoLog code, config, migrations and its own `package.json`/lockfile go under `autolog/`.
  Run every AutoLog command from `autolog/`. All paths below are relative to it.
- Never import from, or add dependencies to, Kalkula (`../src`, root `package.json`), and never
  change Kalkula files as part of AutoLog work.
- Kalkula's typecheck, tests and GitHub Pages deploy are scoped to the root `src/` and must stay
  that way. AutoLog CI gets its own workflow with `paths: ['autolog/**']`.

> The base spec (sections 1–18) was not available when revision 2 was written; items marked
> **[assumed core]** are placeholders. Do not build on an assumed-core detail without confirming it.

## Status

Specification only. **Do not start implementation** until docs/IMPLEMENTATION_CHECKLIST.md §0 is checked.

## Non-negotiable invariants

1. **Never fabricate numbers.** If a metric cannot be computed from verified data, return `null`
   plus a reason flag. No imputing missing fills, no default efficiencies, no guessed prices.
2. **Full-to-full only.** Cycle volume = intermediate + closing volumes; **never** the opening
   volume. No efficiency from a single or partial fill (BR-7).
3. **Aggregate as Σ distance ÷ Σ volume**, never as a mean of per-cycle km/L (BR-7.7).
4. **Only verified, non-deleted data** feeds cycles, analytics, the odometer and the ledger.
5. **Never silently commit extracted data.** OCR/AI output → `pending_review` draft → user confirms
   on the review screen → `fuel-transaction-commit`. There is no other path to `verified`.
6. **One odometer truth:** `odometer_readings`. Fuel transactions reference a reading; never add an
   odometer value column elsewhere.
7. **One money truth:** `vehicle_expenses`, `UNIQUE (source_type, source_id)`. Reports sum only the
   ledger. Never add a second place that sums fuel spend.
8. **No hardcoded prices or product specs** in code, seeds, tests-as-fixtures-for-production, or UI copy.
   Test values are fictitious and labelled as such.
9. **No secrets in the client.** AI/OCR provider keys live only in Edge Function secrets.
10. **App must work with OCR/AI off.** Every capture flow has a manual fallback.
11. **Correlation ≠ causation** in all copy about products and maintenance (BR-15).

## Code rules

- `packages/fuel-engine` is pure: no I/O, no `Date.now()`, no randomness, no framework imports.
  Pass time and config in explicitly. Every rule change gets a test named after its BR section.
- Use the decimal wrappers for money/volume/odometer. No float arithmetic on stored values.
  Rounding is explicit (half-up; rupiah 0 dp, liters 3 dp, IDR/L 2 dp).
- Bump `ENGINE_VERSION` whenever cycle or metric output can change. The nightly sweep recomputes.
- Verified fuel writes go through `fuel-transaction-commit` (one DB transaction). Clients may
  write only `draft`/`pending_review` rows directly.
- Every new table: `owner_id`, composite FK to `vehicles(id, owner_id)` if vehicle-scoped, RLS
  policies, and pgTAP tests for cross-user access.
- Schema changes go in a new migration and in docs/DATABASE_SCHEMA.md in the same PR.
- Mobile first: test the fuel form and review screen at iPhone width (390×844, WebKit).

## Commands (target, run from `autolog/`)

```bash
cd autolog
pnpm install
pnpm dev                           # PWA at http://localhost:5173
pnpm test                          # all unit tests (Vitest)
pnpm --filter fuel-engine test     # engine acceptance tests
supabase start && supabase db reset && pnpm test:db   # migrations + pgTAP
pnpm e2e -- --trace off            # Playwright (WebKit, iPhone viewport)
```

## When changing rules

1. Update docs/BUSINESS_RULES.md first (with a worked example if numeric).
2. Add/adjust the test named after that rule.
3. Implement.
4. If outputs change, bump `ENGINE_VERSION`.

## Vocabulary

| Term | Meaning |
|---|---|
| Anchor | verified full-tank fill with known odometer that opens a cycle |
| Cycle | anchor → next full-tank fill, inclusive of the closing fill's volume |
| Valid / incomplete / invalid / open | see BR-7.4 |
| Pump price | `unit_price` from the pump/receipt |
| Effective price | `net_amount ÷ volume_l` |
| Purchase cost vs consumed cost | paid during the cycle vs weighted-average estimate of fuel burned (BR-7.6) |
| Cash vs economic cost | ledger payments vs amortised/depreciation-inclusive view (BR-14.2) |
