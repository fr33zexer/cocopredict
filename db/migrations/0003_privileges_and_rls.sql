-- 0003: least privilege. Nothing in schema `app` is reachable through the Data API roles.
-- IMPORTANT for future migrations: re-run the REVOKE block at the end of any migration
-- that creates tables or functions, because Supabase may carry global default grants.

revoke all on schema app from public, anon, authenticated, service_role;
revoke all on all tables    in schema app from public, anon, authenticated, service_role;
revoke all on all sequences in schema app from public, anon, authenticated, service_role;
revoke all on all functions in schema app from public, anon, authenticated, service_role;

alter default privileges in schema app revoke all on tables    from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on functions from public, anon, authenticated, service_role;

-- Runtime role: only what the application needs. No DELETE anywhere, no UPDATE on
-- append-only tables.
grant usage on schema app to app_runtime;
grant select, insert, update on app.datasets     to app_runtime;
grant select, insert, update on app.observations to app_runtime;
grant select, insert         on app.model_runs   to app_runtime;
grant select, insert         on app.predictions  to app_runtime;
grant select, insert         on app.data_events  to app_runtime;

-- Defense in depth: even if the schema were exposed by mistake, RLS has no policy for
-- anon/authenticated, so they would see nothing. The owner (migrations) bypasses RLS.
alter table app.datasets     enable row level security;
alter table app.observations enable row level security;
alter table app.model_runs   enable row level security;
alter table app.predictions  enable row level security;
alter table app.data_events  enable row level security;

create policy datasets_select     on app.datasets     for select to app_runtime using (true);
create policy datasets_insert     on app.datasets     for insert to app_runtime with check (true);
create policy datasets_update     on app.datasets     for update to app_runtime using (true) with check (true);
create policy observations_select on app.observations for select to app_runtime using (true);
create policy observations_insert on app.observations for insert to app_runtime with check (true);
create policy observations_update on app.observations for update to app_runtime using (true) with check (true);
create policy model_runs_select   on app.model_runs   for select to app_runtime using (true);
create policy model_runs_insert   on app.model_runs   for insert to app_runtime with check (true);
create policy predictions_select  on app.predictions  for select to app_runtime using (true);
create policy predictions_insert  on app.predictions  for insert to app_runtime with check (true);
create policy data_events_select  on app.data_events  for select to app_runtime using (true);
create policy data_events_insert  on app.data_events  for insert to app_runtime with check (true);

alter role app_runtime set statement_timeout = '30s';
alter role app_runtime set idle_in_transaction_session_timeout = '30s';
