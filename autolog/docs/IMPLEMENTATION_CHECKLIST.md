# AutoLog — Implementation Checklist

> Revision 2. Ordered so that each block can be merged on its own. `BR-x` = BUSINESS_RULES
> section; `DB §x` = DATABASE_SCHEMA section. Nothing in this list starts until the revised
> architecture is approved.

Legend: ☐ to do · **P1/P3/P4** = roadmap phase · 🧪 = has acceptance tests in §9.

## 0. Gate

- ☐ Architecture review of ARCHITECTURE.md, DATABASE_SCHEMA.md and BUSINESS_RULES.md signed off
- ☐ Merge the original base spec (sections 1–18) and reconcile every **[assumed core]** item
- ☐ Confirm stack (React/Vite PWA + Supabase) or adapt the adapters (engine is stack-agnostic)

## 1. Foundations (P1)

- ☐ Workspace inside `autolog/` (own `package.json`, lockfile, tsconfig): `apps/web`, `packages/fuel-engine`, `packages/ocr-parsers`, `supabase/`
- ☐ Separate CI workflow `.github/workflows/autolog.yml` triggered only by `autolog/**`; Kalkula's deploy workflow unchanged
- ☐ Decimal wrapper (`Money`, `Liters`, `Km`) in fuel-engine; lint rule banning `number` arithmetic on stored amounts
- ☐ Shared zod schemas for fuel transaction payloads (client + Edge Functions)
- ☐ Indonesian number parser (BR-3.5) 🧪
- ☐ CI: typecheck, unit tests, pgTAP, bundle secret scan (fail on key-like strings)

## 2. Database (P1) — DB §2–§13

- ☐ Enums
- ☐ `vehicles` fuel columns + `(id, owner_id)` unique; `odometer_readings` correction chain/reset
- ☐ `fuel_products`, `fuel_product_specs` (no-overlap exclusion), `fuel_stations`
- ☐ `fuel_transactions` with all CHECKs and partial unique indexes; `fuel_transaction_attachments`; `documents.sha256`
- ☐ `vehicle_expenses` (+ `UNIQUE (source_type, source_id)`), `operating_cost_budgets`, `vehicle_economic_settings`
- ☐ Backfill existing core expenses into the ledger (`source_type='import'`), with a reconciliation report
- ☐ Derived: `fuel_consumption_cycles`, `fuel_cycle_transactions`
- ☐ `user_fuel_preferences`
- ☐ RLS on every table + pgTAP cross-user tests 🧪
- ☐ Triggers: recalc marker, verified-row guard, odometer monotonic backstop, audit log, updated_at
- ☐ Seed shared product catalog: names + fuel types, spec versions `unverified`, **no prices**

## 3. Fuel engine (P1) — BR-3, BR-4, BR-7, BR-8

- ☐ `reconcile()`: two-of-three, rounding, tolerance bands 🧪
- ☐ `scoreDuplicates()` 🧪
- ☐ `buildCycles()` + validity flags + mixed/condition attribution 🧪
- ☐ `metrics` + `aggregate()` (Σd/Σv) 🧪
- ☐ `consumedCostEstimate()` (BR-7.6) 🧪
- ☐ Property tests: order independence, idempotence, opening volume never counted, aggregate = Σd/Σv 🧪
- ☐ `ENGINE_VERSION` constant + changelog

## 4. Write path (P1)

- ☐ Edge Function `fuel-transaction-commit` (validate → reconcile → duplicates → odometer → ledger → recompute → audit, one DB transaction) 🧪
- ☐ Edge Function `fuel-recompute` (per vehicle; cycles; later baselines/alerts)
- ☐ Odometer commit/correction flow shared with "Update odometer" quick-add 🧪
- ☐ Soft delete/reject → ledger row soft-deleted, cycles recomputed 🧪
- ☐ Nightly pg_cron sweep (dirty vehicles, engine version)

## 5. UI (P1)

- ☐ Bottom navigation: Home · Service · Fuel · Analytics · Garage; maintenance schedules reachable from Home and Service
- ☐ Global quick-add sheet (7 actions; scan actions fall back to attach + manual when OCR off)
- ☐ 30-second fuel form (ARCHITECTURE §8.3): remembered vehicle/product/station/condition/full-tank, live two-of-three calc, reconciliation banner, cycle preview
- ☐ Duplicate dialog (hard block / soft override with reason)
- ☐ Fuel tab: transaction list grouped by cycle, status chips (valid/incomplete/invalid/open) with fix-it hints
- ☐ Product catalog & spec versions screen; stations screen
- ☐ Attachments: camera / library / PDF, multiple per transaction, EXIF GPS stripping, sha256
- ☐ Fuel expenditure dashboard: monthly spend, latest & aggregate efficiency, cost/km, cycles
- ☐ Garage → vehicle fuel settings: tank capacity, fuel type, OEM min RON/cetane + source, plausibility bounds
- ☐ E2E: manual entry ≤ 30 s scripted path on iPhone viewport 🧪

## 6. Intelligence (P3)

- ☐ Price references CRUD with kind/source/region/effective dates/verification (BR-9.1)
- ☐ Views: `v_fuel_price_points`, `v_fuel_price_stats`, `v_fuel_price_monthly` 🧪
- ☐ Price intelligence screens (latest/min/max/VWAP/trend, brand/product/station/region)
- ☐ Optional `price-reference-import` adapter framework (disabled by default)
- ☐ Product comparison dashboard (BR-10.1/10.2), sample & quality badges, condition-mix warning
- ☐ OEM compliance flags (BR-10.4) 🧪
- ☐ Break-even calculator + scenario simulator (BR-10.5/10.6) 🧪
- ☐ Monitoring: `fuel_monitoring_settings`, `fuel_efficiency_baselines`, `fuel_efficiency_alerts`; `detectAnomaly()` 🧪
- ☐ Alerts UI: in-app notification, acknowledge/link to issue or service/resolve/dismiss, hints (BR-11.5)
- ☐ Maintenance impact (BR-12) + chart annotations 🧪
- ☐ Fuel analytics dashboard (BR-13.1), reliable distance (BR-13.2) 🧪
- ☐ Budgets + budget vs actual; 12-month forecast with adjustable assumptions (BR-13.3) 🧪
- ☐ TCO dashboard: cash vs economic, cost/km, depreciation & financing interest (BR-14) 🧪

## 7. Assisted capture (P4)

- ☐ `OcrProvider` interface; `off` provider; settings UI (`ocr_mode`, AI cap, privacy disclosure)
- ☐ Client preprocessing: HEIC→JPEG, downscale ≤ 1600 px, EXIF strip, sha256
- ☐ On-device Tesseract.js (`ind+eng`), lazy-loaded, cached by service worker
- ☐ `ocr-parsers`: receipt, dispenser, payment screenshot, PDF text layer, odometer candidates with labels 🧪
- ☐ `ocr_extraction_jobs` lifecycle, 30-day expiry, `user_corrections` diff
- ☐ Review screen: confidence states, candidate chips, source-box highlight, confirm gate (BR-6) 🧪
- ☐ Edge Function `ocr-extract` (server AI adapter, secrets, cap enforcement, strict JSON) 🧪
- ☐ Parser fixture corpus + per-field accuracy report in CI
- ☐ Advanced monitoring: condition/product-matched baselines on by default, seasonal view

## 8. Non-functional

- ☐ Works offline for draft entry; sync on reconnect (P2)
- ☐ App fully functional with OCR/AI disabled (E2E run with `ocr_mode='off'`) 🧪
- ☐ Accessibility: 44 pt targets, Dynamic Type, VoiceOver labels on the fuel form and review screen
- ☐ Performance: fuel form interactive < 1 s on mid-range iPhone; recompute of 500 transactions < 200 ms
- ☐ Privacy: location opt-in, EXIF handling, signed URLs, AI disclosure

## 9. Acceptance test matrix (addendum §31)

All engine tests live in `autolog/packages/fuel-engine/src/__tests__/` and are named after the rule, e.g.
`BR-7.3a full-to-full with two partials`. Expected values come from BUSINESS_RULES examples
and are hand-computed.

| # | Area | Test cases (minimum) | Rule |
|---|---|---|---|
| 1 | Full-to-full cycles | T1→T4 example = 600 km / 45 L / 13.333 km/L / 7.5 L/100 / 750 per km; opening volume excluded; open trailing cycle has no metrics; partials before the first full are ignored | BR-7.2, 7.3a |
| 2 | Multiple partial refills | 0, 1, 5 partials between fulls; partial-only history → no efficiency; single partial never yields km/L | BR-7.3, 7.4 |
| 3 | Missing refuelling records | `missed_previous_refuel` on intermediate and on closing → `incomplete`; neighbouring cycles unaffected; unverified draft inside window → `incomplete` | BR-7.4a |
| 4 | Mixed fuel products | opening Pertalite + Pertamax partial → mixed, excluded from product benchmark, included in vehicle aggregate; minor-mix attribution rule | BR-7.5a, 10.1 |
| 5 | Price & volume reconciliation | V,P→G; G,P→V; G,V→P with rounding; three-value Δ within τ / warning band / hard error | BR-3.1, 3.2 |
| 6 | Discounts & rounding | gross/discount/net constraint; effective vs pump price; cashback doesn't change net; rupiah rounding half-up; Indonesian number formats | BR-3.3, 3.5 |
| 7 | Weighted efficiency | aggregate 700/57.5 = 12.174 ≠ mean 10.667; property test aggregate = Σd/Σv | BR-7.7a |
| 8 | Historical corrections | edit odometer, edit volume, toggle full flag, delete anchor, reject txn → cycles equal a full recompute; unchanged cycle ids stable; affected alerts superseded | BR-8 |
| 9 | Odometer synchronisation | commit creates exactly one reading; links an existing ±10 min/±1 km reading; monotonic violation rejected; correction supersedes and moves FK; reset splits cycles | BR-2.3 |
| 10 | Duplicate receipt detection | hard unique per station+receipt (normalised); soft by time/volume/amount; image sha256; override requires reason; unresolved soft dup → cycle incomplete | BR-4 |
| 11 | OCR extraction validation | no path from extraction to `verified` without confirm; ODO vs Trip A/B/range/economy candidates; ambiguous → empty + chips; out-of-range ODO rejected; reconciliation applied to extracted triple; app works with `ocr_mode='off'` | BR-6 |
| 12 | Fuel cost per km | purchase basis 750/km (BR-7.3a); consumed-basis estimate 789.71 vs 825.00 (BR-7.6a); null when capacity unknown | BR-7.3, 7.6 |
| 13 | Anomaly detection | BR-11.3a alerts at −16.9 %; BR-11.3b single outlier no alert; insufficient baseline no alert; scope fallback; dedupe one open alert; supersede on edit | BR-11 |
| 14 | Total operating cost | BR-14.3a: 3,341.67 / 1,508.33 / 3,591.67 / 4,508.33 per km; unreliable distance → per-km null; amortised annual tax | BR-14 |
| 15 | No duplicate expense recognition | fuel commit posts one ledger row; edit updates same row; delete soft-deletes it; second post for same source rejected by unique index; manual fuel expense warning; financing principal excluded | BR-14.4 |
| 16 | Maintenance impact | BR-12a +8.3 %; straddling cycle excluded; insufficient side → no % | BR-12 |
| 17 | Forecast | BR-13.3a 454,533.33/month; missing input → no forecast; overrides respected | BR-13.3 |
| 18 | Break-even | BR-10.5a 15.6 km/L and 10,833.33/L | BR-10.5 |
| 19 | RLS | user B cannot read/write user A's fuel rows; cannot insert txn on A's vehicle id; cannot write derived tables; cannot verify directly | DB §11 |
| 20 | Commit atomicity | forced failure after ledger step rolls back odometer + txn + ledger | ARCH §4.1 |
