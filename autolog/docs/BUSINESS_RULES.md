# AutoLog — Business Rules

> Revision 2: Fuel Management & Efficiency Intelligence. Section numbers here are referenced
> from the other documents and from test names (`BR-7.3` etc.). All money values in examples are
> **fictitious test values**, not real fuel prices.
>
> Defaults written as `name = value` are configurable and live in `fuel-engine/src/config.ts`
> (engine) or `fuel_monitoring_settings` / `user_fuel_preferences` (per user/vehicle).

## 1. Global principles

1. **Never fabricate.** A metric that cannot be computed from verified data is `null` and is
   shown with its reason, for example "Efficiency available after your next full tank". No
   imputation, interpolation of missing fills, or defaults posing as measurements.
2. **Only verified data counts.** Calculations, analytics, the ledger and the odometer use only
   `verification_status = 'verified'` and `deleted_at is null`.
3. **Single sources of truth.** Odometer values come from `odometer_readings`. Money comes from
   `vehicle_expenses`. Other tables reference them; they never copy them.
4. **The user has the last word.** Every suggested, remembered or extracted value can be
   overridden before saving.
5. **Observational, not causal.** Comparisons describe what was observed (§15).
6. **No hardcoded prices or specs.** Prices come from transactions or dated references. Product
   specs are versioned by effective date.

## 2. Fuel transaction

### 2.1 Required fields to verify

| Field | Required to verify | Notes |
|---|---|---|
| vehicle | ✅ | remembered |
| transacted_at | ✅ | defaults to now; may not be > now + 10 min |
| product | ✅ | remembered per vehicle; snapshots `fuel_type` and the spec version effective on that date |
| volume_l, unit_price, gross_amount | ✅ (all three, any two entered) | §3 |
| discount_amount | default 0 | §3.3 |
| net_amount | derived = gross − discount | §3.3 |
| is_full_tank | ✅ | default = last choice for this vehicle |
| odometer | strongly recommended | missing → allowed, flagged, breaks cycles (§7.4) |
| station, receipt no., payment method, condition, octane/cetane, notes, location, attachments | optional | |
| missed_previous_refuel | default false | "I didn't log at least one fill before this one" |

### 2.2 Field semantics

- **driving_condition** describes the driving done **since the previous fill**, i.e. the
  driving that consumed the fuel this fill replaces. `unknown` is allowed.
- **ron / cetane_number** on the transaction is what the pump or receipt showed. If empty, the
  product spec version effective on `transacted_at` applies. A transaction may carry either an
  octane or a cetane rating, never both.
- **fuel_type mismatch:** if the product's fuel type is incompatible with
  `vehicles.primary_fuel_type` (e.g. diesel into a gasoline vehicle), show a blocking
  confirmation: "This product is diesel; your vehicle is set to gasoline. Save anyway?"
- **location:** captured only when both the in-app opt-in and the OS permission are on. Stored to 4 decimals.

### 2.3 Odometer rules

1. A verified transaction with an odometer value creates or links **one** `odometer_readings` row
   (`source = 'fuel_transaction'`). If an active reading exists for the same vehicle within ±10 min
   and ±1 km, link to it instead of creating a duplicate.
2. **Monotonicity:** the value must be ≥ the closest earlier active reading and ≤ the closest
   later one, both ordered by `observed_at`. A violation is a hard error offering two choices:
   fix this value, or record an **odometer correction** of the other reading. A correction creates
   a new reading that supersedes the old one, with a mandatory reason.
3. Equal consecutive values are allowed (top-up without driving) and flagged `zero_distance`.
4. **Plausibility warning (not blocking):** implied distance ÷ elapsed days > `max_km_per_day = 1500`.
5. `is_odometer_reset` (cluster replacement or rollover) starts a new odometer segment. No cycle,
   distance or cost-per-km may span a reset.
6. Editing a transaction's odometer edits its linked reading through the correction mechanism.
   The previous value is kept as `superseded`, so history is auditable.

## 3. Amounts: volume, unit price, gross, discount, net

### 3.1 Two-of-three auto-calculation

Given any two of `volume_l (V)`, `unit_price (P)`, `gross_amount (G)`:

| Entered | Calculated | Rounding |
|---|---|---|
| V, P | G = V × P | round half-up to whole rupiah |
| G, P | V = G ÷ P | round half-up to 3 decimals (L) |
| G, V | P = G ÷ V | round half-up to 2 decimals (IDR/L) |

The calculated field is labelled "calculated" and recorded in `amount_source`. The user can
overwrite it, which turns it into "entered" and triggers §3.2.

### 3.2 Reconciliation (when all three are entered or extracted)

`Δ = |G − V × P|`, tolerance `τ = max(amount_tolerance_idr = 100, amount_tolerance_pct = 0.2 % × G)`.

| Condition | Result |
|---|---|
| Δ ≤ τ | accept, flag `rounding_within_tolerance` if Δ > 0 |
| τ < Δ ≤ 2 % × G | **warning**: "Liters × price differs from total by Rp X." User must confirm or correct. Flag `reconciliation_confirmed` |
| Δ > 2 % × G | **hard error**: probably a mis-typed or mis-extracted value. Highlight the field with lowest confidence (OCR) or ask which one is wrong |

Typical causes to suggest (wording only): price changed during the day, discount printed inside
the total, OCR digit confusion (`8↔3`, `1↔7`, missing decimal comma).

**Example (BR-3.2a):** V = 23.450 L, P = 12,950 → V × P = 303,677.5; receipt G = 303,678 → Δ = 0.5 ≤ τ → accepted.

**Example (BR-3.1a):** G = 250,000, P = 12,500 → V = 20.000 L (calculated).

### 3.3 Discounts, cashback, net

- `gross_amount` = pump value before any discount. `discount_amount` = reduction at the point of
  sale (promo, voucher, loyalty points redeemed). `net_amount = gross − discount` (DB constraint).
- `cashback_amount` = rebate received **later** (e-wallet cashback). It does not change
  `net_amount`; it posts to the ledger as `rebate_amount`.
- If a receipt shows only the discounted total, the user enters it as net. The UI then asks for
  the discount or the pump price so that gross can be derived. **Unit price is always the pump
  price**, so price intelligence is not polluted by personal promotions.
- `discount_amount ≤ gross_amount`; `net_amount ≥ 0`.
- **Effective price paid** = `net_amount ÷ volume_l`. **Pump price** = `unit_price`.

**Example (BR-3.3a):** V = 20.000, P = 15,000, G = 300,000, discount 15,000 → net 285,000; effective price 14,250/L; pump price 15,000/L.

### 3.4 Plausibility

- `volume_l ≤ fuel_tank_capacity_l × 1.05` when capacity is known; otherwise a warning above 120 L for cars.
- `unit_price` deviating more than 30 % from the user's last verified price for the same product
  → warning, never blocking (prices do change).

### 3.5 Number input (Indonesian formats)

| Field | Input | Parsed |
|---|---|---|
| volume | `23,45` / `23.45` / `23,450` | 23.450 (single separator = decimal; volumes are < 1000) |
| amount / price | `303.678` / `303,678` / `303678` | 303,678 (separator followed by exactly 3 digits = thousands) |
| amount / price | `12.950,50` | 12,950.50 |
| amount / price | `12950,5` | 12,950.50 (comma followed by 1–2 digits = decimal) |

Anything else is rejected with an inline message, never guessed.

## 4. Duplicate detection

| Level | Rule (same owner, not deleted, not rejected) | Effect |
|---|---|---|
| **Hard** | same `station_id` + same normalised `receipt_number` (trim, upper, strip spaces) | block; offer to open the existing transaction |
| Soft | same vehicle, \|Δ time\| ≤ 2 h, \|Δ volume\| ≤ 1 %, \|Δ net\| ≤ IDR 1,000 | "Looks like a duplicate of …" → user must choose *Not a duplicate* (reason stored, `duplicate_override`) or discard |
| Soft | same `receipt_number` at a different/unknown station | as above |
| Soft | an attachment with the same sha256 already linked to another transaction | as above |
| Soft | manual ledger expense `category='fuel'` within ±24 h of a verified fuel txn with \|Δ amount\| ≤ IDR 1,000 | warn: "This fuel purchase may already be recorded in Fuel" |

A soft duplicate that was not overridden and is still pending makes the surrounding cycle
`incomplete` with flag `suspected_duplicate` (§7.4).

## 5. Data entry methods

### 5.1 Manual (Phase 1)

- Target ≤ 30 s. Prefill vehicle (last used), product (last for the vehicle), station (last
  used, or nearest saved station within 300 m if GPS is opted in), driving condition and the
  full-tank toggle (last for the vehicle).
- Prefills are **suggestions**. All are editable on the main screen, without opening "More details".
- The odometer is never prefilled with a value, only a placeholder hint.
- Saving a manual entry = explicit confirmation → `verified`, `entry_method = 'manual'`.
- Drafts autosave to IndexedDB every 2 s, so an interrupted entry is restored.

### 5.2 Photo-assisted (attachment Phase 1, extraction Phase 4)

- Sources: camera (`capture="environment"`), photo library, files (PDF).
- Multiple images per transaction. Each is tagged with an `attachment_kind`.
- With OCR off, images are just attached and the form is manual.

## 6. Extraction workflow (Phase 4)

### 6.1 Steps (mandatory order)

1. Capture/upload → 2. extract (on-device; optional AI fallback) → 3. editable review screen →
4. highlight missing / inconsistent / low-confidence → 5. validate amounts (§3), odometer (§2.3,
§6.3), duplicates (§4) → 6. **explicit user confirmation** → 7. save verified transaction +
original attachments → 8. update odometer history → 9. recompute cycles and metrics (§8).

**Never silently commit.** Extracted data only ever creates `pending_review` drafts. No code path
moves `pending_review` → `verified` without a user action in the review screen.

### 6.2 Confidence

- Field confidence ≥ `ocr_accept_confidence = 0.90` and consistent with §3 → ✅ (still editable).
- Below that, or inconsistent → ⚠️ must be touched or explicitly confirmed.
- Required and missing → ❌.
- AI fallback is used only if enabled, under the monthly cap, and when a required field is ⚠️/❌ after on-device OCR.

### 6.3 Odometer photo rules

1. The extractor returns all numeric candidates with labels `odo`, `trip_a`, `trip_b`, `range`,
   `economy`, `unknown`, using text cues (`ODO`, `TRIP A/B`, `km` + range icon, `km/L`, `L/100km`)
   and format cues (trip values usually have one decimal and are small).
2. A candidate qualifies as the lifetime odometer only if:
   label = `odo`, **or** it is the only integer candidate ≥ last known active reading and ≤ last
   reading + `max_km_per_day × days_elapsed + 50`.
3. Exactly one qualifying candidate with confidence ≥ 0.90 → prefilled ✅.
4. Zero or several qualifying candidates, or a qualifying candidate below 0.90 → **ambiguous**. The
   field stays empty with candidate chips. The user must pick a chip or type a value (§2.3 rules apply).
5. Trip/range/economy values are never stored as the odometer. Dashboard economy may be shown on
   the review screen as "dashboard estimate" for reference only. It is never used in calculations.

### 6.4 Receipt / dispenser rules

- Dispenser photos usually show V, P and G but no receipt number or station. The station comes
  from the remembered or nearest station.
- Payment screenshots give net amount, time and merchant only. Volume must come from another
  image or manual input.
- Date parsing assumes Indonesian order (`dd/mm/yyyy`). A date in the future or more than 1 year ago → ⚠️.
- Product names are matched against the user's catalog (fuzzy, case-insensitive). An unknown
  product leaves the field ❌ with "Add new product" offered. Products are never created automatically.

## 7. Full-to-full consumption cycles

### 7.1 Definitions

- **Anchor:** a verified full-tank transaction with known odometer.
- **Cycle:** from an anchor (opening) up to and including the next verified full-tank
  transaction (closing), with every verified transaction in between (intermediate partial fills).
- **Distance** = closing odometer − opening odometer.
- **Cycle volume** = Σ volume of intermediate + closing transactions. **The opening volume is
  excluded**: it filled the tank *before* the cycle's driving.
- **Purchase cost** = Σ `net_amount` of the same transactions (gross kept separately).

### 7.2 Construction algorithm (reference implementation: `buildCycles`)

```
txns := verified, non-deleted, same vehicle, ordered by (transacted_at, odometer_km nulls last, created_at)
anchor := null
for t in txns:
  if anchor is null:
     if t.is_full_tank: anchor := t           # opens first cycle
     else: mark t 'before_first_full'        # not part of any cycle
     continue
  members += t
  if t.is_full_tank:
     emit cycle(anchor, members)             # closing = t
     anchor := t ; members := []
if anchor: emit open cycle(anchor, members)  # status 'open', no metrics
```

An odometer reset (`is_odometer_reset`) between two transactions forces the current cycle to end
as `invalid` (`odometer_reset`). The next full-tank transaction opens a fresh anchor.

### 7.3 Metrics (valid cycles only)

| Metric | Formula |
|---|---|
| Fuel efficiency | `km_per_l = distance ÷ volume` |
| Fuel consumption | `l_per_100km = volume ÷ distance × 100` |
| Average purchase price | `avg_price_per_l = purchase_cost_net ÷ volume` |
| Fuel cost per km (purchase basis) | `cost_per_km = purchase_cost_net ÷ distance` |
| Consumed-fuel cost (estimate) | §7.6 |

Stored with 3 decimals (efficiency) / 2 decimals (money), computed in decimal arithmetic.

**Example (BR-7.3a): full-to-full with two partials**

| # | Full? | Odometer | Volume | Net |
|---|---|---|---|---|
| T1 | ✅ | 10,000 | 40.000 | 400,000 |
| T2 | – | 10,250 | 15.000 | 150,000 |
| T3 | – | 10,400 | 10.000 | 100,000 |
| T4 | ✅ | 10,600 | 20.000 | 200,000 |

Cycle T1→T4: distance 600 km; volume 15 + 10 + 20 = **45.000 L** (T1's 40 L excluded); **13.333
km/L**; **7.500 L/100 km**; purchase cost 450,000; avg price 10,000/L; cost/km 750.
T4 opens the next cycle, which is `open`.

### 7.4 Validity

A closed cycle is `valid` only if none of the following apply. **Incomplete** = data is missing
and the user could fix it. **Invalid** = data is contradictory or implausible. Non-valid cycles
have `km_per_l = null` (DB constraint), keep their flags, and are listed with a fix-it hint.

| Flag | Condition | Status |
|---|---|---|
| `missed_refuel` | any intermediate or closing txn has `missed_previous_refuel` | incomplete |
| `unverified_txn_in_window` | a `draft`/`pending_review` txn for this vehicle lies between opening and closing time | incomplete |
| `suspected_duplicate` | unresolved soft duplicate among members | incomplete |
| `odometer_missing` | opening or closing odometer missing | incomplete |
| `odometer_inconsistent` | distance ≤ 0, or member odometers not non-decreasing | invalid |
| `odometer_reset` | reset between opening and closing | invalid |
| `volume_exceeds_tank` | any member volume > tank capacity × 1.05 | invalid |
| `implausible_efficiency` | km/L outside `[kmpl_plausible_min, kmpl_plausible_max]` of the vehicle | invalid |

Warnings that keep a cycle `valid` but lower its data-quality badge (§16):
`intermediate_odometer_missing`, `zero_distance_member`, `rounding_within_tolerance`,
`reconciliation_confirmed`, `spec_changed_in_cycle`, `condition_unknown`.

**Example (BR-7.4a, missed refuel):** as BR-7.3a but T3 has `missed_previous_refuel = true` →
cycle T1→T4 is `incomplete`, efficiency `null`. Cycle T4→next is unaffected.

**Never** compute an efficiency from a single partial fill, from a partial-to-partial pair, or
from distance ÷ the volume of one fill.

### 7.5 Products and driving conditions in a cycle

- `product_ids` = opening product (the tank's contents) ∪ products of all members.
  `is_mixed_product = (count > 1)`.
- Mixed cycles count in **vehicle-level** efficiency and cost, but are **excluded from
  product-specific benchmarks** (§10). A mixed cycle can be attributed only if the user marks it
  as such *and* the minority product is ≤ 10 % of cycle volume and the opening product equals the
  closing product (flag `attributed_with_minor_mix`). Otherwise it is excluded.
- `dominant_condition` = condition holding ≥ 80 % of the members' volume, else `mixed`. Unknown
  volume counts against dominance.

**Example (BR-7.5a):** T1 full Pertalite → T2 partial Pertamax → T3 full Pertamax. Mixed → excluded
from both products' benchmarks, included in vehicle efficiency.

### 7.6 Purchase expenditure vs economic cost of fuel consumed

Purchase cost tells what was **paid** during the cycle. When prices change, fuel burned in the
cycle was partly bought earlier. The **consumed-fuel cost estimate** uses a weighted-average tank
inventory, because the tank mixes:

```
C  = fuel_tank_capacity_l (required; else estimate = null, flag 'tank_capacity_unknown')
p0 = average cost of fuel in the tank at the opening anchor
     (first anchor of a chain: that fill's effective price, flag 'initial_inventory_assumed')
K  = cycle purchase cost (net), V = cycle volume
pooled = (C·p0 + K) / (C + V)
consumed_cost_estimate = V · pooled ;  next cycle p0 := pooled
```

The chain restarts (new initial assumption) after any non-valid cycle.

**Example (BR-7.6a):** C = 40 L, p0 = 10,000; the cycle buys V = 45 L at 11,000 (K = 495,000);
distance 600 km. Pooled = 895,000 / 85 = 10,529.41; consumed cost ≈ **473,823.53**; purchase cost
**495,000**. Cost/km: 789.71 (consumed basis) vs 825.00 (purchase basis).

UI: "Paid this cycle" vs "Estimated cost of fuel used (estimate)". Ledger and cash reports always
use purchase amounts.

### 7.7 Aggregation

For any set of valid cycles: **km/L = Σ distance ÷ Σ volume**, L/100 km = Σ volume ÷ Σ distance ×
100, cost/km = Σ cost ÷ Σ distance. **Never** the arithmetic mean of per-cycle ratios.

**Example (BR-7.7a):** cycle A 600 km / 45 L (13.333), cycle B 100 km / 12.5 L (8.000) → aggregate
= 700 / 57.5 = **12.174 km/L** (the mean of ratios, 10.667, is wrong).

Period attribution: a cycle belongs to the period containing its `closed_at`.

## 8. Recalculation

### 8.1 Triggers

Create/verify/edit/delete/reject of a fuel transaction, any change to a linked odometer reading
(including corrections and resets), tank capacity or plausibility bound changes, engine version bump.

### 8.2 Semantics

- Cycles are a **pure function** of (verified transactions, odometer readings, vehicle settings,
  engine version). Recomputation is idempotent and independent of insert order.
- The reference behaviour is a full per-vehicle recompute. An implementation may start from the
  last valid anchor before the earliest affected timestamp, but tests assert equality with a full
  recompute.
- Cycle identity = (opening_txn_id, closing_txn_id). Unchanged pairs keep their ids. Others are
  replaced, and alerts referencing removed cycles become `superseded`.
- **Deleted** transactions are soft-deleted (kept for audit) and excluded. Deleting an anchor merges
  its two neighbouring cycles only if that is what the remaining data implies (the algorithm does
  this automatically); otherwise the neighbouring cycles fall back to `incomplete`.
- **Edited history:** the response lists changed cycles ("Your edit changed 2 cycles: 13.3 → 12.9 km/L").

## 9. Fuel price intelligence

### 9.1 Price kinds (always labelled in UI)

| Kind | Source | Badge |
|---|---|---|
| Actual transaction price | verified `fuel_transactions.unit_price` | "Paid" |
| Official published price | `fuel_price_references` with `source_url` | "Official" (+ verified/unverified) |
| Observed market price | user saw it (pump sign) | "Observed" |
| Unverified reference | anything else | "Unverified" |

External references require region, effective date, and source URL (mandatory for official) or note.

### 9.2 Statistics (per product; also by brand, station, region; any period)

- Latest purchase price + date ("last paid on 12 Nov 2026"). There is **no "current price"
  claim** unless an official reference's effective period covers today. Even then, show its date and source.
- Min / max pump price with dates.
- Volume-weighted average pump price = Σ(P·V) ÷ ΣV. Volume-weighted effective price = Σ net ÷ ΣV.
- Monthly trend = monthly volume-weighted average. Change vs previous month in IDR and %.
- **Effective dates**: official references carry `effective_from/to`. Transaction prices form
  observed price periods: consecutive transactions with the same product, region and pump price.
  These are shown as "observed from … to …", never as an official effective date.
- Region comparison only between stations with a region set. Prices for the same product may
  legitimately differ by region, and the UI says so.

### 9.3 Official price integration (optional)

Adapters only for sources the operator is authorised to use. They are disabled by default,
rate-limited, and insert `unverified` rows until validated. Failure never affects the app.

## 10. Fuel product comparison

### 10.1 Benchmarks

Per product, over **valid, non-mixed** cycles (plus `attributed_with_minor_mix` if enabled):
km/L, L/100 km (Σ-based), volume-weighted effective price, cost/km, estimated monthly cost =
cost/km × reliable monthly distance (§13.2), annual = monthly × 12, number of cycles, total
distance, distribution of distance by `dominant_condition`.

### 10.2 Sample size and quality

| Level | Rule | Display |
|---|---|---|
| Insufficient | < 3 cycles or < 500 km | values greyed, "Not enough data", no ranking |
| Indicative | ≥ 3 cycles and ≥ 500 km | shown with "indicative" badge |
| Adequate | ≥ 6 cycles and ≥ 2,000 km | shown normally |

If two products' condition distributions differ by > 20 percentage points in any condition, show:
"Driving conditions differ between these products; the comparison may reflect that."

### 10.3 Wording

The UI states observed differences ("With Product B you averaged 4 % more km per liter over 8
cycles") and never causal claims ("Product B improves efficiency"). Footer on every comparison:
"Based on your own records; other factors (route, load, weather, maintenance) also affect efficiency."

### 10.4 Octane / cetane compliance

- The user enters `oem_min_ron` / `oem_min_cetane` and its source, and can mark it verified.
- A transaction whose effective RON/cetane (§2.2) is below the minimum is flagged on entry and in
  lists: "Below the minimum RON 92 from your owner's manual". If the OEM spec is unverified, the
  text says "the minimum you entered".
- If the product spec version is `unverified`, add: "Product rating not verified".

### 10.5 Break-even calculator

For product A (price pA, efficiency eA) and B (pB, eB), cost per km = p ÷ e.
- Break-even price of B = pA × eB ÷ eA.
- Efficiency B needs to match A's cost/km = eA × pB ÷ pA (required improvement = pB ÷ pA − 1).

**Example (BR-10.5a):** A: 10,000/L at 12.0 km/L → 833.33/km. B at 13,000/L needs **15.6 km/L
(+30 %)**. If B actually gives 13.0 km/L, B's break-even price is **10,833.33/L**.

Inputs prefill from the user's benchmarks (with sample badges) and can be edited. Results are labelled "scenario".

### 10.6 Scenario simulator

Inputs: monthly km, price/L and km/L per scenario (up to 3). Outputs: cost/km, monthly, annual,
and difference vs baseline scenario. Labelled "Simulation — not a forecast of your actual costs".

## 11. Fuel efficiency monitoring

### 11.1 Defaults (`fuel_monitoring_settings`)

| Setting | Default |
|---|---|
| deterioration threshold | **15 %** |
| baseline window / min | 10 cycles / ≥ 5 cycles and ≥ 1,500 km |
| recent window / min | 3 cycles / ≥ 2 cycles and ≥ 400 km |
| match product / condition | on / on (with fallback) |

Methods available for display: distance-weighted (primary), rolling mean of cycles (secondary),
median (robustness).

### 11.2 Scope selection

Use the most specific scope whose baseline is sufficient: (product, dominant condition) →
(product) → all valid cycles of the vehicle. Mixed-product cycles are used only in the vehicle-wide
scope. The chosen scope is stored in `evidence`.

### 11.3 Detection

```
recent    = last `recent_window` valid cycles in scope
baseline  = the `baseline_window` valid cycles in scope immediately BEFORE recent (no overlap)
dev       = (Σd/Σv)_recent ÷ (Σd/Σv)_baseline − 1
alert iff  baseline sufficient AND recent sufficient
       AND dev ≤ −threshold
       AND at least `recent_min_cycles` recent cycles each have km/L ≤ baseline × (1 − threshold)
```

The last condition ("sustained") prevents a single bad cycle from triggering an alert even when it
dominates the distance-weighted value.

**Example (BR-11.3a, alert):** baseline 5 cycles: 2,500 km / 193.0 L = 12.953 km/L. Recent:
450/42.0 (10.714) and 470/43.5 (10.805) → 920/85.5 = 10.760 → dev = **−16.9 %**; both cycles ≤ −15 %
→ **alert**.

**Example (BR-11.3b, no alert):** same baseline; recent 300/35.0 (8.571, −33.8 %) and 500/38.5
(12.987, +0.3 %) → 800/73.5 = 10.884 → dev = −16.0 %, but only one cycle is below the threshold → **no alert**.

### 11.4 Alert lifecycle

- One open/acknowledged alert per vehicle and scope. Re-detection updates its evidence.
- Creates an in-app notification. Statuses: `open → acknowledged → linked/resolved/dismissed`.
- The user may link an alert to a `vehicle_issue` and/or `service_record`.
- If edits make the evidence cycles disappear or become non-valid → `superseded` (with reason).
- If the next recent window is back within threshold ÷ 2 of baseline → a note "Efficiency has
  returned to normal" is added. Resolving stays the user's decision.

### 11.5 Investigation hints (never diagnoses)

Header: "Possible areas to check". Data-driven hints first (only when the data shows them):
driving conditions changed in recent cycles; fuel product changed; recent fills include
`reconciliation_confirmed` or OCR-entered values (check entries); a full-tank flag may be wrong
(a very small closing fill). Then generic hints: tire pressure, wheel alignment, brake drag,
air filter, spark plugs or injectors, extra load/roof rack, A/C usage, dashboard warning lights or
OBD codes. Wording: "may", "consider checking". Never "caused by".

## 12. Maintenance impact analysis

- Event = service record with date and (preferably) odometer.
  Categories: oil, air filter, spark plugs, injector cleaning, alignment, tire replacement, tire
  pressure, brakes, other.
- **Pre window:** valid cycles with closing odometer ≤ event odometer (or `closed_at` ≤ event
  date when the odometer is missing), most recent up to 5 cycles within 180 days.
- **Post window:** valid cycles with opening odometer ≥ event odometer, first up to 5 within 180 days.
- Cycles straddling the event are excluded. Mixed-product cycles are allowed but shown.
- Each side needs ≥ 2 cycles and ≥ 300 km. Otherwise show counts and "Not enough data", **no % change**.
- Display: pre/post km/L (Σ-based), % change, observation periods, cycles, distance, products used,
  condition distributions, and any other maintenance events inside the windows (flagged).
- Chart annotations: service events appear as markers on the efficiency chart.
- Wording: "Efficiency was 8.3 % higher in the 2 cycles after this service than in the 3 before.
  This is an observation; it does not show the service caused the change."

**Example (BR-12a):** pre: 480/40.0, 500/41.0, 450/37.0 → 1,430/118.0 = 12.119; post: 510/39.0,
520/39.5 → 1,030/78.5 = 13.121 → **+8.3 %**.

## 13. Fuel analytics & forecasting

### 13.1 Dashboard metrics

Daily/monthly/annual fuel spend (ledger, net) · total liters purchased · average efficiency and
L/100 km (Σ-based, valid cycles) · cost per km · average refuelling interval (days between
verified fills) · average fill volume · average distance between fills (consecutive fills with
odometers) · price history (§9) · efficiency history (per cycle, with maintenance annotations) ·
product and station distribution (by liters and spend) · monthly budget vs actual.

### 13.2 Reliable distance

- Monthly distance = (latest − earliest active reading in the last 180 days) ÷ days × 30.4375.
  Requires ≥ 2 readings spanning ≥ 30 days and no reset. Fallback: 365 days, then all history.
  Otherwise **null**, and the forecast asks the user for monthly km.
- Period distance (for cost/km over a calendar period): interpolate linearly between the active
  readings that bracket each boundary, but only if each bracketing reading is within
  `max_interp_gap_days = 45` of the boundary. Otherwise the period's distance is null, and
  per-km figures for that period are not shown.

### 13.3 12-month forecast

```
monthly_km      = §13.2 (source shown) | user override
kmpl            = Σd/Σv of valid cycles in last 12 months (≥3 cycles) | all valid | user override | else none
price_m         = volume-weighted effective price, last 90 days | latest paid | user override
                  × (1 + annual_price_change_pct)^(m/12)   (default 0 %)
forecast_cost_m = monthly_km ÷ kmpl × price_m
```

If any input is missing and not supplied, no forecast is shown. The forecast is labelled
"Forecast" and lists each assumption and its source, e.g. "1,240 km/month (from odometer, last
180 days)". It is compared to budgets where they exist.

**Example (BR-13.3a):** readings 45,100 → 48,300 over 180 days → 541.11 km/month; 12.5 km/L;
10,500/L; 0 % change → 454,533.33/month, 5,454,400/year.

## 14. Total cost of ownership

### 14.1 Categories

Fuel · preventive maintenance · corrective maintenance · tires · vehicle tax · insurance · parking ·
tolls · washing · registration/inspection · other operating · *optional economic:* depreciation,
financing interest.

### 14.2 Cash vs economic

| View | Includes | Timing |
|---|---|---|
| **Cash expenditure** | ledger `amount` (net paid) | payment date |
| **Net cash** | `amount − rebate_amount` | payment date (rebate on its own date if recorded) |
| **Economic operating cost** | ledger items, with annual items (tax, insurance) amortised over `coverage_start..coverage_end` | coverage period |
| **Total cost of ownership** | economic operating + depreciation + financing **interest** | period |

### 14.3 Per-kilometre

`X cost per km = X cost in period ÷ reliable period distance (§13.2)`. This is computed for fuel
(purchase basis, plus consumed basis from cycles where available), maintenance (preventive +
corrective + tires), total operating, and TCO. Lifetime: from acquisition reading to latest reading.

**Example (BR-14.3a), one month, 1,200 km reliable distance:** fuel 960,000; preventive 450,000;
annual tax 2,400,000 paid this month (12-month coverage); parking 60,000; tolls 140,000.
Cash operating = 4,010,000 → **3,341.67/km**. Economic operating (tax 200,000/month) = 1,810,000
→ **1,508.33/km**. With straight-line depreciation (300,000,000 − 150,000,000) ÷ 5 yrs =
2,500,000/month → 4,310,000 → **3,591.67/km**. With financing interest of 1,100,000 →
5,410,000 → **4,508.33/km** (the 5,000,000 instalment's principal is excluded).

### 14.4 No double counting

1. Reports sum **only** `vehicle_expenses`. Fuel transactions and service records post exactly one
   row per source (`UNIQUE (source_type, source_id)`). Editing the source updates that row.
2. Service line items post to one category each (tires → `tires`, not also `corrective_maintenance`).
3. Manual fuel expenses near a verified fuel transaction trigger the §4 warning.
4. Financing instalments (`financing_payment`) appear in cash reports but are excluded from
   operating cost. TCO uses computed interest only. Principal is covered by depreciation.
5. The purchase price is never added as an operating cost. It enters TCO only via depreciation.
6. Cashback is never subtracted twice: `net_amount` excludes discounts; cashback is a separate rebate.

## 15. Communication rules (correlation ≠ causation)

- Use "observed", "averaged", "during", "after". Avoid "caused", "improves", "because of" for
  fuel products and maintenance effects.
- Always show n (cycles), distance and period next to any comparison.
- Forecasts and simulations carry a "Forecast" / "Simulation" label and the list of assumptions.
- Anomaly hints are "possible areas to check", never diagnoses.

## 16. Data-quality badge

Per cycle, product benchmark, alert and report:

| Badge | Rule |
|---|---|
| High | valid, no warning flags, all members manual or confirmed OCR with no reconciliation warnings |
| Medium | valid with ≥ 1 warning flag (§7.4) |
| Low | aggregate in which < 70 % of the period's fuel volume is in valid cycles |
| n/a | not computable; show reason |
