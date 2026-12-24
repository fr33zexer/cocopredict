-- 0001: private application schema, runtime role (no login yet) and the five tables.
-- The schema `app` is deliberately NOT part of the Supabase Data API exposed schemas.
-- Privileges, RLS and immutability triggers follow in 0002 and 0003.

create schema if not exists app;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_runtime') then
    -- NOLOGIN until scripts/provision-runtime-role.ts sets a password that never touches Git.
    create role app_runtime nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- datasets
-- ---------------------------------------------------------------------------
create table app.datasets (
  id                  uuid primary key default gen_random_uuid(),
  slug                text        not null,
  name                text        not null,
  description         text,
  mode                text        not null,
  visibility          text        not null default 'private',
  quality_state       text        not null default 'user_declared',
  quality_notes       text,
  production_unit     text        not null,
  area_unit           text        not null default 'ha',
  observation_level   text,
  period_definition   text,
  age_definition      text,
  source_title        text,
  source_url          text,
  source_locator      text,
  source_sha256       text,
  created_by          uuid,       -- logical reference to auth.users (null for seed)
  revision            integer     not null default 1,
  active_model_run_id uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint datasets_slug_key           unique (slug),
  constraint datasets_slug_format        check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  constraint datasets_name_nonblank      check (length(btrim(name)) > 0),
  constraint datasets_mode_check         check (mode in ('demo', 'user_actual')),
  constraint datasets_visibility_check   check (visibility in ('public', 'private')),
  constraint datasets_quality_check      check (quality_state in ('provisional', 'user_declared')),
  constraint datasets_demo_is_public     check (mode <> 'demo' or visibility = 'public'),
  constraint datasets_demo_is_provisional check (mode <> 'demo' or quality_state = 'provisional'),
  constraint datasets_user_has_owner     check (mode = 'demo' or created_by is not null),
  constraint datasets_units_nonblank     check (length(btrim(production_unit)) > 0 and length(btrim(area_unit)) > 0),
  constraint datasets_revision_check     check (revision >= 1),
  constraint datasets_sha256_format      check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$')
);

-- ---------------------------------------------------------------------------
-- observations
-- ---------------------------------------------------------------------------
create table app.observations (
  id               uuid primary key default gen_random_uuid(),
  dataset_id       uuid        not null references app.datasets (id) on delete restrict,
  observation_code text        not null,
  period_key       text        not null,
  tree_age_years   numeric     not null,
  area_ha          numeric     not null,
  production       numeric     not null,
  origin           text        not null,
  source_locator   text,
  notes            text,
  row_status       text        not null default 'included',
  exclusion_reason text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint observations_identity_key  unique (dataset_id, observation_code, period_key),
  constraint observations_code_nonblank check (length(btrim(observation_code)) > 0),
  constraint observations_period_nonblank check (length(btrim(period_key)) > 0),
  -- `< 'Infinity'` also rejects NaN, which numeric sorts above Infinity.
  constraint observations_age_check     check (tree_age_years > 0 and tree_age_years < 'Infinity'::numeric),
  constraint observations_area_check    check (area_ha > 0 and area_ha < 'Infinity'::numeric),
  constraint observations_production_check check (production >= 0 and production < 'Infinity'::numeric),
  constraint observations_origin_check  check (origin in ('seed_actual', 'user_actual')),
  constraint observations_status_check  check (row_status in ('included', 'excluded', 'archived')),
  constraint observations_excluded_has_reason
    check (row_status <> 'excluded' or (exclusion_reason is not null and length(btrim(exclusion_reason)) > 0))
);

-- ---------------------------------------------------------------------------
-- model_runs
-- ---------------------------------------------------------------------------
create table app.model_runs (
  id                     uuid primary key default gen_random_uuid(),
  dataset_id             uuid        not null references app.datasets (id) on delete restrict,
  dataset_revision       integer     not null,
  run_version            integer     not null,
  status                 text        not null,
  algorithm              text        not null default 'ols_multiple_linear_regression',
  implementation_version text        not null,
  evaluation_method      text        not null default 'loocv',
  created_by             uuid,
  created_at             timestamptz not null default now(),
  snapshot_json          jsonb,
  snapshot_sha256        text,
  n_observations         integer,
  coefficients_json      jsonb,
  feature_ranges_json    jsonb,
  metrics_json           jsonb,
  oof_predictions_json   jsonb,
  diagnostics_json       jsonb,
  failure_code           text,

  constraint model_runs_version_key      unique (dataset_id, run_version),
  -- Target of the composite FKs below: guarantees a run belongs to the same dataset.
  constraint model_runs_dataset_id_id_key unique (dataset_id, id),
  constraint model_runs_status_check     check (status in ('succeeded', 'failed')),
  constraint model_runs_revision_check   check (dataset_revision >= 1),
  constraint model_runs_version_check    check (run_version >= 1),
  constraint model_runs_impl_nonblank    check (length(btrim(implementation_version)) > 0),
  constraint model_runs_sha256_format    check (snapshot_sha256 is null or snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  constraint model_runs_n_check          check (n_observations is null or n_observations > 0),
  constraint model_runs_succeeded_complete
    check (status <> 'succeeded' or (
      snapshot_json is not null and snapshot_sha256 is not null and n_observations is not null
      and coefficients_json is not null and metrics_json is not null
    )),
  constraint model_runs_failed_has_code
    check (status <> 'failed' or (failure_code is not null and length(btrim(failure_code)) > 0))
);

-- Circular reference, so it is added after model_runs exists. Composite FK: the active
-- run must belong to the SAME dataset. Nullable pointer: MATCH SIMPLE skips the check
-- when active_model_run_id is NULL. There is no second "is_active" flag to drift.
alter table app.datasets
  add constraint datasets_active_run_fk
  foreign key (id, active_model_run_id)
  references app.model_runs (dataset_id, id);

-- ---------------------------------------------------------------------------
-- predictions (saved by admin only; never become observations)
-- ---------------------------------------------------------------------------
create table app.predictions (
  id                   uuid primary key default gen_random_uuid(),
  dataset_id           uuid        not null,
  model_run_id         uuid        not null,
  created_by           uuid        not null, -- logical reference to auth.users
  tree_age_years       numeric     not null,
  area_ha              numeric     not null,
  predicted_production numeric     not null,
  production_unit      text        not null,
  warnings_json        jsonb       not null default '[]'::jsonb,
  scenario_group_id    uuid,
  created_at           timestamptz not null default now(),

  constraint predictions_run_fk
    foreign key (dataset_id, model_run_id) references app.model_runs (dataset_id, id) on delete restrict,
  constraint predictions_age_check  check (tree_age_years > 0 and tree_age_years < 'Infinity'::numeric),
  constraint predictions_area_check check (area_ha > 0 and area_ha < 'Infinity'::numeric),
  -- Negative estimates are stored as computed; only non-finite values are rejected.
  constraint predictions_value_finite check (predicted_production > '-Infinity'::numeric and predicted_production < 'Infinity'::numeric),
  constraint predictions_unit_nonblank check (length(btrim(production_unit)) > 0),
  constraint predictions_warnings_array check (jsonb_typeof(warnings_json) = 'array')
);

-- ---------------------------------------------------------------------------
-- data_events (audit)
-- ---------------------------------------------------------------------------
create table app.data_events (
  id                  uuid primary key default gen_random_uuid(),
  dataset_id          uuid        not null references app.datasets (id) on delete restrict,
  actor_id            uuid,
  revision            integer     not null,
  event_type          text        not null,
  reason              text,
  change_summary_json jsonb       not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),

  constraint data_events_revision_check check (revision >= 1),
  constraint data_events_type_check check (event_type in (
    'seed', 'dataset_create', 'import', 'manual_create', 'edit',
    'exclude', 'restore', 'archive', 'metadata_change'
  )),
  constraint data_events_summary_object check (jsonb_typeof(change_summary_json) = 'object')
);

-- ---------------------------------------------------------------------------
-- indexes on foreign keys and common lookups
-- ---------------------------------------------------------------------------
create index observations_dataset_status_idx on app.observations (dataset_id, row_status);
create index datasets_active_run_idx         on app.datasets (active_model_run_id) where active_model_run_id is not null;
create index predictions_run_idx             on app.predictions (dataset_id, model_run_id);
create index predictions_created_idx         on app.predictions (created_at desc);
create index data_events_dataset_idx         on app.data_events (dataset_id, created_at desc);
