import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cleanupTestData,
  countTestRows,
  expectPgError,
  ownerSql,
  runtimeSql,
  testSlug,
  type Sql,
} from "./helpers/db";

let owner: Sql;
let rt: Sql;
const actor = randomUUID();

async function newDataset(label: string): Promise<string> {
  const [d] = await rt<{ id: string }[]>`
    insert into app.datasets (slug, name, mode, visibility, production_unit, created_by)
    values (${testSlug(label)}, ${"Test " + label}, 'user_actual', 'private', 'kg/year as reported', ${actor})
    returning id`;
  return d!.id;
}

async function newRun(datasetId: string, version: number, status: "succeeded" | "failed" = "succeeded") {
  if (status === "failed") {
    const [r] = await rt<{ id: string }[]>`
      insert into app.model_runs (dataset_id, dataset_revision, run_version, status, implementation_version, failure_code)
      values (${datasetId}, 1, ${version}, 'failed', 'test', 'TEST_FAILURE') returning id`;
    return r!.id;
  }
  const [r] = await rt<{ id: string }[]>`
    insert into app.model_runs (dataset_id, dataset_revision, run_version, status, implementation_version,
      snapshot_json, snapshot_sha256, n_observations, coefficients_json, metrics_json)
    values (${datasetId}, 1, ${version}, 'succeeded', 'test',
      ${rt.json({ fixture: true })}, ${"a".repeat(64)}, 5, ${rt.json({ fixture: true })}, ${rt.json({ fixture: true })})
    returning id`;
  return r!.id;
}

async function newObs(datasetId: string, code: string, origin = "user_actual") {
  const [o] = await rt<{ id: string }[]>`
    insert into app.observations (dataset_id, observation_code, period_key, tree_age_years, area_ha, production, origin)
    values (${datasetId}, ${code}, 'p1', 10, 0.5, 100, ${origin}) returning id`;
  return o!.id;
}

beforeAll(async () => {
  owner = await ownerSql();
  rt = await runtimeSql();
  await cleanupTestData(owner);
});

afterAll(async () => {
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
    const trg = await owner`
      select tgname, tgenabled from pg_trigger
      where tgname in ('observations_guard_delete','model_runs_immutable','predictions_immutable','data_events_immutable')`;
    expect(trg.length).toBe(4);
    expect(trg.every((t) => t.tgenabled === "O")).toBe(true);
  } finally {
    await rt.end({ timeout: 5 });
    await owner.end({ timeout: 5 });
  }
});

describe("privileges: Data API roles have no access to schema app", () => {
  it("anon, authenticated and service_role hold no privilege on any app relation", async () => {
    const rows = await owner<{ role: string; rel: string; priv: string }[]>`
      select r.role, c.relname as rel, p.priv
      from (values ('anon'), ('authenticated'), ('service_role')) as r(role)
      cross join pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'app'
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(priv)
      where c.relkind in ('r', 'p', 'v', 'm', 'S')
        and has_table_privilege(r.role, c.oid, p.priv)`;
    expect(rows).toEqual([]);
  });

  it("anon and authenticated have no USAGE or CREATE on schema app", async () => {
    const rows = await owner<{ role: string; priv: string }[]>`
      select r.role, p.priv from (values ('anon'), ('authenticated'), ('service_role')) as r(role)
      cross join (values ('USAGE'), ('CREATE')) as p(priv)
      where has_schema_privilege(r.role, 'app', p.priv)`;
    expect(rows).toEqual([]);
  });

  it("PUBLIC holds no ACL entry on any app schema, relation or function", async () => {
    const [rels] = await owner<{ n: number }[]>`
      select count(*)::int as n from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'app'
      cross join lateral aclexplode(c.relacl) a
      where a.grantee = 0`;
    const [fns] = await owner<{ n: number }[]>`
      select count(*)::int as n from pg_proc p
      join pg_namespace ns on ns.oid = p.pronamespace and ns.nspname = 'app'
      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where a.grantee = 0`;
    const [sch] = await owner<{ n: number }[]>`
      select count(*)::int as n from pg_namespace ns
      cross join lateral aclexplode(ns.nspacl) a
      where ns.nspname = 'app' and a.grantee = 0`;
    expect(rels!.n).toBe(0);
    expect(fns!.n).toBe(0);
    expect(sch!.n).toBe(0);
  });

  it("anon and authenticated cannot execute any function in schema app", async () => {
    const rows = await owner<{ role: string; fn: string }[]>`
      select r.role, p.proname as fn from (values ('anon'), ('authenticated'), ('service_role')) as r(role)
      cross join pg_proc p join pg_namespace ns on ns.oid = p.pronamespace and ns.nspname = 'app'
      where has_function_privilege(r.role, p.oid, 'EXECUTE')`;
    expect(rows).toEqual([]);
  });

  it("explicit has_table_privilege(anon/authenticated) = false on every data table", async () => {
    const out: Record<string, boolean> = {};
    for (const role of ["anon", "authenticated"]) {
      for (const t of ["datasets", "observations", "model_runs", "predictions", "data_events", "rate_limits"]) {
        const [r] = await owner<{ ok: boolean }[]>`
          select has_table_privilege(${role}, ${"app." + t}, 'SELECT, INSERT, UPDATE, DELETE') as ok`;
        out[`${role}.${t}`] = r!.ok;
      }
    }
    expect(Object.values(out).every((v) => v === false)).toBe(true);
    console.log("has_table_privilege(anon/authenticated, app.*) =", JSON.stringify(out));
  });

  it("row level security is enabled on all six tables", async () => {
    const rows = await owner<{ relname: string; relrowsecurity: boolean }[]>`
      select c.relname, c.relrowsecurity from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'app'
      where c.relname in ('datasets','observations','model_runs','predictions','data_events','rate_limits')`;
    expect(rows.length).toBe(6);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("app_runtime is least-privilege and cannot delete or update append-only tables", async () => {
    const [attrs] = await owner<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean }[]>`
      select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = 'app_runtime'`;
    expect(attrs).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });

    const [who] = await rt<{ u: string }[]>`select current_user as u`;
    expect(who!.u).toBe("app_runtime");

    const priv = async (table: string, p: string) => {
      const [r] = await owner<{ ok: boolean }[]>`select has_table_privilege('app_runtime', ${"app." + table}, ${p}) as ok`;
      return r!.ok;
    };
    for (const t of ["datasets", "observations", "model_runs", "predictions", "data_events"]) {
      expect(await priv(t, "DELETE")).toBe(false);
      expect(await priv(t, "TRUNCATE")).toBe(false);
    }
    for (const t of ["model_runs", "predictions", "data_events"]) {
      expect(await priv(t, "UPDATE")).toBe(false);
    }
    // Disposable counters are the one exception: old windows are deleted.
    expect(await priv("rate_limits", "DELETE")).toBe(true);
    expect(await priv("rate_limits", "TRUNCATE")).toBe(false);
    await expectPgError(rt`delete from app.datasets where slug = 'test-nonexistent'`, "42501");
    await expectPgError(rt`create table public.should_not_exist (id int)`, "42501");
  });
});

describe("constraints reject invalid writes (as app_runtime)", () => {
  it("datasets", async () => {
    const ins = (over: { slug?: string; mode?: string; vis?: string; by?: string | null; rev?: number }) => rt`
      insert into app.datasets (slug, name, mode, visibility, production_unit, created_by, revision, quality_state)
      values (${over.slug ?? testSlug("c")}, 'x', ${over.mode ?? "user_actual"}, ${over.vis ?? "private"},
              'kg/year', ${over.by === undefined ? actor : over.by}, ${over.rev ?? 1},
              ${over.mode === "demo" ? "provisional" : "user_declared"})`;
    await expectPgError(ins({ slug: "Bad Slug!" }), "23514", "datasets_slug_format");
    await expectPgError(ins({ mode: "other" }), "23514", "datasets_mode_check");
    await expectPgError(ins({ vis: "secret" }), "23514", "datasets_visibility_check");
    await expectPgError(ins({ mode: "demo", vis: "private", by: null }), "23514", "datasets_demo_is_public");
    await expectPgError(ins({ by: null }), "23514", "datasets_user_has_owner");
    await expectPgError(ins({ rev: 0 }), "23514", "datasets_revision_check");
    const slug = testSlug("dup");
    await ins({ slug });
    await expectPgError(ins({ slug }), "23505", "datasets_slug_key");
  });

  it("observations", async () => {
    const ds = await newDataset("obs");
    const ins = (v: { age?: string; area?: string; prod?: string; status?: string; reason?: string | null; code?: string }) =>
      rt`insert into app.observations (dataset_id, observation_code, period_key, tree_age_years, area_ha, production, origin, row_status, exclusion_reason)
         values (${ds}, ${v.code ?? randomUUID()}, 'p1', ${v.age ?? "10"}::numeric, ${v.area ?? "0.5"}::numeric, ${v.prod ?? "100"}::numeric,
                 'user_actual', ${v.status ?? "included"}, ${v.reason ?? null})`;
    await expectPgError(ins({ age: "0" }), "23514", "observations_age_check");
    await expectPgError(ins({ age: "-3" }), "23514", "observations_age_check");
    await expectPgError(ins({ age: "NaN" }), "23514", "observations_age_check");
    await expectPgError(ins({ area: "0" }), "23514", "observations_area_check");
    await expectPgError(ins({ area: "Infinity" }), "23514", "observations_area_check");
    await expectPgError(ins({ prod: "-1" }), "23514", "observations_production_check");
    await expectPgError(ins({ prod: "NaN" }), "23514", "observations_production_check");
    await expectPgError(ins({ status: "deleted" }), "23514", "observations_status_check");
    await expectPgError(ins({ status: "excluded" }), "23514", "observations_excluded_has_reason");
    await expectPgError(ins({ status: "excluded", reason: "   " }), "23514", "observations_excluded_has_reason");
    await ins({ code: "dup-1", prod: "0" }); // production = 0 is allowed by the contract
    await expectPgError(ins({ code: "dup-1" }), "23505", "observations_identity_key");
  });

  it("model_runs and predictions", async () => {
    const ds = await newDataset("runs");
    await expectPgError(
      rt`insert into app.model_runs (dataset_id, dataset_revision, run_version, status, implementation_version)
         values (${ds}, 1, 1, 'succeeded', 'test')`,
      "23514",
      "model_runs_succeeded_complete",
    );
    await expectPgError(
      rt`insert into app.model_runs (dataset_id, dataset_revision, run_version, status, implementation_version)
         values (${ds}, 1, 1, 'failed', 'test')`,
      "23514",
      "model_runs_failed_has_code",
    );
    await expectPgError(
      rt`insert into app.model_runs (dataset_id, dataset_revision, run_version, status, implementation_version)
         values (${ds}, 1, 1, 'running', 'test')`,
      "23514",
      "model_runs_status_check",
    );
    const run = await newRun(ds, 1);
    await expectPgError(newRun(ds, 1), "23505", "model_runs_version_key");
    await expectPgError(
      rt`insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha, predicted_production, production_unit)
         values (${ds}, ${run}, ${actor}, 0, 1, 1, 'kg')`,
      "23514",
      "predictions_age_check",
    );
    // A negative estimate is stored as computed.
    await rt`insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha, predicted_production, production_unit)
             values (${ds}, ${run}, ${actor}, 18, 0.006, -216.4, 'kg')`;
    await expectPgError(
      rt`insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha, predicted_production, production_unit)
         values (${ds}, ${run}, ${actor}, 18, 0.006, 'NaN'::numeric, 'kg')`,
      "23514",
      "predictions_value_finite",
    );
  });

  it("data_events", async () => {
    const ds = await newDataset("events");
    await expectPgError(
      rt`insert into app.data_events (dataset_id, revision, event_type) values (${ds}, 1, 'hack')`,
      "23514",
      "data_events_type_check",
    );
    await rt`insert into app.data_events (dataset_id, actor_id, revision, event_type) values (${ds}, ${actor}, 1, 'dataset_create')`;
  });
});

describe("cross-dataset coupling (composite foreign keys)", () => {
  it("active model run must belong to the same dataset; own succeeded run is accepted", async () => {
    const a = await newDataset("xa");
    const b = await newDataset("xb");
    const runB = await newRun(b, 1);
    const runA = await newRun(a, 1);

    // The run exists and is 'succeeded', so only the composite FK can reject this.
    await expectPgError(
      rt`update app.datasets set active_model_run_id = ${runB} where id = ${a}`,
      "23503",
      "datasets_active_run_fk",
    );
    const bad = await rt`select active_model_run_id from app.datasets where id = ${a}`;
    expect(bad[0]!.active_model_run_id).toBeNull();

    await rt`update app.datasets set active_model_run_id = ${runA} where id = ${a}`;
    const ok = await rt`select active_model_run_id from app.datasets where id = ${a}`;
    expect(ok[0]!.active_model_run_id).toBe(runA);
  });

  it("a failed run cannot be activated", async () => {
    const a = await newDataset("failed");
    const failedRun = await newRun(a, 1, "failed");
    await expectPgError(
      rt`update app.datasets set active_model_run_id = ${failedRun} where id = ${a}`,
      "23001",
      "must have status succeeded",
    );
  });

  it("a prediction cannot reference a run of another dataset", async () => {
    const a = await newDataset("pa");
    const b = await newDataset("pb");
    const runB = await newRun(b, 1);
    await expectPgError(
      rt`insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha, predicted_production, production_unit)
         values (${a}, ${runB}, ${actor}, 10, 1, 5, 'kg')`,
      "23503",
      "predictions_run_fk",
    );
  });

  it("a non-existent run id is rejected", async () => {
    const a = await newDataset("ghost");
    await expectPgError(
      rt`update app.datasets set active_model_run_id = ${randomUUID()} where id = ${a}`,
      "23503",
      "datasets_active_run_fk",
    );
  });
});

describe("immutability triggers", () => {
  it("seed observation: source values and deletion are rejected; working-set fields may change", async () => {
    const ds = await newDataset("seed");
    const id = await newObs(ds, "SEED-1", "seed_actual");

    await expectPgError(rt`update app.observations set tree_age_years = 11 where id = ${id}`, "23001", "immutable");
    await expectPgError(rt`update app.observations set area_ha = 0.6 where id = ${id}`, "23001", "immutable");
    await expectPgError(rt`update app.observations set production = 101 where id = ${id}`, "23001", "immutable");
    await expectPgError(rt`update app.observations set observation_code = 'X' where id = ${id}`, "23001", "immutable");
    await expectPgError(rt`update app.observations set origin = 'user_actual' where id = ${id}`, "23001", "immutable");
    await expectPgError(owner`delete from app.observations where id = ${id}`, "23001", "cannot be deleted");

    await rt`update app.observations set row_status = 'excluded', exclusion_reason = 'test exclusion' where id = ${id}`;
    await rt`update app.observations set row_status = 'included', exclusion_reason = null where id = ${id}`;
    const [row] = await rt`select tree_age_years::text as a, area_ha::text as h, production::text as p from app.observations where id = ${id}`;
    expect(row).toEqual({ a: "10", h: "0.5", p: "100" });
  });

  it("user observation values may be edited (audit is the application's job)", async () => {
    const ds = await newDataset("user");
    const id = await newObs(ds, "U-1");
    await rt`update app.observations set production = 150 where id = ${id}`;
    await expectPgError(rt`update app.observations set dataset_id = ${await newDataset("other")} where id = ${id}`, "23001");
  });

  it("finished model runs, predictions and events are append-only, even for the owner", async () => {
    const ds = await newDataset("append");
    const run = await newRun(ds, 1);
    await rt`insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha, predicted_production, production_unit)
             values (${ds}, ${run}, ${actor}, 10, 1, 5, 'kg')`;
    await rt`insert into app.data_events (dataset_id, revision, event_type) values (${ds}, 1, 'dataset_create')`;

    await expectPgError(owner`update app.model_runs set n_observations = 6 where id = ${run}`, "23001", "immutable");
    await expectPgError(owner`delete from app.model_runs where id = ${run}`, "23001", "immutable");
    await expectPgError(owner`update app.predictions set predicted_production = 6 where dataset_id = ${ds}`, "23001", "immutable");
    await expectPgError(owner`delete from app.predictions where dataset_id = ${ds}`, "23001", "immutable");
    await expectPgError(owner`update app.data_events set reason = 'x' where dataset_id = ${ds}`, "23001", "immutable");
    await expectPgError(owner`delete from app.data_events where dataset_id = ${ds}`, "23001", "immutable");

    // And the runtime role is stopped earlier, at the privilege level.
    await expectPgError(rt`update app.model_runs set n_observations = 6 where id = ${run}`, "42501");
    await expectPgError(rt`delete from app.predictions where dataset_id = ${ds}`, "42501");
  });

  it("dataset identity is fixed and revision never decreases", async () => {
    const ds = await newDataset("rev");
    await rt`update app.datasets set revision = revision + 1 where id = ${ds}`;
    await expectPgError(rt`update app.datasets set revision = 1 where id = ${ds}`, "23001", "revision must not decrease");
    await expectPgError(rt`update app.datasets set slug = ${testSlug("renamed")} where id = ${ds}`, "23001", "immutable");
    await expectPgError(rt`update app.datasets set mode = 'demo' where id = ${ds}`, "23001", "immutable");
  });

  it("demo dataset keeps its source definition", async () => {
    const slug = testSlug("demo");
    const [d] = await rt<{ id: string }[]>`
      insert into app.datasets (slug, name, mode, visibility, quality_state, production_unit, source_sha256)
      values (${slug}, 'Test demo', 'demo', 'public', 'provisional', 'kg/year as reported', ${"b".repeat(64)})
      returning id`;
    await expectPgError(rt`update app.datasets set production_unit = 'ton/year' where id = ${d!.id}`, "23001", "demo dataset is immutable");
    await expectPgError(rt`update app.datasets set source_sha256 = ${"c".repeat(64)} where id = ${d!.id}`, "23001", "demo dataset is immutable");
    await rt`update app.datasets set description = 'descriptive metadata may change' where id = ${d!.id}`;
  });
});
