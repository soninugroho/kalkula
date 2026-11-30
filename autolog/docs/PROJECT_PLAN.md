# AutoLog — Project Plan

> **Status:** specification, pre-implementation. Revision 2 adds **Fuel Management &
> Efficiency Intelligence** (addendum sections 19–31) as a first-class module.
>
> **Provenance note.** The base AutoLog specification (sections 1–18) was not available
> when this revision was written. Everything marked **[assumed core]** is a minimal
> reconstruction of the base product, made only so the fuel module has something concrete to
> integrate with: vehicles, odometer, service records, maintenance schedules, documents,
> notifications, vehicle issues and users. Replace those parts with the original text when it
> is merged in; the fuel module depends only on the entity contracts listed in
> [ARCHITECTURE.md §3](ARCHITECTURE.md#3-dependencies-on-the-core).

## 1. Product summary

AutoLog is a personal, mobile-first (iPhone-first) vehicle logbook. It keeps a reliable record of
what a vehicle has done (odometer), what has been done to it (service, issues), and what it costs
(fuel, maintenance, tax, insurance, tolls, parking, ownership). It then turns that record into
decisions: when to service, whether fuel efficiency is deteriorating, what the car really costs
per kilometre.

### 1.1 Priorities (in order)

1. **Accurate fuel consumption calculations.** Full-to-full only. Never fabricate a number;
   an unknown is shown as unknown, with the reason.
2. **Reliable data.** One source of truth for odometer readings and for money. Nothing
   extracted by OCR/AI is saved without explicit user confirmation.
3. **Minimal recurring cost.** Works fully with OCR/AI turned off. On-device OCR first;
   paid server-side AI only as an opt-in fallback with a monthly cap.
4. **Fast mobile data entry.** A manual fuel entry completes in ≤ 30 s on an iPhone.

### 1.2 Non-goals

- Fleet management, multi-tenant organisations, driver scoring.
- Live price scraping of retailer websites without authorisation.
- Diagnosing mechanical faults. AutoLog suggests *areas to investigate*, never diagnoses.
- Claiming that a fuel product *causes* better efficiency. All comparisons are observational.

## 2. Scope by module

| # | Module | Summary | Spec |
|---|---|---|---|
| 1–18 | Core **[assumed core]** | Users, vehicles, odometer, service records, maintenance schedules, documents, notifications, issues, basic expenses | base spec |
| 19 | Fuel transactions | CRUD for refuelling transactions with full product/station/price detail | BUSINESS_RULES §2–§4 |
| 20 | Entry & capture | Manual 30-second form, receipt/dispenser photo, odometer photo, review-and-confirm | BUSINESS_RULES §5–§6 |
| 21 | Consumption engine | Full-to-full cycles, validity rules, weighted aggregates, recalculation | BUSINESS_RULES §7–§8 |
| 22 | Price intelligence | Transaction prices + external references with source & verification | BUSINESS_RULES §9 |
| 23 | Product comparison | Per-product efficiency & cost, octane/cetane compliance, break-even, simulator | BUSINESS_RULES §10 |
| 24 | Efficiency monitoring | Baselines, sustained-deterioration alerts, link to issues/service | BUSINESS_RULES §11 |
| 25 | Maintenance impact | Before/after efficiency around service events | BUSINESS_RULES §12 |
| 26 | Fuel analytics & forecast | Spend, efficiency, frequency, budget vs actual, 12-month forecast | BUSINESS_RULES §13 |
| 27 | Total cost of ownership | Unified expense ledger, cash vs economic cost, cost per km | BUSINESS_RULES §14 |
| 28 | Database extensions | New tables, constraints, RLS | DATABASE_SCHEMA.md |
| 29 | Navigation | Home · Service · Fuel · Analytics · Garage + global quick-add | ARCHITECTURE §8 |
| 30 | Roadmap | Phase placement of fuel features | §4 below |
| 31 | Acceptance tests | Automated test matrix | IMPLEMENTATION_CHECKLIST §9 |

## 3. Key decisions (revision 2)

| Decision | Choice | Why |
|---|---|---|
| Fuel as a module, not an expense category | Own tables, engine, screens and tab; it *posts* to the shared expense ledger | Fuel has volume, odometer and product semantics that a generic expense lacks |
| Odometer source of truth | `odometer_readings` (core). Fuel transactions **reference** a reading; they never store their own copy | Prevents two different odometers for the same moment; corrections apply everywhere |
| Money source of truth | `vehicle_expenses` ledger, one row per real-world payment, `UNIQUE (source_type, source_id)` | Prevents double counting between Fuel, Service and manual expenses |
| Consumption method | Full-to-full only; derived cycles are a recomputable cache | Only method that gives a real measurement; cache can always be rebuilt |
| Aggregation | Σ distance / Σ volume over valid cycles, never mean of km/L | Mean of ratios over-weights short cycles |
| Calculation engine | Pure TypeScript package with no I/O, shared by client (preview) and server (persisted) | One implementation, unit-testable, deterministic |
| OCR | Provider interface; `off` → `on_device` → optional `server_ai` fallback | Free by default; AI keys only in server functions |
| Prices | Never seeded, never hardcoded; product specs are versioned with effective dates | Prices and specs change; history must stay true |
| Money storage | `numeric(14,2)` IDR, volume `numeric(8,3)` L, odometer `numeric(9,1)` km | Exact arithmetic; matches receipt precision |
| Stack **[assumed core]** | React + TypeScript + Vite PWA (installable on iPhone), Supabase (Postgres + RLS, Auth, Storage, Edge Functions), Vitest | Low fixed cost, RLS built in, server functions keep keys secret |

## 4. Development roadmap

Each phase ends with its acceptance tests green (IMPLEMENTATION_CHECKLIST §9) and a usable build.

### Phase 1 — Reliable logbook (MVP)

Core **[assumed core]**: auth, vehicles, odometer readings (with correction history), service
records, maintenance schedules, documents/attachments, basic notifications, issues.

Fuel (addendum §30):
- Manual fuel transaction entry (30-second form, remembered defaults, full/partial, missed-refuel flag)
- Fuel product catalog (configurable, versioned specs, no prices)
- Fuel station list (user-maintained)
- Full-to-full consumption calculation engine + cycle recalculation on edit/delete/odometer correction
- Odometer integration (fuel transaction creates/links an `odometer_readings` row)
- Volume / unit price / gross auto-calculation + reconciliation warnings
- Duplicate detection (receipt number + fuzzy match)
- Unified `vehicle_expenses` ledger (fuel posts to it)
- Fuel expenditure dashboard (spend by month, latest efficiency, cost/km, cycle list with status)
- Receipt and odometer photo **attachments** (stored, no extraction)
- New 5-tab navigation + global quick-add

### Phase 2 — Reminders & documents **[assumed core]**

Maintenance reminders by date/distance, document expiry (tax, insurance, inspection), push/in-app
notifications, CSV export/import, offline draft queue for entries made without signal.

### Phase 3 — Fuel & cost intelligence

- Fuel price benchmarking (transaction prices, external references, trends, station/brand/region comparisons)
- Fuel product comparison dashboard, octane/cetane compliance flags, break-even calculator, scenario simulator
- Fuel efficiency anomaly detection (baseline, sustained-deterioration alerts, linking to issues/service)
- Maintenance impact analysis (before/after, chart annotations)
- Fuel budget forecasting (12-month, adjustable assumptions) and budget vs actual
- Total cost of ownership dashboard (cash vs economic, cost per km, depreciation/financing optional)

### Phase 4 — Assisted capture

- Receipt OCR (printed, digital, screenshot, PDF)
- Fuel dispenser display recognition
- Odometer (instrument cluster) recognition, with ODO vs Trip A/B/range/economy disambiguation
- AI-assisted extraction via optional server-side multimodal provider (capped, opt-in)
- Advanced efficiency monitoring (condition-/product-matched baselines, seasonal views)

Phase 4 never changes the data model of Phase 1. Extraction only fills the *same* review form
the user already uses manually.

## 5. Success metrics

| Metric | Target |
|---|---|
| Median manual fuel-entry time (open quick-add → saved) | ≤ 30 s, P90 ≤ 45 s |
| Cycles shown with a km/L that fail an engine invariant (test oracle) | 0 |
| Fuel spend counted twice in TCO (ledger audit query) | 0 rows |
| App usable with OCR/AI disabled | 100 % of flows |
| Server AI cost per active user / month (when enabled) | ≤ configured cap (default IDR 15,000) |
| OCR field acceptance without edit (Phase 4, per field) | tracked, no target until baseline exists |

## 6. Risks

| Risk | Mitigation |
|---|---|
| Users forget to mark full tank / log a fill → wrong km/L | Missed-refuel flag, plausibility bounds per vehicle, cycles marked `incomplete` instead of computed |
| OCR misreads (e.g. Trip A read as ODO) | Mandatory review; ODO plausibility against last reading; ambiguous → explicit choice |
| Price/spec data drift | Versioned specs and price references with effective dates and verification status |
| Over-interpreting observational comparisons | Sample size + data-quality badges; correlation wording rules (BUSINESS_RULES §15) |
| AI cost creep | Off by default, per-user monthly cap, on-device first, image downscaling |
| Privacy of GPS and receipt images | Location only with permission; EXIF GPS stripped unless opted in; private storage bucket, RLS |

## 7. Documents

| File | Purpose |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, data flow, engine, OCR pipeline, navigation |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | Tables, constraints, indexes, RLS, triggers |
| [BUSINESS_RULES.md](BUSINESS_RULES.md) | Every calculation and validation rule, with worked examples |
| [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md) | Ordered build tasks and acceptance test matrix |
| [CLAUDE.md](../CLAUDE.md) | Working rules for coding agents and contributors |
