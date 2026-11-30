# AutoLog — Database Schema

> PostgreSQL 16 (Supabase). Revision 2 adds the fuel module and the unified expense ledger.
> Core tables marked **[assumed core]** show only the columns the fuel module relies on, plus the
> columns this revision adds to them.

## 1. Conventions

- Primary keys: `uuid default gen_random_uuid()`.
- Every user-owned row has `owner_id uuid not null references profiles(id)`. RLS is keyed on it.
- Child rows of a vehicle carry `(vehicle_id, owner_id)` with a **composite FK** to
  `vehicles(id, owner_id)`, so a row can never reference another user's vehicle even with a forged id.
- Money: `numeric(14,2)` in IDR. Volume: `numeric(8,3)` liters. Odometer: `numeric(9,1)` km.
  Unit price: `numeric(10,2)` IDR/L.
- Time: `timestamptz`. Calendar dates for effective periods: `date`.
- Soft delete: `deleted_at timestamptz`. Unique indexes are partial `where deleted_at is null`.
- Nullable columns in unique keys use `NULLS NOT DISTINCT` (Postgres ≥ 15), not sentinel values.
- `created_at`, `updated_at` (trigger-maintained) on every table. Omitted below for brevity.
- Derived tables (cycles, baselines) are writable only by `service_role` / `security definer` functions.

## 2. Enums

```sql
create type fuel_type            as enum ('gasoline','diesel','gasoline_ethanol_blend','biodiesel_blend','lpg','cng','electric_kwh','other');
create type spec_verification    as enum ('unverified','user_verified','source_verified');
create type driving_condition    as enum ('city','highway','mixed','unknown');
create type payment_method       as enum ('cash','debit_card','credit_card','qris','e_wallet','fleet_card','voucher','other');
create type data_entry_method    as enum ('manual','receipt_ocr','dispenser_ocr','ai_extraction','import','api');
create type verification_status  as enum ('draft','pending_review','verified','rejected');
create type attachment_kind      as enum ('receipt_printed','receipt_digital','dispenser_display','payment_screenshot','receipt_pdf','odometer_cluster','other');
create type ocr_job_status       as enum ('queued','processing','succeeded','failed','cancelled','expired');
create type cycle_status         as enum ('valid','incomplete','invalid','open');
create type price_source_kind    as enum ('transaction','official_published','observed_market','unverified_reference');
create type alert_status         as enum ('open','acknowledged','linked','resolved','dismissed','superseded');
create type expense_category     as enum ('fuel','preventive_maintenance','corrective_maintenance','tires','vehicle_tax','insurance','parking','tolls','washing','registration_inspection','financing_payment','other_operating');
create type expense_source       as enum ('fuel_transaction','service_record','manual','import');
create type odometer_source      as enum ('manual','fuel_transaction','service_record','ocr_odometer','import');      -- [assumed core] extended
create type odometer_status      as enum ('active','superseded','rejected');                                          -- [assumed core]
```

## 3. Core tables touched by this revision [assumed core]

```sql
-- vehicles: existing table; fuel-related columns ADDED in revision 2
alter table vehicles
  add column fuel_tank_capacity_l      numeric(6,2)  check (fuel_tank_capacity_l > 0),
  add column primary_fuel_type         fuel_type,
  add column oem_min_ron               smallint      check (oem_min_ron between 80 and 110),
  add column oem_min_cetane            smallint      check (oem_min_cetane between 40 and 70),
  add column oem_spec_source           text,                     -- e.g. "Owner's manual p.212"
  add column oem_spec_verification     spec_verification not null default 'unverified',
  add column kmpl_plausible_min        numeric(5,2)  not null default 3.00,
  add column kmpl_plausible_max        numeric(5,2)  not null default 40.00,
  add column fuel_recalc_required_at   timestamptz,              -- set by trigger, cleared by fuel-recompute
  add constraint vehicles_id_owner_uk unique (id, owner_id),
  add constraint kmpl_bounds_ck check (kmpl_plausible_min < kmpl_plausible_max);

-- odometer_readings: SINGLE SOURCE OF TRUTH for odometer values
create table odometer_readings (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null,
  vehicle_id       uuid not null,
  reading_km       numeric(9,1) not null check (reading_km >= 0),
  observed_at      timestamptz  not null,
  source           odometer_source not null,
  status           odometer_status not null default 'active',
  supersedes_id    uuid references odometer_readings(id),     -- correction chain
  correction_reason text,
  is_odometer_reset boolean not null default false,           -- cluster replaced / rollover
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade,
  check (supersedes_id is null or correction_reason is not null)   -- every correction states why
);
create index odo_vehicle_time_idx on odometer_readings (vehicle_id, observed_at) where status = 'active';
```

Monotonicity (an active reading may not be lower than an earlier active reading on the same vehicle
unless `is_odometer_reset`) is enforced in `fuel-transaction-commit` / `odometer-commit`.
A deferred constraint trigger re-checks it as a backstop.

## 4. Fuel catalog

```sql
create table fuel_products (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid references profiles(id),        -- NULL = shared catalog row (read-only to users)
  brand           text not null,                       -- 'Pertamina', 'Shell', 'BP', 'Vivo', …
  name            text not null,                       -- 'Pertalite', 'Pertamax Green 95', …
  fuel_type       fuel_type not null,
  is_active       boolean not null default true,       -- retailer discontinued → false, history kept
  notes           text
);
create unique index fuel_products_uk on fuel_products (owner_id, lower(brand), lower(name)) nulls not distinct;

-- Specs change over time (e.g. bio-blend percentage). Never overwrite: add a new version.
create table fuel_product_specs (
  id                 uuid primary key default gen_random_uuid(),
  product_id         uuid not null references fuel_products(id) on delete cascade,
  owner_id           uuid references profiles(id),     -- NULL for shared
  effective_from     date not null,
  effective_to       date,                             -- NULL = current
  ron                smallint check (ron between 80 and 110),
  cetane_number      smallint check (cetane_number between 30 and 80),
  ethanol_pct        numeric(4,1) check (ethanol_pct between 0 and 100),
  biodiesel_pct      numeric(4,1) check (biodiesel_pct between 0 and 100),
  sulfur_ppm_max     integer,
  source_url         text,
  verification       spec_verification not null default 'unverified',
  check (effective_to is null or effective_to >= effective_from),
  check (ron is null or cetane_number is null)         -- gasoline OR diesel rating
);
create index fuel_specs_product_eff_idx on fuel_product_specs (product_id, effective_from desc);
-- No two versions of one product may overlap (btree_gist):
alter table fuel_product_specs add constraint fuel_specs_no_overlap
  exclude using gist (product_id with =, daterange(effective_from, coalesce(effective_to,'infinity'), '[]') with &&);

create table fuel_stations (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references profiles(id),
  brand           text not null,
  name            text not null,
  station_code    text,                                -- e.g. Pertamina SPBU "34.123.45"
  address         text,
  city            text,
  province        text,
  region_code     text,                                -- BPS province/regency code for price comparisons
  latitude        numeric(8,5)  check (latitude between -90 and 90),
  longitude       numeric(8,5)  check (longitude between -180 and 180),
  is_favorite     boolean not null default false,
  deleted_at      timestamptz
);
create unique index fuel_stations_code_uk on fuel_stations (owner_id, lower(brand), station_code)
  where station_code is not null and deleted_at is null;
```

**Seed data:** shared `fuel_products` rows for Pertamina (Pertalite, Pertamax, Pertamax Green 95,
Pertamax Turbo, Biosolar, Dexlite, Pertamina Dex) plus common products of other retailers. Spec
versions are seeded only with `verification = 'unverified'` and a source note. **No prices are
seeded.** Users can add their own products and spec versions.

## 5. Fuel transactions

```sql
create table fuel_transactions (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null,
  vehicle_id            uuid not null,
  transacted_at         timestamptz not null,
  odometer_reading_id   uuid references odometer_readings(id),   -- NULL allowed only for draft / missing-odometer
  product_id            uuid not null references fuel_products(id),
  product_spec_id       uuid references fuel_product_specs(id),  -- spec version effective at transacted_at (snapshot)
  fuel_type             fuel_type not null,                      -- snapshot
  ron                   smallint,                                -- as displayed on pump/receipt, may differ from spec
  cetane_number         smallint,
  station_id            uuid references fuel_stations(id),
  latitude              numeric(8,5),
  longitude             numeric(8,5),
  location_consent      boolean not null default false,
  volume_l              numeric(8,3) check (volume_l > 0 and volume_l < 1000),
  unit_price            numeric(10,2) check (unit_price > 0),
  gross_amount          numeric(14,2) check (gross_amount >= 0),
  discount_amount       numeric(14,2) not null default 0 check (discount_amount >= 0),  -- reduces amount paid at POS
  net_amount            numeric(14,2) check (net_amount >= 0),                          -- amount actually paid
  cashback_amount       numeric(14,2) not null default 0 check (cashback_amount >= 0),  -- rebate received later
  amount_source         jsonb not null default '{}',   -- {"volume_l":"entered","unit_price":"entered","gross_amount":"calculated"}
  reconciliation_flags  text[] not null default '{}',  -- e.g. {'rounding_within_tolerance'}
  is_full_tank          boolean not null,
  missed_previous_refuel boolean not null default false,   -- ≥1 fill before this one was never recorded
  driving_condition     driving_condition not null default 'unknown',
  payment_method        payment_method,
  receipt_number        text,
  entry_method          data_entry_method not null default 'manual',
  verification_status   verification_status not null default 'draft',
  verified_at           timestamptz,
  duplicate_override    boolean not null default false,
  duplicate_override_reason text,
  notes                 text,
  deleted_at            timestamptz,
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade,
  check (discount_amount <= coalesce(gross_amount, discount_amount)),
  check (net_amount is null or gross_amount is null or net_amount = gross_amount - discount_amount),
  check (latitude is null or location_consent),
  check (ron is null or cetane_number is null),
  -- a verified transaction must have the complete money triple and a timestamp
  check (verification_status <> 'verified'
         or (volume_l is not null and unit_price is not null and gross_amount is not null
             and net_amount is not null and verified_at is not null)),
  check (not duplicate_override or duplicate_override_reason is not null)
);

create index fuel_txn_vehicle_time_idx on fuel_transactions (vehicle_id, transacted_at)
  where deleted_at is null and verification_status = 'verified';
create index fuel_txn_owner_status_idx on fuel_transactions (owner_id, verification_status) where deleted_at is null;
create unique index fuel_txn_odo_uk on fuel_transactions (odometer_reading_id) where odometer_reading_id is not null and deleted_at is null;
-- Hard duplicate: same receipt number at same station for the same owner
create unique index fuel_txn_receipt_uk on fuel_transactions (owner_id, station_id, upper(regexp_replace(receipt_number, '\s', '', 'g')))
  where receipt_number is not null and station_id is not null and deleted_at is null and verification_status <> 'rejected';
-- Soft-duplicate lookups
create index fuel_txn_dupe_idx on fuel_transactions (vehicle_id, transacted_at, net_amount) where deleted_at is null;
```

> The odometer **value** is not stored on `fuel_transactions`. Reads join `odometer_readings`,
> and the view `v_fuel_transactions` exposes `odometer_km` for convenience.

```sql
create table fuel_transaction_attachments (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references profiles(id),
  fuel_transaction_id uuid not null references fuel_transactions(id) on delete cascade,
  document_id        uuid not null references documents(id) on delete restrict,   -- [assumed core] documents
  kind               attachment_kind not null,
  sort_order         smallint not null default 0,
  unique (fuel_transaction_id, document_id)
);
-- documents (core) gains: sha256 text, used for duplicate-image warnings
create index documents_sha256_idx on documents (owner_id, sha256);

create table ocr_extraction_jobs (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references profiles(id),
  vehicle_id         uuid,
  fuel_transaction_id uuid references fuel_transactions(id) on delete set null,  -- the draft it populated
  document_ids       uuid[] not null,
  kind               attachment_kind not null,
  provider           text not null,                 -- 'on_device_tesseract' | 'server_ai:<adapter>' | …
  provider_version   text,
  status             ocr_job_status not null default 'queued',
  raw_text           text,                          -- on-device text output (optional, for parser debugging)
  extracted          jsonb,                         -- {"volume_l":{"value":"23.450","confidence":0.94,"bbox":[…]}, …}
  odometer_candidates jsonb,                        -- [{"value":45210,"label":"odo","confidence":0.88}, …]
  validation_issues  jsonb not null default '[]',
  user_corrections   jsonb,                         -- diff of confirmed vs extracted (accuracy tracking)
  cost_idr           numeric(10,2) not null default 0,
  error              text,
  started_at         timestamptz,
  finished_at        timestamptz,
  expires_at         timestamptz not null default now() + interval '30 days'
);
create index ocr_jobs_owner_month_idx on ocr_extraction_jobs (owner_id, started_at);   -- monthly cost cap
```

## 6. Derived consumption data

```sql
create table fuel_consumption_cycles (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null,
  vehicle_id            uuid not null,
  opening_txn_id        uuid not null references fuel_transactions(id),
  closing_txn_id        uuid references fuel_transactions(id),        -- NULL while status = 'open'
  opening_odometer_km   numeric(9,1),
  closing_odometer_km   numeric(9,1),
  distance_km           numeric(9,1),                                 -- NULL unless computable
  volume_l              numeric(9,3),                                 -- Σ volume of included txns (excl. opening)
  purchase_cost_net     numeric(14,2),                                -- Σ net_amount of included txns
  purchase_cost_gross   numeric(14,2),
  consumed_cost_estimate numeric(14,2),                               -- BUSINESS_RULES §7.6; NULL if tank capacity unknown
  km_per_l              numeric(7,3),
  l_per_100km           numeric(7,3),
  avg_price_per_l       numeric(10,2),                                -- purchase_cost_net / volume_l
  cost_per_km           numeric(10,2),                                -- purchase_cost_net / distance_km
  product_ids           uuid[] not null,                              -- includes opening product (tank contents)
  is_mixed_product      boolean not null,
  dominant_product_id   uuid,                                         -- only if not mixed
  driving_conditions    driving_condition[] not null,
  dominant_condition    driving_condition,                            -- ≥ 80 % of volume, else 'mixed'
  status                cycle_status not null,
  quality_flags         text[] not null default '{}',                 -- see BUSINESS_RULES §7.4
  txn_count             smallint not null,
  opened_at             timestamptz not null,
  closed_at             timestamptz,
  engine_version        text not null,
  computed_at           timestamptz not null default now(),
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade,
  check (status <> 'valid' or (distance_km > 0 and volume_l > 0 and km_per_l is not null)),
  check (status = 'valid' or km_per_l is null)                         -- never publish km/L for non-valid cycles
);
create unique index cycles_open_close_uk on fuel_consumption_cycles (opening_txn_id, closing_txn_id) nulls not distinct;
create index cycles_vehicle_closed_idx on fuel_consumption_cycles (vehicle_id, closed_at) where status = 'valid';

create table fuel_cycle_transactions (                -- membership, for drill-down and audit
  cycle_id            uuid not null references fuel_consumption_cycles(id) on delete cascade,
  fuel_transaction_id uuid not null references fuel_transactions(id),
  role                text not null check (role in ('opening','intermediate','closing')),
  primary key (cycle_id, fuel_transaction_id)
);
```

## 7. Price intelligence

```sql
create table fuel_price_references (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid references profiles(id),    -- NULL = shared (official imports), read-only
  product_id          uuid not null references fuel_products(id),
  source_kind         price_source_kind not null check (source_kind <> 'transaction'),  -- transactions come from fuel_transactions
  price_per_l         numeric(10,2) not null check (price_per_l > 0),
  currency            char(3) not null default 'IDR',
  region_code         text,                            -- province / zone the price applies to
  region_label        text,
  station_id          uuid references fuel_stations(id),
  effective_from      date not null,
  effective_to        date,
  observed_at         timestamptz,                     -- for observed_market
  source_url          text,
  source_note         text,
  verification        spec_verification not null default 'unverified',
  check (source_kind <> 'official_published' or source_url is not null),
  check (effective_to is null or effective_to >= effective_from)
);
create index price_refs_product_eff_idx on fuel_price_references (product_id, region_code, effective_from desc);
```

**Views** (security invoker, so RLS applies):

- `v_fuel_transactions`: transactions joined to the active odometer value, product, station and effective price (`net_amount / volume_l`).
- `v_fuel_price_points`: a UNION of verified transactions (`source_kind='transaction'`, pump `unit_price`) and `fuel_price_references`.
- `v_fuel_price_stats`: per product/brand/station/region: latest, min, max, volume-weighted average (`Σ net / Σ volume`), count, first/last date.
- `v_fuel_price_monthly`: monthly volume-weighted average and change vs previous month (abs IDR, %).
- `v_fuel_monthly_spend`: from `vehicle_expenses` where `category = 'fuel'` (ledger is the money truth).

## 8. Monitoring

```sql
create table fuel_efficiency_baselines (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null,
  vehicle_id          uuid not null,
  scope_product_id    uuid references fuel_products(id),          -- NULL = all non-mixed products
  scope_condition     driving_condition,                          -- NULL = all
  method              text not null check (method in ('distance_weighted','rolling_mean','median')),
  window_kind         text not null check (window_kind in ('cycles','days')),
  window_size         integer not null check (window_size > 0),
  kmpl_weighted       numeric(7,3),
  kmpl_median         numeric(7,3),
  sample_cycles       integer not null,
  sample_distance_km  numeric(10,1) not null,
  period_start        timestamptz,
  period_end          timestamptz,
  is_sufficient       boolean not null,                           -- meets min sample settings
  engine_version      text not null,
  computed_at         timestamptz not null default now(),
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade
);
create unique index baselines_scope_uk on fuel_efficiency_baselines
  (vehicle_id, scope_product_id, scope_condition, method, window_kind, window_size) nulls not distinct;

create table fuel_monitoring_settings (           -- one row per vehicle; defaults in BUSINESS_RULES §11
  vehicle_id                 uuid primary key,
  owner_id                   uuid not null,
  enabled                    boolean not null default true,
  deterioration_threshold_pct numeric(4,1) not null default 15.0 check (deterioration_threshold_pct between 1 and 90),
  baseline_window_cycles     integer not null default 10,
  baseline_min_cycles        integer not null default 5,
  baseline_min_distance_km   numeric(8,1) not null default 1500,
  recent_window_cycles       integer not null default 3,
  recent_min_cycles          integer not null default 2,
  recent_min_distance_km     numeric(8,1) not null default 400,
  match_product              boolean not null default true,
  match_condition            boolean not null default true,
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade
);

create table fuel_efficiency_alerts (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null,
  vehicle_id          uuid not null,
  baseline_id         uuid references fuel_efficiency_baselines(id) on delete set null,
  status              alert_status not null default 'open',
  detected_at         timestamptz not null default now(),
  baseline_kmpl       numeric(7,3) not null,
  recent_kmpl         numeric(7,3) not null,
  deviation_pct       numeric(6,2) not null,             -- negative = worse
  recent_cycle_ids    uuid[] not null,
  evidence            jsonb not null,                    -- sample sizes, medians, scope, settings snapshot
  investigation_hints text[] not null default '{}',      -- wording rules: BUSINESS_RULES §15
  linked_issue_id     uuid references vehicle_issues(id) on delete set null,     -- [assumed core]
  linked_service_id   uuid references service_records(id) on delete set null,   -- [assumed core]
  resolution_note     text,
  notification_id     uuid references notifications(id) on delete set null,     -- [assumed core]
  status_changed_at   timestamptz,
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade
);
create unique index alerts_one_open_uk on fuel_efficiency_alerts (vehicle_id, baseline_id) nulls not distinct
  where status in ('open','acknowledged');
```

## 9. Expense ledger & budgets

```sql
-- SINGLE SOURCE OF TRUTH for money. TCO/budgets sum only this table.
create table vehicle_expenses (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null,
  vehicle_id      uuid not null,
  category        expense_category not null,
  incurred_at     timestamptz not null,
  amount          numeric(14,2) not null check (amount >= 0),   -- cash actually paid (net)
  rebate_amount   numeric(14,2) not null default 0 check (rebate_amount >= 0),  -- cashback received later
  source_type     expense_source not null,
  source_id       uuid,                                         -- fuel_transactions.id / service_records.id
  odometer_reading_id uuid references odometer_readings(id),
  coverage_start  date,                                         -- annual tax/insurance: period covered
  coverage_end    date,
  vendor          text,
  notes           text,
  deleted_at      timestamptz,
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade,
  check (source_type not in ('fuel_transaction','service_record') or source_id is not null),
  check (source_type <> 'manual' or source_id is null),
  check (coverage_end is null or coverage_end >= coverage_start)
);
-- Prevents double recognition of the same real-world payment
create unique index expenses_source_uk on vehicle_expenses (source_type, source_id)
  where source_id is not null and deleted_at is null;
create index expenses_vehicle_cat_time_idx on vehicle_expenses (vehicle_id, category, incurred_at) where deleted_at is null;

create table operating_cost_budgets (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references profiles(id),
  vehicle_id      uuid,                                     -- NULL = all vehicles
  category        expense_category,                         -- NULL = total operating
  period_month    date not null check (extract(day from period_month) = 1),
  amount          numeric(14,2) not null check (amount >= 0),
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade
);
create unique index budgets_uk on operating_cost_budgets
  (owner_id, vehicle_id, category, period_month) nulls not distinct;

create table vehicle_economic_settings (                    -- economic (non-cash) TCO inputs, optional
  vehicle_id          uuid primary key,
  owner_id            uuid not null,
  purchase_price      numeric(14,2),
  purchase_date       date,
  depreciation_method text check (depreciation_method in ('straight_line','declining_balance','market_value')),
  useful_life_years   numeric(4,1),
  residual_value      numeric(14,2),
  annual_decline_pct  numeric(5,2),
  financing_principal numeric(14,2),
  financing_rate_pct  numeric(5,2),
  financing_term_months integer,
  financing_start     date,
  foreign key (vehicle_id, owner_id) references vehicles(id, owner_id) on delete cascade
);
```

Ledger posting rules:

- Fuel: `fuel-transaction-commit` upserts one row per verified transaction (`category='fuel'`,
  `amount = net_amount`, `rebate_amount = cashback_amount`). Delete or reject soft-deletes the row.
- Service: the service-record commit posts its total (or one row per line-item category, for example
  tires) with `source_type='service_record'`. The unique index enforces one row per source.
- Financing **instalments** are recorded as `financing_payment` (cash). TCO counts only the interest
  portion as cost; principal is not an operating cost (BUSINESS_RULES §14.4).
- A manual `category='fuel'` expense is allowed (e.g. jerrycan fill without odometer). It triggers a
  duplicate warning if a verified fuel transaction exists within ±24 h with |amount diff| ≤ IDR 1,000.

## 10. Preferences

```sql
create table user_fuel_preferences (
  owner_id              uuid primary key references profiles(id),
  last_vehicle_id       uuid,
  last_product_by_vehicle jsonb not null default '{}',     -- {vehicle_id: product_id}
  last_station_id       uuid,
  last_condition_by_vehicle jsonb not null default '{}',
  last_full_tank_by_vehicle jsonb not null default '{}',
  ocr_mode              text not null default 'off' check (ocr_mode in ('off','on_device','on_device_with_ai_fallback','ai_only')),
  ai_monthly_cap_idr    numeric(10,2) not null default 15000,
  store_gps             boolean not null default false,
  keep_exif_location    boolean not null default false,
  amount_tolerance_idr  numeric(8,2) not null default 100,
  amount_tolerance_pct  numeric(5,3) not null default 0.200
);
```

## 11. Row Level Security

Enabled on **every** table above. Policies:

```sql
-- Owned, user-writable tables: fuel_stations, fuel_transactions, fuel_transaction_attachments,
-- vehicle_expenses, operating_cost_budgets, fuel_monitoring_settings, vehicle_economic_settings,
-- user_fuel_preferences, ocr_extraction_jobs (insert/select only; update by service role)
create policy owner_all on <table> for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Shared + owned catalog tables: fuel_products, fuel_product_specs, fuel_price_references
create policy read_shared_or_own on <table> for select using (owner_id is null or owner_id = auth.uid());
create policy write_own        on <table> for insert with check (owner_id = auth.uid());
create policy update_own       on <table> for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy delete_own       on <table> for delete using (owner_id = auth.uid());

-- Derived tables: fuel_consumption_cycles, fuel_cycle_transactions, fuel_efficiency_baselines
create policy read_own on <table> for select using (owner_id = auth.uid());   -- no insert/update/delete policy

-- fuel_efficiency_alerts: users may only change status/link/resolution columns
create policy read_own   on fuel_efficiency_alerts for select using (owner_id = auth.uid());
create policy update_own on fuel_efficiency_alerts for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- + column privileges: grant update (status, linked_issue_id, linked_service_id, resolution_note, status_changed_at) to authenticated;
```

Direct client writes to `fuel_transactions` are limited by a check trigger to
`verification_status in ('draft','pending_review')`. Verifying, and any change to a verified row,
must go through `fuel-transaction-commit`, which runs as service role inside a transaction
after re-checking `owner_id = auth.uid()` from the JWT.

## 12. Triggers & jobs

| Trigger / job | On | Action |
|---|---|---|
| `trg_mark_fuel_recalc` | I/U/D on `fuel_transactions`, `odometer_readings` | `vehicles.fuel_recalc_required_at = now()` |
| `trg_guard_verified_txn` | U/D on `fuel_transactions` by `authenticated` | reject if row is/was `verified` |
| `trg_odometer_monotonic` (deferred) | I/U on `odometer_readings` | backstop monotonic check |
| `trg_updated_at` | all tables | maintain `updated_at` |
| `audit_log` trigger | fuel_transactions, vehicle_expenses, odometer_readings | before/after JSON, actor, time |
| pg_cron nightly | — | recompute vehicles with `fuel_recalc_required_at` set or stale `engine_version`; expire OCR jobs; purge orphan drafts > 30 days |

## 13. Migration order

1. Enums → 2. `vehicles`/`odometer_readings`/`documents` alterations → 3. catalog
(`fuel_products`, `fuel_product_specs`, `fuel_stations`) → 4. `fuel_transactions`,
attachments, OCR jobs → 5. ledger + budgets (+ backfill of existing core expense rows into
`vehicle_expenses` with `source_type='import'`) → 6. derived tables → 7. monitoring → 8. views →
9. RLS policies → 10. triggers & cron → 11. seed catalog (no prices).
