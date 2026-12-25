-- 0005: fixed-window request counters for rate limiting. Serverless instances share no memory,
-- so the counter lives in the database. key_hash is an HMAC of the client address; the address
-- itself is never stored.

create table app.rate_limits (
  bucket       text        not null,
  key_hash     text        not null,
  window_start timestamptz not null default now(),
  hits         integer     not null,

  primary key (bucket, key_hash),
  constraint rate_limits_bucket_format check (bucket ~ '^[a-z]{1,32}$'),
  constraint rate_limits_hash_format   check (key_hash ~ '^[0-9a-f]{64}$'),
  constraint rate_limits_hits_check    check (hits >= 0)
);

create index rate_limits_window_idx on app.rate_limits (window_start);

-- Counters are disposable: this is the only table where the runtime role may delete (old windows).
grant select, insert, update, delete on app.rate_limits to app_runtime;

alter table app.rate_limits enable row level security;
create policy rate_limits_all on app.rate_limits for all to app_runtime using (true) with check (true);

-- Repeat of the REVOKE block from 0003 (see the note at the top of that file).
revoke all on schema app from public, anon, authenticated, service_role;
revoke all on all tables    in schema app from public, anon, authenticated, service_role;
revoke all on all sequences in schema app from public, anon, authenticated, service_role;
revoke all on all functions in schema app from public, anon, authenticated, service_role;

alter default privileges in schema app revoke all on tables    from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema app revoke all on functions from public, anon, authenticated, service_role;
