-- 0002: immutability and integrity triggers.
-- Trigger functions use an empty search_path and fully qualified names.

create function app.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create trigger datasets_touch_updated_at
  before update on app.datasets for each row execute function app.touch_updated_at();
create trigger observations_touch_updated_at
  before update on app.observations for each row execute function app.touch_updated_at();

-- Dataset identity is fixed, revision never goes backwards, and a demo dataset keeps
-- its source definition (no silent unit or source correction).
create function app.datasets_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.slug is distinct from old.slug
     or new.mode is distinct from old.mode
     or new.created_at is distinct from old.created_at then
    raise exception 'app.datasets: id, slug, mode and created_at are immutable'
      using errcode = 'restrict_violation';
  end if;
  if new.revision < old.revision then
    raise exception 'app.datasets: revision must not decrease (% -> %)', old.revision, new.revision
      using errcode = 'restrict_violation';
  end if;
  if old.mode = 'demo' and (
       new.source_sha256   is distinct from old.source_sha256
    or new.source_title    is distinct from old.source_title
    or new.source_locator  is distinct from old.source_locator
    or new.production_unit is distinct from old.production_unit
    or new.area_unit       is distinct from old.area_unit
  ) then
    raise exception 'app.datasets: source definition of a demo dataset is immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

create trigger datasets_guard_update
  before update on app.datasets for each row execute function app.datasets_guard();

-- The active pointer may only reference a run that finished with status 'succeeded'.
-- Existence and same-dataset membership are enforced by the composite FK, not here.
create function app.datasets_active_run_status() returns trigger
language plpgsql set search_path = ''
as $$
declare
  run_status text;
begin
  if new.active_model_run_id is not null then
    select r.status into run_status from app.model_runs r where r.id = new.active_model_run_id;
    if run_status is not null and run_status <> 'succeeded' then
      raise exception 'app.datasets: active model run must have status succeeded'
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;

create trigger datasets_active_run_status_check
  before insert or update of active_model_run_id on app.datasets
  for each row execute function app.datasets_active_run_status();

-- Seed observations: source values never change and rows are never deleted.
-- Only working-set fields (row_status, exclusion_reason, notes) may change.
create function app.observations_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.origin = 'seed_actual' then
      raise exception 'app.observations: seed observations cannot be deleted'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  if new.id is distinct from old.id
     or new.dataset_id is distinct from old.dataset_id
     or new.origin is distinct from old.origin then
    raise exception 'app.observations: id, dataset_id and origin are immutable'
      using errcode = 'restrict_violation';
  end if;

  if old.origin = 'seed_actual' and (
       new.observation_code is distinct from old.observation_code
    or new.period_key       is distinct from old.period_key
    or new.tree_age_years   is distinct from old.tree_age_years
    or new.area_ha          is distinct from old.area_ha
    or new.production       is distinct from old.production
    or new.source_locator   is distinct from old.source_locator
  ) then
    raise exception 'app.observations: source values of a seed observation are immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

create trigger observations_guard_update
  before update on app.observations for each row execute function app.observations_guard();
create trigger observations_guard_delete
  before delete on app.observations for each row execute function app.observations_guard();

-- Finished runs, saved predictions and audit events are append-only.
create function app.reject_modification() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '%.%: rows are immutable (% rejected)', tg_table_schema, tg_table_name, tg_op
    using errcode = 'restrict_violation';
end
$$;

create trigger model_runs_immutable
  before update or delete on app.model_runs for each row execute function app.reject_modification();
create trigger predictions_immutable
  before update or delete on app.predictions for each row execute function app.reject_modification();
create trigger data_events_immutable
  before update or delete on app.data_events for each row execute function app.reject_modification();
