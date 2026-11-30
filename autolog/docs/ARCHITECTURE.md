# AutoLog — Architecture

> Revision 2: adds the Fuel Management & Efficiency Intelligence module. Parts marked
> **[assumed core]** reconstruct the base specification, which was not available; see
> PROJECT_PLAN.md provenance note.

## 1. System overview

```
┌──────────────────────────── iPhone (installable PWA) ────────────────────────────┐
│  React UI  ── 5 tabs + Quick-add ──  Capture & Review flow                       │
│     │                                   │                                        │
│  Query layer (TanStack Query)        On-device OCR (Tesseract.js WASM, lazy)     │
│     │                                   │                                        │
│  @autolog/fuel-engine  (pure TS: cycles, metrics, reconciliation, anomalies)     │
│     │  ↑ preview only — server result is authoritative                           │
│  IndexedDB: drafts + last-used defaults (never the source of truth)              │
└─────┼───────────────────────────────────────────────────────────────────────────┘
      │ HTTPS (Supabase JS, user JWT)
┌─────▼──────────────────────────── Supabase ──────────────────────────────────────┐
│ Postgres (RLS on every table)                                                    │
│   core: vehicles, odometer_readings, service_records, documents, notifications…  │
│   fuel: fuel_transactions, fuel_consumption_cycles, fuel_price_references, …     │
│   ledger: vehicle_expenses, operating_cost_budgets                               │
│ Storage: private bucket `attachments/{user_id}/…`                                │
│ Edge Functions (Deno):                                                           │
│   fuel-transaction-commit   write txn + odometer + ledger + recompute (1 DB tx)   │
│   fuel-recompute            rebuild cycles/baselines/alerts for a vehicle        │
│   ocr-extract               optional server AI fallback (keys live here only)    │
│   price-reference-import    optional, authorised official price sources          │
│ pg_cron: nightly consistency sweep (dirty vehicles, orphan drafts, OCR job TTL)  │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Stack [assumed core]:** React 19 + TypeScript + Vite, Tailwind, TanStack Query, PWA manifest
and service worker; Supabase (Postgres 16, Auth, Storage, Edge Functions, pg_cron); Vitest for
unit tests, Playwright (WebKit, iPhone viewport) for E2E.

## 2. Repository layout (target)

Everything lives under `autolog/` in the Kalkula repository, fully separate from Kalkula's own
`src/` (no shared dependencies, config or build). Paths below are relative to `autolog/`.

```
apps/web/                       PWA
  src/features/fuel/            screens, forms, hooks for the Fuel tab
  src/features/capture/         camera, upload, review screen (shared by fuel + odometer)
  src/features/analytics/       fuel analytics, product comparison, TCO
  src/features/{home,service,garage}/   [assumed core]
  src/ocr/                      OcrProvider interface + on-device provider + parsers
packages/fuel-engine/           pure TypeScript, zero dependencies, no I/O, no Date.now()
  src/reconcile.ts              volume × price = gross, discounts, tolerance
  src/cycles.ts                 full-to-full cycle builder + validity
  src/metrics.ts                km/L, L/100km, prices, cost per km, aggregates
  src/consumedCost.ts           weighted-average tank-inventory estimate of consumed-fuel cost
  src/duplicates.ts             duplicate scoring
  src/anomaly.ts                baselines + sustained-deterioration detector
  src/maintenanceImpact.ts      before/after windows
  src/forecast.ts               12-month projection
  src/tco.ts                    cost-per-km, cash vs economic
  src/__tests__/                acceptance tests (IMPLEMENTATION_CHECKLIST §9)
packages/ocr-parsers/           receipt / dispenser / odometer text → candidate fields (pure)
supabase/migrations/            SQL from DATABASE_SCHEMA.md
supabase/functions/             edge functions above (import fuel-engine)
package.json, pnpm-workspace.yaml  AutoLog's own workspace root (independent of Kalkula's)
.github → root .github/workflows/autolog.yml with paths: ['autolog/**']
```

## 3. Dependencies on the core

The fuel module uses only these core contracts. If the base spec differs, adapt the adapters, not
the engine.

| Core entity | Used for | Contract the fuel module needs |
|---|---|---|
| `profiles` (users) | ownership, RLS | `id = auth.uid()` |
| `vehicles` | everything | `id, owner_id`; fuel adds `fuel_tank_capacity_l`, OEM min RON/cetane, plausibility bounds |
| `odometer_readings` | single odometer truth | one row per observation, `status` (`active`/`superseded`/`rejected`), correction chain |
| `documents` | attachments | private storage path, mime, sha256 |
| `service_records` | maintenance impact, TCO | date, odometer reading, category, cost → posts to `vehicle_expenses` |
| `vehicle_issues` | anomaly linking | id, vehicle, status |
| `notifications` | alerts | in-app notification row |

## 4. Fuel module components

### 4.1 Fuel transactions (write path)

All creates/edits/deletes of verified fuel transactions go through **one server entry point**,
`fuel-transaction-commit`, which runs in a single Postgres transaction:

1. Validate the payload with the same zod schema the client uses (shared package).
2. Reconcile volume / unit price / gross / discount / net (BUSINESS_RULES §3). Hard errors abort.
3. Run duplicate checks (BUSINESS_RULES §4). A soft match needs `duplicate_override = true` with a reason.
4. Upsert the linked `odometer_readings` row (`source = 'fuel_transaction'`). Monotonicity is
   checked against neighbouring active readings; a violation is a hard error unless the user is
   explicitly recording an odometer correction.
5. Upsert the `vehicle_expenses` row (`source_type = 'fuel_transaction'`, `UNIQUE (source_type, source_id)`).
6. Recompute cycles for the vehicle from the **earliest affected anchor** (BUSINESS_RULES §8.3),
   then baselines and alerts for that vehicle.
7. Write `audit_log` rows (before/after JSON).

Drafts (`verification_status IN ('draft','pending_review')`) may be written directly by the client
under RLS, because they never touch the odometer, the ledger or the cycles.

A Postgres trigger also marks `vehicles.fuel_recalc_required_at` on any change to
`fuel_transactions` or `odometer_readings`. This is a safety net for writes that bypass the function,
such as manual SQL or a future import. The nightly sweep and the next read both honour it.

### 4.2 Consumption engine (`@autolog/fuel-engine`)

Pure functions, deterministic and side-effect free:

```ts
buildCycles(txns: VerifiedFuelTxn[], vehicle: VehicleFuelProfile, cfg: EngineConfig): Cycle[]
aggregate(cycles: Cycle[], filter?: CycleFilter): { distanceKm, volumeL, kmPerL|null, lPer100km|null, n }
reconcile(input: AmountInput, cfg): ReconcileResult        // fills the 3rd of volume/price/gross
consumedCostEstimate(cycles, tankCapacityL): Map<cycleId, number|null>
detectAnomaly(cycles, settings): AnomalyResult
maintenanceImpact(cycles, event, settings): ImpactResult
forecast(history, assumptions): MonthlyForecast[]
```

- Money and volume use a decimal type (`decimal.js-light`, wrapped) and never JS floats for stored values.
- Every output metric is `number | null` and carries `reasons: QualityFlag[]`. `null` means
  "not computable", and the UI shows the reason instead of a number.
- `ENGINE_VERSION` is stored on each persisted cycle. A version bump triggers a full recompute in the nightly sweep.
- The client runs the same engine for instant previews, for example "this fill closes a cycle:
  ≈ 13.3 km/L". The persisted server result is authoritative.

### 4.3 Capture & extraction pipeline

```
 capture/upload ─► preprocess (client) ─► OcrProvider.extract() ─► parsers ─► candidates
      │                │                       │                                │
      │   downscale ≤1600px, HEIC→JPEG,        │ provider chain per user setting│
      │   strip EXIF GPS unless opted in,      │ off | on_device | server_ai    │
      │   sha256 for duplicate check           ▼                                ▼
      └──► upload original to Storage ──► ocr_extraction_jobs row ──► Review screen (editable)
                                                                            │ user confirms
                                                                            ▼
                                                              fuel-transaction-commit
```

**Provider interface** (`apps/web/src/ocr/types.ts`):

```ts
interface OcrProvider {
  id: 'on_device_tesseract' | 'server_ai' | string;
  isAvailable(): Promise<boolean>;
  extract(img: PreparedImage, kind: 'receipt'|'dispenser'|'odometer'|'payment_screenshot'|'pdf'):
    Promise<RawExtraction>;          // text blocks with boxes + optional structured fields
}
```

- **off**: capture still works; images are attached and the form is filled manually.
- **on_device** (default when enabled): Tesseract.js with `ind+eng` traineddata, loaded lazily and
  cached by the service worker. Text goes through `@autolog/ocr-parsers` with Indonesian receipt
  patterns: `Liter`, `Harga/Ltr`, `Total`, `No. Nota`, SPBU code `\d{2}\.\d{3}\.\d{2,3}`, product
  names from the user's catalog, and dates in `dd/mm/yyyy` / `dd-mm-yy` format.
- **server_ai** (opt-in fallback): the client sends the storage path, not the image bytes, to the
  `ocr-extract` Edge Function. The function reads the image with the service role, calls the
  configured multimodal provider adapter (model and API key come from function secrets), and asks
  for strict JSON per field with a confidence score. It enforces the per-user monthly cap and
  records cost in `ocr_extraction_jobs`. **No API key ever reaches the client bundle.**
- The fallback runs only when on-device confidence is below threshold on required fields and the
  user enabled `server_ai`. The fallback is never silent: the review screen shows "read by AI service".
- Odometer kind: the parser returns *all* numeric candidates labelled `odo | trip_a | trip_b |
  range | economy | unknown`. Selection rules are in BUSINESS_RULES §6.3.

**Never silently commit.** The extraction output only populates the review form, a job row and
`pending_review` drafts. Only `fuel-transaction-commit` with `confirmed_by_user = true` creates a
verified transaction.

### 4.4 Price intelligence

- Transaction prices come from verified `fuel_transactions`: pump `unit_price` (market signal) and
  `net_amount / volume` (effective price paid).
- `fuel_price_references` holds official, observed and unverified references with source URL,
  region, effective dates and verification status.
- Optional `price-reference-import` function: one adapter per **authorised** official source
  (configured, disabled by default). It inserts rows with `source_kind = 'official_published'`,
  `verification_status = 'unverified'` until a parse check or the user confirms them. No scraping
  of sources whose terms forbid it.
- SQL views compute latest, min/max, volume-weighted average, monthly trends and comparisons
  (DATABASE_SCHEMA §7).

### 4.5 Analytics, monitoring, forecasting

All read-side analytics are SQL views over verified data plus engine functions on the client for
interactive what-ifs (simulator, break-even, forecast assumptions). Persisted derived data:

| Derived table | Written by | Recomputed when |
|---|---|---|
| `fuel_consumption_cycles` | `fuel-recompute` | txn/odometer change, engine version bump |
| `fuel_efficiency_baselines` | `fuel-recompute` | cycles change, settings change |
| `fuel_efficiency_alerts` | `fuel-recompute` | new baseline evaluation; never deleted, only state-changed |

### 4.6 Expense ledger & TCO

`vehicle_expenses` is the **only** table that TCO and budget reports sum. Fuel transactions and
service records post to it via `source_type/source_id` and cannot be edited there. Manual
expenses (tax, insurance, parking, tolls…) are native ledger rows. Economic-only items
(depreciation, opportunity cost) are **not** ledger rows. They are computed in `tco.ts` from
vehicle settings and labelled "economic, non-cash".

## 5. Data flow examples

**Manual fill-up (Phase 1):** Quick-add → Fuel form prefilled (last vehicle/product/station) →
user enters odometer, liters *or* total, toggles full → live reconciliation & cycle preview →
Save → `fuel-transaction-commit` → response includes updated cycle → toast "Cycle closed: 13.3 km/L
(600 km)" or "Partial fill recorded — efficiency available after next full tank".

**Receipt scan (Phase 4):** Quick-add "Scan fuel receipt" → camera → optional second photo of the
cluster → on-device OCR → review screen with confidence highlights → user fixes and confirms →
same commit path. Attachments are linked to the transaction and the job row is kept for audit.

**Historical edit:** user changes the odometer on a fill from three months ago →
commit recomputes from the full-tank anchor before that fill → cycles after it are replaced, and
baselines/alerts are re-evaluated. An alert whose evidence disappears moves to `superseded`, with
the reason recorded.

## 6. Security & privacy

- RLS on every table. Ownership is `owner_id = auth.uid()`, enforced via composite FKs
  `(vehicle_id, owner_id) → vehicles(id, owner_id)`, so a row cannot point at someone else's vehicle.
- Derived tables are `SELECT`-only for users and written by `security definer` functions or by the service role.
- Storage bucket is private. Images are served through signed URLs that live 10 minutes.
- GPS is captured only after an explicit in-app opt-in **and** the browser permission. Coordinates
  are rounded to 4 decimals (~11 m) and can be cleared. EXIF GPS is stripped from uploads unless opted in.
- Secrets (AI provider keys, official-source credentials) exist only as Edge Function secrets.
  CI fails if the client bundle contains known key prefixes.
- AI processing is opt-in and discloses that images leave the device. Jobs retain extracted JSON,
  not provider logs.

## 7. Cost model

| Item | Default | Recurring cost |
|---|---|---|
| Hosting | Supabase free/pro tier + static PWA hosting | fixed, low |
| OCR | on-device Tesseract.js | 0 |
| Server AI | **off**; opt-in, monthly cap per user (default IDR 15,000), downscaled images, single call per image | bounded |
| Maps/geocoding | none: nearest station chosen from the user's own station list by GPS distance | 0 |
| Official price feeds | none by default | 0 |

## 8. Navigation & UX

### 8.1 Bottom navigation (mobile)

| Tab | Contents |
|---|---|
| **Home** | Vehicle switcher, next maintenance due, latest efficiency + trend, open alerts, month spend vs budget, quick links to Maintenance Schedules |
| **Service** | Service history, **maintenance schedules**, issues, maintenance impact (Phase 3) |
| **Fuel** | Transaction list (with cycle grouping and status chips), cycles, prices, products, stations |
| **Analytics** | Fuel analytics, product comparison, price intelligence, TCO, budgets, forecast |
| **Garage** | Vehicles, vehicle settings (tank capacity, OEM fuel spec, plausibility bounds), documents, app settings (OCR mode, thresholds, privacy) |

### 8.2 Global quick-add

A floating "+" button, visible on all tabs, opens a bottom sheet with: Add service record ·
**Add fuel transaction** · **Scan fuel receipt** · **Scan odometer** · Update odometer · Add vehicle
expense · Report vehicle issue. Scan items hide behind a "Phase 4" flag until enabled. They fall
back to "attach photo + manual form" when OCR is off.

### 8.3 30-second fuel form (iPhone)

Single screen, thumb-reachable, no scrolling for the common case:

1. Vehicle chip (remembered) · product chip (remembered per vehicle) · station chip (remembered, or nearest if GPS on)
2. **Odometer** (numeric keypad, prefilled hint = last + average daily km × days; hint is placeholder text, never a value)
3. **Liters** | **Total paid**: user enters any two of liters / price per liter / total; the third is computed and labelled "calculated"
4. **Full tank** toggle (default = last choice for this vehicle) · Driving condition segmented control (city / highway / mixed, remembered)
5. Save. Everything else sits under "More details": discount, cashback, payment method, receipt no.,
   octane, notes, missed-refuel flag, attachments, location.

Date/time defaults to now and can be edited inline. Inputs use `inputmode="decimal"` and handle
the Indonesian comma decimal separator (`23,45`) and thousands dot (`303.678`) without ambiguity
(BUSINESS_RULES §3.5).

### 8.4 Review screen (capture)

Top: image carousel (pinch to zoom; tapping a field highlights its source box). Below: the same
form as 8.3. Field states: ✅ confident · ⚠️ low confidence/inconsistent (amber, must be touched
or confirmed) · ❌ missing (required). The odometer shows candidate chips (ODO 45,210 · Trip A 312.4 ·
Range 210) when ambiguous. "Confirm & save" stays disabled until all ⚠️ and ❌ fields are resolved.

## 9. Testing strategy

- **Engine:** table-driven Vitest suites with hand-computed oracles, plus property tests
  (fast-check). Properties: aggregated km/L equals Σd/Σv, a cycle never includes its opening
  volume, recomputation is idempotent, and the result does not depend on insertion order.
- **Database:** pgTAP tests for constraints and RLS (user A cannot read or write user B's rows; derived tables are not writable).
- **Functions:** Deno tests for commit atomicity (a failure in step 6 rolls back steps 3–5).
- **E2E:** Playwright WebKit, iPhone 15 viewport: the 30-second form, the review screen gate, and duplicate warnings.
- **OCR parsers:** a fixture corpus of anonymised receipt/dispenser/cluster images with expected fields, scored per field.
