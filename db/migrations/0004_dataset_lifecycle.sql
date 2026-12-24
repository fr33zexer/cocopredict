-- 0004: dataset lifecycle (EXEC-02).
--  * datasets.period_key: the single period label every observation of a dataset must carry.
--    CSV import and manual input reject a different period (unit/period consistency).
--  * datasets.archived_at: soft archive of a user dataset. Never set on a demo dataset.
--  * datasets_guard(): a demo dataset keeps its period_key and cannot be archived.
--  * data_events(dataset_id, revision) index for audit lookups.

alter table app.datasets
  add column period_key  text        not null default 'annual-as-reported',
  add column archived_at timestamptz;

alter table app.datasets
  add constraint datasets_period_key_format check (period_key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  add constraint datasets_demo_not_archived check (mode <> 'demo' or archived_at is null);

create or replace function app.datasets_guard() returns trigger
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
    or new.period_key      is distinct from old.period_key
  ) then
    raise exception 'app.datasets: source definition of a demo dataset is immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

create index data_events_dataset_revision_idx on app.data_events (dataset_id, revision);

-- Repeat of the REVOKE block from 0003 (see the note at the top of that file).
revoke all on schema app from public, anon, authenticated, service_role;
revoke all on all tables    in schema app from public, anon, authenticated, service_role;
revoke all on all sequences in schema app from public, anon, authenticated, service_role;
revoke all on all functions in schema app from public, anon, authenticated, service_role;

alter default privileges in schema app revoke all on tables    from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on functions from public, anon, authenticated, service_role;
