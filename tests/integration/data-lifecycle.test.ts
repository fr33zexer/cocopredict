import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, runtimeSql, testSlug, type Sql } from "./helpers/db";
import { signInForCookies, type Jar } from "./helpers/auth";

// Only the cookie TRANSPORT is simulated; every auth decision is made by the real Supabase Auth server.
const h = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...h.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      h.jar.set(name, value);
    },
  }),
}));

import { HttpError } from "@/server/http/errors";
import { getViewer } from "@/server/auth/viewer";
import {
  archiveDataset,
  createPrivateDataset,
  getAccessibleDataset,
  getDatasetDetail,
  updateDatasetMetadata,
  type DatasetSummary,
} from "@/server/datasets/service";
import {
  addObservation,
  archiveObservation,
  editObservation,
  excludeObservation,
  listObservations,
  restoreObservation,
} from "@/server/datasets/observations";
import { commitImport, previewImport } from "@/server/datasets/import";
import { exportDataset, getAnalytics, listDataEvents } from "@/server/datasets/insights";
import { DEMO_SLUG, seedDemoDataset, SeedError } from "@/lib/seed-db";
import { parseCsv } from "@/lib/data/csv";
import { IMPORT_HEADER, MAX_IMPORT_BYTES } from "@/lib/data/import-validate";

const root = path.resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(readFileSync(path.join(root, "data/seed/seed_manifest.json"), "utf8"));
const seedBytes = readFileSync(path.join(root, "data/seed", manifest.seed_file));
const seedCsv = seedBytes.toString("utf8").trim().split("\n").slice(1).map((l) => l.split(","));

let owner: Sql;
let runtime: Sql;
let adminSession: Jar;
const ADMIN_IDS = process.env.ADMIN_USER_IDS ?? "";
const OTHER_ID = randomUUID();

const useGuest = () => {
  h.jar.clear();
  process.env.ADMIN_USER_IDS = ADMIN_IDS;
};
const useNonAdmin = () => {
  h.jar.clear();
  for (const [k, v] of adminSession) h.jar.set(k, v);
  process.env.ADMIN_USER_IDS = OTHER_ID;
};
const useAdmin = () => {
  h.jar.clear();
  for (const [k, v] of adminSession) h.jar.set(k, v);
  process.env.ADMIN_USER_IDS = ADMIN_IDS;
};

async function rejects(p: Promise<unknown>): Promise<HttpError> {
  try {
    await p;
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return e;
  }
  throw new Error("expected the call to be rejected, but it succeeded");
}
async function rejectsWith(p: Promise<unknown>, status: number, code?: string) {
  const e = await rejects(p);
  expect(e.status).toBe(status);
  if (code) expect(e.code).toBe(code);
  return e;
}

const enc = (s: string) => new TextEncoder().encode(s);
const H = IMPORT_HEADER.join(",");
const csvRow = (code: string, age: string, area: string, prod: string, o: Partial<Record<string, string>> = {}) =>
  [code, o.period ?? "annual-as-reported", age, area, prod, o.pu ?? "kg/year as reported", o.au ?? "ha", o.loc ?? "", o.notes ?? ""].join(",");
const csv = (...rows: string[]) => [H, ...rows].join("\n") + "\n";

async function snap(datasetId: string) {
  const [r] = await owner<{ rev: number; obs: number; ev: number }[]>`
    select (select revision from app.datasets where id = ${datasetId}::uuid) as rev,
           (select count(*) from app.observations where dataset_id = ${datasetId}::uuid)::int as obs,
           (select count(*) from app.data_events where dataset_id = ${datasetId}::uuid)::int as ev`;
  return r!;
}
async function lastEvent(datasetId: string) {
  const [e] = await owner<{ event_type: string; revision: number; reason: string | null; actor_id: string | null; change_summary_json: Record<string, unknown> }[]>`
    select event_type, revision, reason, actor_id, change_summary_json from app.data_events
    where dataset_id = ${datasetId}::uuid order by created_at desc, revision desc limit 1`;
  return e!;
}

let demo: DatasetSummary; // a TEST copy of the demo dataset (seeded under a test- slug)
let userA: DatasetSummary;
let userB: DatasetSummary;
const mkUser = async (label: string, extra: Record<string, string> = {}) =>
  createPrivateDataset({ slug: testSlug(label), name: `Test ${label}`, productionUnit: "kg/year as reported", ...extra });

async function demoObs(code: string) {
  const [o] = await owner<{ id: string }[]>`select id from app.observations where dataset_id = ${demo.id}::uuid and observation_code = ${code}`;
  return o!.id;
}
async function firstObs(datasetId: string, code: string) {
  const [o] = await owner<{ id: string }[]>`select id from app.observations where dataset_id = ${datasetId}::uuid and observation_code = ${code}`;
  return o!.id;
}

beforeAll(async () => {
  owner = await ownerSql();
  runtime = await runtimeSql();
  await cleanupTestData(owner);
  adminSession = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  useAdmin();
  const slug = testSlug("demo");
  await seedDemoDataset(runtime, seedBytes, manifest, slug);
  demo = (await getAccessibleDataset(await getViewer(), slug))!;
  userA = await mkUser("a");
  userB = await mkUser("b");
});
beforeEach(() => useAdmin());

afterAll(async () => {
  process.env.ADMIN_USER_IDS = ADMIN_IDS;
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await runtime.end({ timeout: 5 });
    await owner.end({ timeout: 5 });
  }
});

// ---------------------------------------------------------------------------
describe("seed", () => {
  it("the real demo dataset has 26 rows whose values equal the CSV, public + provisional + demo", async () => {
    await seedDemoDataset(runtime, seedBytes, manifest); // idempotent: creates it only if absent
    const [d] = await owner`select id, mode, visibility, quality_state, period_key, source_sha256, source_url, production_unit, area_unit
                            from app.datasets where slug = ${DEMO_SLUG}`;
    expect(d).toMatchObject({
      mode: "demo",
      visibility: "public",
      quality_state: "provisional",
      period_key: "annual-as-reported",
      source_sha256: manifest.sha256,
      production_unit: "kg/year as reported",
      area_unit: "ha as reported",
    });
    const rows = await owner<{ observation_code: string; age: string; area: string; prod: string; origin: string; row_status: string }[]>`
      select observation_code, tree_age_years::text age, area_ha::text area, production::text prod, origin, row_status
      from app.observations where dataset_id = ${d!.id} order by observation_code`;
    expect(rows).toHaveLength(26);
    for (const [i, r] of seedCsv.entries()) {
      expect(rows[i]!.observation_code).toBe(r[0]);
      expect(Number(rows[i]!.age)).toBe(Number(r[1]));
      expect(Number(rows[i]!.area)).toBe(Number(r[2]));
      expect(Number(rows[i]!.prod)).toBe(Number(r[3]));
      expect(rows[i]!.origin).toBe("seed_actual");
    }
    const [mm] = await owner`select min(tree_age_years)::float8 amin, max(tree_age_years)::float8 amax,
      min(area_ha)::float8 lmin, max(area_ha)::float8 lmax, min(production)::float8 pmin, max(production)::float8 pmax
      from app.observations where dataset_id = ${d!.id}`;
    const col = (i: number) => seedCsv.map((r) => Number(r[i]));
    expect(mm).toEqual({
      amin: Math.min(...col(1)), amax: Math.max(...col(1)),
      lmin: Math.min(...col(2)), lmax: Math.max(...col(2)),
      pmin: Math.min(...col(3)), pmax: Math.max(...col(3)),
    });
    console.log("seed min/max (db = csv):", JSON.stringify(mm));
  });

  it("the seed wrote a data_event with citation, source_url and checksum", async () => {
    const ev = await lastEvent(demo.id);
    expect(ev.event_type).toBe("seed");
    expect(ev.actor_id).toBeNull();
    expect(ev.change_summary_json).toMatchObject({
      source_url: manifest.source_url,
      seed_file_sha256: manifest.sha256,
      original_pdf_sha256: manifest.original_pdf_sha256,
      rows_inserted: 26,
    });
    expect(String(ev.change_summary_json.citation)).toContain("Alghifari (2026)");
  });

  it("rerun inserts nothing, keeps 26 rows, revision and event count", async () => {
    const before = await snap(demo.id);
    const out = await seedDemoDataset(runtime, seedBytes, manifest, (await getAccessibleDataset(await getViewer(), demo.id))!.slug);
    expect(out).toMatchObject({ rowsInserted: 0, rowsExisting: 26, eventWritten: false, datasetCreated: false });
    expect(await snap(demo.id)).toEqual(before);
    expect(before.obs).toBe(26);
  });

  it("rerun does not overwrite an admin exclusion", async () => {
    await excludeObservation(demo.id, await demoObs("ACEH-024"), { expectedRevision: 1, reason: "uji: pengaruh besar, hanya ditandai" });
    const before = await snap(demo.id);
    await seedDemoDataset(runtime, seedBytes, manifest, demo.slug);
    expect(await snap(demo.id)).toEqual(before);
    const [o] = await owner`select row_status, exclusion_reason from app.observations where id = ${await demoObs("ACEH-024")}`;
    expect(o).toMatchObject({ row_status: "excluded", exclusion_reason: "uji: pengaruh besar, hanya ditandai" });
    await restoreObservation(demo.id, await demoObs("ACEH-024"), { expectedRevision: 2, reason: "uji selesai" });
    expect((await snap(demo.id)).rev).toBe(3);
  });

  it("a seed file with a changed byte is refused before anything is written", async () => {
    const tampered = new Uint8Array(seedBytes);
    tampered[tampered.length - 5] = tampered[tampered.length - 5]! ^ 1;
    const slug = testSlug("tamper");
    await expect(seedDemoDataset(runtime, tampered, manifest, slug)).rejects.toBeInstanceOf(SeedError);
    expect((await owner`select 1 from app.datasets where slug = ${slug}`).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("access: guest and non-admin are rejected by every new mutation, nothing is written", () => {
  const mutations: Array<[string, () => Promise<unknown>]> = [];
  beforeAll(async () => {
    const obsId = await firstObs(demo.id, "ACEH-001");
    const userObsId = randomUUID();
    mutations.push(
      ["addObservation", () => addObservation(userA.id, { expectedRevision: 1, observationCode: "G-1", treeAgeYears: "5", areaHa: "0.1", production: "10" })],
      ["editObservation", () => editObservation(userA.id, userObsId, { expectedRevision: 1, notes: "x" })],
      ["archiveObservation", () => archiveObservation(userA.id, userObsId, { expectedRevision: 1 })],
      ["excludeObservation", () => excludeObservation(demo.id, obsId, { expectedRevision: demo.revision, reason: "x" })],
      ["restoreObservation", () => restoreObservation(demo.id, obsId, { expectedRevision: demo.revision, reason: "x" })],
      ["updateDatasetMetadata", () => updateDatasetMetadata(userA.id, { expectedRevision: 1, name: "hacked" })],
      ["archiveDataset", () => archiveDataset(userA.id, { expectedRevision: 1, reason: "x" })],
      ["previewImport", () => previewImport(userA.id, enc(csv(csvRow("G-1", "5", "0.1", "10"))))],
      ["commitImport", () => commitImport(userA.id, enc(csv(csvRow("G-1", "5", "0.1", "10"))), { expectedRevision: 1 })],
    );
  });

  it.each([
    ["guest", useGuest, 401],
    ["non-admin", useNonAdmin, 403],
  ] as const)("%s", async (_name, use, status) => {
    const beforeA = await snap(userA.id);
    const beforeD = await snap(demo.id);
    expect(mutations).toHaveLength(9);
    for (const [name, call] of mutations) {
      use();
      const e = await rejects(call());
      expect(e.status, name).toBe(status);
    }
    expect(await snap(userA.id)).toEqual(beforeA);
    expect(await snap(demo.id)).toEqual(beforeD);
  });

  it("a guest with an INVALID payload is still 401, never a validation error", async () => {
    useGuest();
    await rejectsWith(excludeObservation(demo.id, "nope", { expectedRevision: -5, reason: "" }), 401);
    await rejectsWith(commitImport(userA.id, new Uint8Array(MAX_IMPORT_BYTES + 1), { expectedRevision: 1 }), 401);
  });

  it("private data does not leak to guest or non-admin through read, analytics, export or events (all null = 404)", async () => {
    useAdmin();
    await addObservation(userB.id, { expectedRevision: 1, observationCode: "P-1", treeAgeYears: "5", areaHa: "0.1", production: "10" });
    for (const use of [useGuest, useNonAdmin]) {
      use();
      const v = await getViewer();
      for (const key of [userB.id, userB.slug]) {
        expect(await getAccessibleDataset(v, key)).toBeNull();
        expect(await getDatasetDetail(v, key)).toBeNull();
        expect(await listObservations(v, key)).toBeNull();
        expect(await getAnalytics(v, key)).toBeNull();
        expect(await exportDataset(v, key, "active")).toBeNull();
        expect(await exportDataset(v, key, "all")).toBeNull();
        expect(await listDataEvents(v, key)).toBeNull();
      }
    }
    useAdmin();
    const v = await getViewer();
    expect((await listObservations(v, userB.id))!.total).toBe(1);
    expect((await getAnalytics(v, userB.id))!.result.n).toBe(1);
    expect((await exportDataset(v, userB.id, "all"))!.csv).toContain("P-1");
    expect((await listDataEvents(v, userB.id))!.total).toBeGreaterThanOrEqual(2);
  });

  it("guest may read the public demo: observations, analytics, export, events (no actor id)", async () => {
    useGuest();
    const v = await getViewer();
    expect((await listObservations(v, demo.id))!.total).toBe(26);
    expect((await getAnalytics(v, demo.id))!.result.n).toBe(26);
    expect((await exportDataset(v, demo.id, "all"))!.csv.split("\n").length).toBeGreaterThan(26);
    const ev = await listDataEvents(v, demo.id);
    expect(ev!.total).toBeGreaterThan(0);
    expect(JSON.stringify(ev)).not.toContain(ADMIN_IDS.split(",")[0]!.trim());
  });
});

// ---------------------------------------------------------------------------
describe("demo dataset: only exclude / restore, source values immutable", () => {
  it("exclude and restore need a reason", async () => {
    const id = await demoObs("ACEH-015");
    const rev = (await snap(demo.id)).rev;
    await expect(excludeObservation(demo.id, id, { expectedRevision: rev, reason: "" })).rejects.toThrow();
    await expect(excludeObservation(demo.id, id, { expectedRevision: rev, reason: "   " })).rejects.toThrow();
    expect((await snap(demo.id)).rev).toBe(rev);
  });

  it("exclude: revision + 1, event with reason, row excluded, values unchanged, analytics skip it", async () => {
    const id = await demoObs("ACEH-015");
    const before = await snap(demo.id);
    const [orig] = await owner`select tree_age_years::text a, area_ha::text b, production::text c from app.observations where id = ${id}`;
    const r = await excludeObservation(demo.id, id, { expectedRevision: before.rev, reason: "uji eksklusi" });
    expect(r.datasetRevision).toBe(before.rev + 1);
    expect(r.observation).toMatchObject({ rowStatus: "excluded", exclusionReason: "uji eksklusi" });
    const ev = await lastEvent(demo.id);
    expect(ev).toMatchObject({ event_type: "exclude", revision: before.rev + 1, reason: "uji eksklusi" });
    const [now] = await owner`select tree_age_years::text a, area_ha::text b, production::text c from app.observations where id = ${id}`;
    expect(now).toEqual(orig);
    expect((await getAnalytics(await getViewer(), demo.id))!.result.n).toBe(25);
    // excluding twice is an invalid transition
    await rejectsWith(excludeObservation(demo.id, id, { expectedRevision: before.rev + 1, reason: "lagi" }), 409, "INVALID_TRANSITION");
  });

  it("restore: revision + 1, event, row included again", async () => {
    const id = await demoObs("ACEH-015");
    const before = await snap(demo.id);
    const r = await restoreObservation(demo.id, id, { expectedRevision: before.rev, reason: "uji pemulihan" });
    expect(r.observation).toMatchObject({ rowStatus: "included", exclusionReason: null });
    expect((await lastEvent(demo.id))).toMatchObject({ event_type: "restore", revision: before.rev + 1, reason: "uji pemulihan" });
    await rejectsWith(restoreObservation(demo.id, id, { expectedRevision: before.rev + 1, reason: "lagi" }), 409, "INVALID_TRANSITION");
  });

  it("add, edit, archive, import and metadata change are refused on a demo dataset (422), nothing written", async () => {
    const id = await demoObs("ACEH-001");
    const before = await snap(demo.id);
    const rev = before.rev;
    await rejectsWith(addObservation(demo.id, { expectedRevision: rev, observationCode: "X-1", treeAgeYears: "5", areaHa: "1", production: "1" }), 422, "DEMO_READONLY");
    await rejectsWith(editObservation(demo.id, id, { expectedRevision: rev, production: "1" }), 422, "DEMO_READONLY");
    await rejectsWith(archiveObservation(demo.id, id, { expectedRevision: rev }), 422, "DEMO_READONLY");
    await rejectsWith(updateDatasetMetadata(demo.id, { expectedRevision: rev, name: "x" }), 422, "DEMO_READONLY");
    await rejectsWith(archiveDataset(demo.id, { expectedRevision: rev, reason: "x" }), 422, "DEMO_READONLY");
    await rejectsWith(previewImport(demo.id, enc(csv(csvRow("X-1", "5", "1", "1")))), 422, "DEMO_READONLY");
    await rejectsWith(commitImport(demo.id, enc(csv(csvRow("X-1", "5", "1", "1"))), { expectedRevision: rev }), 422, "DEMO_READONLY");
    expect(await snap(demo.id)).toEqual(before);
  });

  it("the database itself refuses to change a seed value, even for the owner role", async () => {
    const id = await demoObs("ACEH-001");
    await expect(owner`update app.observations set production = 1 where id = ${id}`).rejects.toThrow(/immutable/);
    await expect(owner`update app.datasets set production_unit = 'nuts' where id = ${demo.id}`).rejects.toThrow(/immutable/);
  });
});

// ---------------------------------------------------------------------------
describe("user dataset lifecycle: revision and audit for every mutation type", () => {
  let ds: DatasetSummary;
  let obsId: string;
  beforeAll(async () => {
    useAdmin();
    ds = await mkUser("life");
  });

  it("create -> dataset_create event at revision 1", async () => {
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "dataset_create", revision: 1 });
  });

  it("manual add: revision + 1, manual_create event, exact text preserved", async () => {
    const r = await addObservation(ds.id, { expectedRevision: 1, observationCode: "U-1", treeAgeYears: "12", areaHa: "0.0150", production: "400", notes: "catatan" });
    expect(r.datasetRevision).toBe(2);
    expect(r.observation).toMatchObject({ treeAgeYears: "12", areaHa: "0.0150", production: "400", origin: "user_actual", rowStatus: "included" });
    obsId = r.observation.id;
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "manual_create", revision: 2 });
  });

  it("add: duplicate id -> 409, period mismatch -> 422, invalid numbers -> validation error; nothing written", async () => {
    const before = await snap(ds.id);
    await rejectsWith(addObservation(ds.id, { expectedRevision: 2, observationCode: "U-1", treeAgeYears: "5", areaHa: "1", production: "1" }), 409, "DUPLICATE_ID");
    await rejectsWith(addObservation(ds.id, { expectedRevision: 2, observationCode: "U-2", periodKey: "2020", treeAgeYears: "5", areaHa: "1", production: "1" }), 422, "PERIOD_MISMATCH");
    for (const bad of [
      { treeAgeYears: "0" }, { treeAgeYears: "-1" }, { treeAgeYears: "abc" }, { treeAgeYears: "NaN" }, { treeAgeYears: "1,5" },
      { areaHa: "0" }, { areaHa: "Infinity" }, { production: "-1" }, { production: "1e3" },
    ]) {
      await expect(addObservation(ds.id, { expectedRevision: 2, observationCode: "U-9", treeAgeYears: "5", areaHa: "1", production: "1", ...bad })).rejects.toThrow();
    }
    expect(await snap(ds.id)).toEqual(before);
  });

  it("add: zero production is accepted with a warning; identical numbers under another id are flagged", async () => {
    const z = await addObservation(ds.id, { expectedRevision: 2, observationCode: "U-0", treeAgeYears: "7", areaHa: "0.5", production: "0" });
    expect(z.warnings).toContain("ZERO_PRODUCTION");
    const twin = await addObservation(ds.id, { expectedRevision: 3, observationCode: "U-1b", treeAgeYears: "12", areaHa: "0.015", production: "400" });
    expect(twin.warnings).toContain("IDENTICAL_VALUES:U-1");
    expect(twin.datasetRevision).toBe(4);
  });

  it("edit numbers of an included row: revision + 1 and before/after in the event", async () => {
    const r = await editObservation(ds.id, obsId, { expectedRevision: 4, production: "450" });
    expect(r.datasetRevision).toBe(5);
    const ev = await lastEvent(ds.id);
    expect(ev).toMatchObject({ event_type: "edit", revision: 5 });
    expect(ev.change_summary_json).toMatchObject({ before: { production: "400" }, after: { production: "450" }, working_set_changed: true });
  });

  it("edit notes only: audited at the same revision (working set unchanged)", async () => {
    const r = await editObservation(ds.id, obsId, { expectedRevision: 5, notes: "catatan baru" });
    expect(r.datasetRevision).toBe(5);
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "edit", revision: 5 });
    await rejectsWith(editObservation(ds.id, obsId, { expectedRevision: 5, notes: "catatan baru" }), 422, "NO_CHANGES");
  });

  it("exclude/restore on a user dataset, then soft archive", async () => {
    await excludeObservation(ds.id, obsId, { expectedRevision: 5, reason: "diragukan" });
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "exclude", revision: 6 });
    await restoreObservation(ds.id, obsId, { expectedRevision: 6, reason: "sudah dicek" });
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "restore", revision: 7 });
    const r = await archiveObservation(ds.id, obsId, { expectedRevision: 7, reason: "salah input" });
    expect(r.observation.rowStatus).toBe("archived");
    expect(r.datasetRevision).toBe(8);
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "archive", revision: 8, reason: "salah input" });
    // soft: the row is still there, listed as archived, and not part of analytics
    const v = await getViewer();
    expect((await listObservations(v, ds.id, { status: "archived" }))!.items.map((o) => o.observationCode)).toEqual(["U-1"]);
    expect((await getAnalytics(v, ds.id))!.result.n).toBe(2);
    await rejectsWith(editObservation(ds.id, obsId, { expectedRevision: 8, notes: "x" }), 409, "OBSERVATION_ARCHIVED");
  });

  it("archiving an excluded row does not change the working set (same revision)", async () => {
    const other = await firstObs(ds.id, "U-0");
    await excludeObservation(ds.id, other, { expectedRevision: 8, reason: "uji" });
    const r = await archiveObservation(ds.id, other, { expectedRevision: 9 });
    expect(r.datasetRevision).toBe(9);
  });

  it("metadata: name edit keeps the revision; unit change is locked once data exists", async () => {
    const m = await updateDatasetMetadata(ds.id, { expectedRevision: 9, name: "Test life (baru)", sourceTitle: "=HYPERLINK(\"http://x\")" });
    expect(m.revision).toBe(9);
    expect(await lastEvent(ds.id)).toMatchObject({ event_type: "metadata_change", revision: 9 });
    await rejectsWith(updateDatasetMetadata(ds.id, { expectedRevision: 9, productionUnit: "nuts/year" }), 409, "DEFINITION_LOCKED");
    await expect(updateDatasetMetadata(ds.id, { expectedRevision: 9, sourceUrl: "javascript:alert(1)" })).rejects.toThrow();
    await rejectsWith(updateDatasetMetadata(ds.id, { expectedRevision: 9 }), 422, "NO_CHANGES");
  });

  it("metadata: unit/period may change on an empty dataset and that moves the revision", async () => {
    const empty = await mkUser("empty");
    const m = await updateDatasetMetadata(empty.id, { expectedRevision: 1, productionUnit: "nuts/year", periodKey: "2023" });
    expect(m).toMatchObject({ productionUnit: "nuts/year", periodKey: "2023", revision: 2 });
  });

  it("archive dataset: kept, flagged, and read-only afterwards", async () => {
    const tmp = await mkUser("arch");
    const a = await archiveDataset(tmp.id, { expectedRevision: 1, reason: "tidak dipakai" });
    expect(a).toMatchObject({ archived: true, revision: 2 });
    expect(await lastEvent(tmp.id)).toMatchObject({ event_type: "archive", revision: 2, reason: "tidak dipakai" });
    await rejectsWith(addObservation(tmp.id, { expectedRevision: 2, observationCode: "A-1", treeAgeYears: "5", areaHa: "1", production: "1" }), 409, "DATASET_ARCHIVED");
    expect((await getDatasetDetail(await getViewer(), tmp.id))!.archived).toBe(true);
  });

  it("every event type from the lifecycle is present in the audit trail", async () => {
    const types = (await owner<{ event_type: string }[]>`select distinct event_type from app.data_events where dataset_id = ${ds.id}::uuid`).map((r) => r.event_type).sort();
    expect(types).toEqual(["archive", "dataset_create", "edit", "exclude", "manual_create", "metadata_change", "restore"]);
  });
});

// ---------------------------------------------------------------------------
describe("optimistic concurrency: a stale expectedRevision is a 409 for every mutation", () => {
  it("each mutation with an old revision -> 409 REVISION_CONFLICT and nothing changes", async () => {
    const ds = await mkUser("stale");
    const a = await addObservation(ds.id, { expectedRevision: 1, observationCode: "S-1", treeAgeYears: "5", areaHa: "0.1", production: "10" }); // -> rev 2
    const before = await snap(ds.id);
    expect(before.rev).toBe(2);
    const id = a.observation.id;
    const calls: Array<() => Promise<unknown>> = [
      () => addObservation(ds.id, { expectedRevision: 1, observationCode: "S-2", treeAgeYears: "5", areaHa: "0.1", production: "10" }),
      () => editObservation(ds.id, id, { expectedRevision: 1, production: "11" }),
      () => excludeObservation(ds.id, id, { expectedRevision: 1, reason: "x" }),
      () => restoreObservation(ds.id, id, { expectedRevision: 1, reason: "x" }),
      () => archiveObservation(ds.id, id, { expectedRevision: 1 }),
      () => updateDatasetMetadata(ds.id, { expectedRevision: 1, name: "x" }),
      () => archiveDataset(ds.id, { expectedRevision: 1, reason: "x" }),
      () => commitImport(ds.id, enc(csv(csvRow("S-3", "5", "0.1", "10"))), { expectedRevision: 1 }),
    ];
    for (const c of calls) {
      const e = await rejectsWith(c(), 409, "REVISION_CONFLICT");
      expect(e.message).toContain("revisi saat ini 2");
    }
    expect(await snap(ds.id)).toEqual(before);
  });

  it("two concurrent commits with the same expectedRevision: exactly one wins, no partial data", async () => {
    const ds = await mkUser("race");
    const f1 = enc(csv(csvRow("R-1", "5", "0.1", "10"), csvRow("R-2", "6", "0.2", "20")));
    const f2 = enc(csv(csvRow("R-3", "7", "0.3", "30"), csvRow("R-4", "8", "0.4", "40")));
    const res = await Promise.allSettled([commitImport(ds.id, f1, { expectedRevision: 1 }), commitImport(ds.id, f2, { expectedRevision: 1 })]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = res.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as HttpError).status).toBe(409);
    const s = await snap(ds.id);
    expect(s).toMatchObject({ rev: 2, obs: 2 });
  });
});

// ---------------------------------------------------------------------------
describe("cross-dataset access by observation id", () => {
  it("an observation of dataset A addressed through dataset B is 404 for edit, exclude, restore and archive", async () => {
    const a = await mkUser("xa");
    const b = await mkUser("xb");
    const oa = await addObservation(a.id, { expectedRevision: 1, observationCode: "X-1", treeAgeYears: "5", areaHa: "0.1", production: "10" });
    await addObservation(b.id, { expectedRevision: 1, observationCode: "X-1", treeAgeYears: "6", areaHa: "0.2", production: "20" });
    const beforeA = await snap(a.id);
    const beforeB = await snap(b.id);
    const id = oa.observation.id;
    await rejectsWith(editObservation(b.id, id, { expectedRevision: 2, production: "999" }), 404);
    await rejectsWith(excludeObservation(b.id, id, { expectedRevision: 2, reason: "x" }), 404);
    await rejectsWith(restoreObservation(b.id, id, { expectedRevision: 2, reason: "x" }), 404);
    await rejectsWith(archiveObservation(b.id, id, { expectedRevision: 2 }), 404);
    await rejectsWith(excludeObservation(b.id, "not-a-uuid", { expectedRevision: 2, reason: "x" }), 404);
    expect(await snap(a.id)).toEqual(beforeA);
    expect(await snap(b.id)).toEqual(beforeB);
    const [row] = await owner`select production::text p, row_status from app.observations where id = ${id}`;
    expect(row).toEqual({ p: "10", row_status: "included" });
  });

  it("demo observation addressed through a user dataset id is 404 as well", async () => {
    const u = await mkUser("xd");
    await rejectsWith(excludeObservation(u.id, await demoObs("ACEH-002"), { expectedRevision: 1, reason: "x" }), 404);
  });
});

// ---------------------------------------------------------------------------
describe("CSV import: preview writes nothing, commit is atomic", () => {
  let ds: DatasetSummary;
  beforeAll(async () => {
    useAdmin();
    ds = await mkUser("imp");
  });
  const tableCounts = async () => {
    const [r] = await owner<{ d: number; o: number; e: number; m: number; p: number }[]>`
      select (select count(*) from app.datasets)::int d, (select count(*) from app.observations)::int o,
             (select count(*) from app.data_events)::int e, (select count(*) from app.model_runs)::int m,
             (select count(*) from app.predictions)::int p`;
    return r!;
  };

  it("preview of a valid file: report only, table counts before = after", async () => {
    const before = await tableCounts();
    const beforeDs = await snap(ds.id);
    const p = await previewImport(ds.id, enc(csv(csvRow("I-1", "10", "0.01", "100"), csvRow("I-2", "11", "0.02", "0"), csvRow("I-3", "12", "0.03", "300"))));
    expect(p.report).toMatchObject({ totalRows: 3, validRows: 3, invalidRows: 0, warningRows: 1, canCommit: true });
    expect(p.datasetRevision).toBe(1);
    expect(await tableCounts()).toEqual(before);
    expect(await snap(ds.id)).toEqual(beforeDs);
    console.log("preview counts before/after:", JSON.stringify(before), JSON.stringify(await tableCounts()));
  });

  it("preview reports the negative cases without writing: unit, period, numeric, duplicate id, identical values", async () => {
    const before = await tableCounts();
    const p = await previewImport(
      ds.id,
      enc(csv(
        csvRow("N-1", "10", "0.01", "100", { pu: "nuts/year" }),
        csvRow("N-2", "10", "0.01", "100", { period: "2020" }),
        csvRow("N-3", "abc", "0.01", "100"),
        csvRow("N-4", "10", "0", "100"),
        csvRow("N-5", "10", "0.01", "100"),
        csvRow("N-5", "11", "0.02", "200"),
        csvRow("N-6", "10", "0.01", "100"),
      )),
    );
    const codes = p.report.rows.map((r) => r.errors.map((e) => e.code));
    expect(codes).toEqual([["UNIT_MISMATCH"], ["PERIOD_MISMATCH"], ["NOT_NUMERIC"], ["NOT_POSITIVE"], [], ["DUPLICATE_ID"], []]);
    expect(p.report.rows[6]!.warnings.map((w) => w.code)).toEqual(["IDENTICAL_VALUES"]);
    expect(p.report.canCommit).toBe(false);
    expect(await tableCounts()).toEqual(before);
  });

  it("commit with one invalid row saves nothing and returns the report", async () => {
    const before = await snap(ds.id);
    const e = await rejectsWith(
      commitImport(ds.id, enc(csv(csvRow("C-1", "10", "0.01", "100"), csvRow("C-2", "10", "0.01", "100", { pu: "nuts/year" }), csvRow("C-3", "12", "0.03", "300"))), { expectedRevision: 1 }),
      422,
      "IMPORT_INVALID",
    );
    expect((e.details as { invalidRows: number }).invalidRows).toBe(1);
    expect(await snap(ds.id)).toEqual(before);
    expect((await owner`select 1 from app.observations where dataset_id = ${ds.id}::uuid`).length).toBe(0);
  });

  it("commit of a valid file: one transaction, revision + 1, one import event, rows exact", async () => {
    const file = csv(csvRow("C-1", "10", "0.0100", "100", { loc: "tabel 1", notes: "ok" }), csvRow("C-2", "11", "0.02", "0"), csvRow("C-3", "12", "0.03", "300"));
    const r = await commitImport(ds.id, enc(file), { expectedRevision: 1 });
    expect(r).toMatchObject({ inserted: 3, datasetRevision: 2, warningRows: 1 });
    const after = await snap(ds.id);
    expect(after).toMatchObject({ rev: 2, obs: 3, ev: 2 });
    const ev = await lastEvent(ds.id);
    expect(ev).toMatchObject({ event_type: "import", revision: 2 });
    expect(ev.change_summary_json).toMatchObject({ rows_imported: 3, file_sha256: r.fileSha256, observation_codes: ["C-1", "C-2", "C-3"] });
    const [o] = await owner`select tree_age_years::text a, area_ha::text b, source_locator, notes, origin from app.observations where dataset_id = ${ds.id}::uuid and observation_code = 'C-1'`;
    expect(o).toEqual({ a: "10", b: "0.0100", source_locator: "tabel 1", notes: "ok", origin: "user_actual" });
  });

  it("importing the same IDs again is rejected as duplicate, and nothing is added", async () => {
    const before = await snap(ds.id);
    await rejectsWith(commitImport(ds.id, enc(csv(csvRow("C-9", "5", "0.5", "5"), csvRow("C-1", "10", "0.01", "100"))), { expectedRevision: 2 }), 422, "IMPORT_INVALID");
    expect(await snap(ds.id)).toEqual(before);
  });

  it("an oversized file is refused on its byte length BEFORE parsing (413, not a CSV error)", async () => {
    const big = new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x41);
    await rejectsWith(previewImport(ds.id, big), 413, "FILE_TOO_LARGE");
    await rejectsWith(commitImport(ds.id, big, { expectedRevision: 2 }), 413, "FILE_TOO_LARGE");
    // a file of exactly the limit passes the size gate and reaches the validator (which then rejects its content)
    const exactly = new Uint8Array(MAX_IMPORT_BYTES).fill(0x41);
    const p = await previewImport(ds.id, exactly);
    expect(p.report.canCommit).toBe(false);
  });

  it("non-UTF-8 bytes are refused", async () => {
    await rejectsWith(previewImport(ds.id, new Uint8Array([0xff, 0xfe, 0xfd])), 422, "BAD_ENCODING");
  });

  it("the 500 active observation cap: 500 rows import, one more is refused (import and manual)", async () => {
    const big = await mkUser("cap");
    const rows = Array.from({ length: 500 }, (_, i) => csvRow(`K-${i + 1}`, String((i % 30) + 1), "0.01", String(i + 1)));
    const r = await commitImport(big.id, enc(csv(...rows)), { expectedRevision: 1 });
    expect(r.inserted).toBe(500);
    await rejectsWith(addObservation(big.id, { expectedRevision: 2, observationCode: "K-501", treeAgeYears: "5", areaHa: "0.1", production: "1" }), 422, "CAP_EXCEEDED");
    const p = await previewImport(big.id, enc(csv(csvRow("K-502", "5", "0.1", "1"))));
    expect(p.report.fileErrors.map((e) => e.code)).toEqual(["CAP_EXCEEDED"]);
    // excluding one frees a slot; restoring it back is then refused if the slot was used
    const k1 = await firstObs(big.id, "K-1");
    await excludeObservation(big.id, k1, { expectedRevision: 2, reason: "uji kapasitas" });
    await addObservation(big.id, { expectedRevision: 3, observationCode: "K-503", treeAgeYears: "5", areaHa: "0.1", production: "1" });
    await rejectsWith(restoreObservation(big.id, k1, { expectedRevision: 4, reason: "uji" }), 422, "CAP_EXCEEDED");
  });
});

// ---------------------------------------------------------------------------
describe("pagination, filters and analytics", () => {
  it("paginates with a stable order and reports the total", async () => {
    const v = await getViewer();
    const p1 = (await listObservations(v, demo.id, { limit: 10, offset: 0 }))!;
    const p2 = (await listObservations(v, demo.id, { limit: 10, offset: 10 }))!;
    const p3 = (await listObservations(v, demo.id, { limit: 10, offset: 20 }))!;
    expect([p1.total, p1.items.length, p2.items.length, p3.items.length]).toEqual([26, 10, 10, 6]);
    expect([...p1.items, ...p2.items, ...p3.items].map((o) => o.observationCode)).toEqual(seedCsv.map((r) => r[0]));
    await expect(listObservations(v, demo.id, { limit: 5000 })).rejects.toThrow();
  });

  it("filters by status, search and sorts by a whitelisted column", async () => {
    const v = await getViewer();
    await excludeObservation(demo.id, await demoObs("ACEH-003"), { expectedRevision: (await snap(demo.id)).rev, reason: "uji filter" });
    expect((await listObservations(v, demo.id, { status: "excluded" }))!.items.map((o) => o.observationCode)).toEqual(["ACEH-003"]);
    expect((await listObservations(v, demo.id, { status: "included" }))!.total).toBe(25);
    expect((await listObservations(v, demo.id, { q: "aceh-02" }))!.total).toBe(7);
    expect((await listObservations(v, demo.id, { q: "%" }))!.total).toBe(0); // wildcards are escaped
    const top = (await listObservations(v, demo.id, { sort: "production", dir: "desc", limit: 1 }))!.items[0]!;
    expect(top.observationCode).toBe("ACEH-024"); // 18000, numeric (not text) ordering
    const low = (await listObservations(v, demo.id, { sort: "production", dir: "asc", limit: 1 }))!.items[0]!;
    expect(low.observationCode).toBe("ACEH-020"); // 120
    await expect(listObservations(v, demo.id, { sort: "created_by; drop table x" as never })).rejects.toThrow();
    await restoreObservation(demo.id, await demoObs("ACEH-003"), { expectedRevision: (await snap(demo.id)).rev, reason: "selesai" });
  });

  it("analytics are computed from the stored rows: n, mean, min, max and implied yield match the CSV", async () => {
    const a = (await getAnalytics(await getViewer(), demo.id))!;
    const prod = seedCsv.map((r) => Number(r[3]));
    const age = seedCsv.map((r) => Number(r[1]));
    expect(a.result.n).toBe(26);
    expect(a.result.variables.production.stats!.mean).toBeCloseTo(prod.reduce((s, v) => s + v, 0) / 26, 9);
    expect(a.result.variables.production.stats).toMatchObject({ min: Math.min(...prod), max: Math.max(...prod) });
    expect(a.result.variables.age.stats).toMatchObject({ min: Math.min(...age), max: Math.max(...age) });
    const yields = seedCsv.map((r) => Number(r[3]) / Number(r[2]) / 1000);
    expect(a.result.impliedYield!.min / 1000).toBeCloseTo(Math.min(...yields), 9);
    expect(a.result.impliedYield!.max / 1000).toBeCloseTo(Math.max(...yields), 9);
    console.log("implied yield t/ha/yr min..max:", Math.min(...yields).toFixed(1), Math.max(...yields).toFixed(1));
  });
});

// ---------------------------------------------------------------------------
describe("export", () => {
  it("active export is re-importable (same columns) and only has included rows", async () => {
    const out = (await exportDataset(await getViewer(), demo.id, "active"))!;
    const parsed = parseCsv(out.csv);
    expect(parsed.ok && parsed.rows[0]!.cells).toEqual([...IMPORT_HEADER]);
    expect(parsed.ok && parsed.rows.length).toBe(27);
  });

  it("formula-like cells are neutralized in both exports, and metadata is included in 'all'", async () => {
    const ds = await mkUser("exp");
    await updateDatasetMetadata(ds.id, { expectedRevision: 1, sourceTitle: "=cmd|' /C calc'!A0", observationLevel: "@SUM(1+1)" });
    // (leading TAB and CR are covered at unit level: the service trims input before it is stored)
    const evil = ["=1+1", "+1+1", "-1+1", "@SUM(A1)"];
    let rev = 1;
    for (const [i, n] of evil.entries()) {
      const r = await addObservation(ds.id, { expectedRevision: rev, observationCode: `F-${i}`, treeAgeYears: "5", areaHa: "0.1", production: "10", notes: n, sourceLocator: n });
      rev = r.datasetRevision;
    }
    const v = await getViewer();
    for (const scope of ["active", "all"] as const) {
      const out = (await exportDataset(v, ds.id, scope))!;
      const parsed = parseCsv(out.csv);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const header = parsed.rows[0]!.cells;
      const notesIdx = header.indexOf("notes");
      for (const row of parsed.rows.slice(1)) {
        for (const cell of row.cells) expect(cell, `cell ${JSON.stringify(cell)} in ${scope}`).not.toMatch(/^[=+\-@\t\r]/);
        expect(row.cells[notesIdx]!.startsWith("'")).toBe(true);
      }
      if (scope === "all") {
        const first = parsed.rows[1]!.cells;
        expect(first[header.indexOf("source_title")]).toBe("'=cmd|' /C calc'!A0");
        expect(first[header.indexOf("observation_level")]).toBe("'@SUM(1+1)");
        expect(first[header.indexOf("dataset_slug")]).toBe(ds.slug);
        expect(first[header.indexOf("row_status")]).toBe("included");
      }
    }
  });

  it("'all' includes excluded and archived rows with their status; 'active' does not", async () => {
    const ds = await mkUser("exp2");
    let r = await addObservation(ds.id, { expectedRevision: 1, observationCode: "E-1", treeAgeYears: "5", areaHa: "0.1", production: "10" });
    r = await addObservation(ds.id, { expectedRevision: r.datasetRevision, observationCode: "E-2", treeAgeYears: "6", areaHa: "0.1", production: "11" });
    const e2 = r.observation.id;
    const ex = await excludeObservation(ds.id, e2, { expectedRevision: r.datasetRevision, reason: "uji" });
    const v = await getViewer();
    const all = parseCsv((await exportDataset(v, ds.id, "all"))!.csv);
    const active = parseCsv((await exportDataset(v, ds.id, "active"))!.csv);
    expect(all.ok && all.rows.length).toBe(3);
    expect(active.ok && active.rows.length).toBe(2);
    expect(ex.datasetRevision).toBe(4);
  });
});
