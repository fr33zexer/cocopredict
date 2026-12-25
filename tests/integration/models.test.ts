import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { signInForCookies, cookieHeader, type Jar } from "./helpers/auth";
import { modelCsv, unit } from "./helpers/model-data";

const env = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...env.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => env.cookies.set(name, value),
  }),
}));

import { getViewer } from "@/server/auth/viewer";
import { createPrivateDataset, getAccessibleDataset, type DatasetSummary } from "@/server/datasets/service";
import { commitImport } from "@/server/datasets/import";
import { excludeObservation } from "@/server/datasets/observations";
import { trainModel, activateModel, studio } from "@/server/modeling/service";
import { snapshotHash, type Snapshot } from "@/server/modeling/snapshot";

const origin = process.env.TEST_BASE_URL ?? "http://localhost:3100";
const asRevision = (expectedRevision: number) => ({ expectedRevision });
let owner: Sql;
let admin: Jar;
let nonAdmin: Jar | undefined;
let data: DatasetSummary;
let other: DatasetSummary;
let firstId: string;
const api = (id: string) => "/api/datasets/" + id + "/model-runs";
const activation = () => api(data.id) + "/" + firstId + "/activate";
const post = (path: string, jar?: Jar, revision = 2) => fetch(origin + path, {
  method: "POST", headers: { origin, "content-type": "application/json", cookie: jar ? cookieHeader(jar) : "" },
  body: JSON.stringify(asRevision(revision)),
});
async function active() {
  const [d] = await owner`select active_model_run_id from app.datasets where id = ${data.id}`;
  return d!.active_model_run_id;
}

beforeAll(async () => {
  owner = await ownerSql();
  await cleanupTestData(owner);
  admin = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  if (process.env.TEST_USER_EMAIL && process.env.TEST_USER_PASSWORD) {
    nonAdmin = await signInForCookies(process.env.TEST_USER_EMAIL, process.env.TEST_USER_PASSWORD);
  }
  env.cookies = new Map(admin);
  const create = (name: string) => createPrivateDataset({ slug: testSlug(name), name: "Test " + name, productionUnit: unit });
  data = await create("models");
  other = await create("other");
  await commitImport(data.id, new TextEncoder().encode(modelCsv), asRevision(1));
  const run = await trainModel(data.id, asRevision(2));
  expect(run.status).toBe("succeeded");
  firstId = run.id;
  await activateModel(data.id, firstId, asRevision(2));
});

afterAll(async () => {
  if (!owner) return;
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

for (const [role, status] of [["guest", 401], ["user", 403]] as const) {
  it.skipIf(role === "user" && !(process.env.TEST_USER_EMAIL && process.env.TEST_USER_PASSWORD))(
    role + " cannot mutate via services or direct HTTP and cannot read private runs", async () => {
      const jar = role === "guest" ? undefined : nonAdmin;
      env.cookies = new Map(jar);
      try {
        const viewer = await getViewer();
        await expect(trainModel(data.id, asRevision(2))).rejects.toMatchObject({ status });
        await expect(activateModel(data.id, firstId, asRevision(2))).rejects.toMatchObject({ status });
        await expect(studio(viewer, data.id, firstId)).rejects.toMatchObject({ status: 404 });
        for (const path of [api(data.id), activation()]) expect((await post(path, jar)).status).toBe(status);
        const read = await fetch(origin + api(data.id) + "?run=" + firstId, { headers: { cookie: jar ? cookieHeader(jar) : "" } });
        expect(read.status).toBe(404);
        expect(await read.text()).not.toContain(firstId);
        expect((await fetch(origin + api("aceh-demo"))).status).toBe(200);
        expect(await active()).toBe(firstId);
      } finally {
        env.cookies = new Map(admin);
      }
    });
}

it("rejects cross-dataset activation, bad revisions and failed runs", async () => {
  await expect(activateModel(other.id, firstId, asRevision(1))).rejects.toMatchObject({ status: 404 });
  expect((await post(api(other.id) + "/" + firstId + "/activate", admin, 1)).status).toBe(404);
  await expect(trainModel(data.id, asRevision(1))).rejects.toMatchObject({ status: 409 });
  const failed = await trainModel(other.id, asRevision(1));
  expect(failed).toMatchObject({ failure: "INSUFFICIENT_DATA", status: "failed" });
  await expect(activateModel(other.id, failed.id, asRevision(1))).rejects.toMatchObject({ status: 422 });
  expect(await active()).toBe(firstId);
});

it("serializes simultaneous training and activation, preserving the canonical snapshot and immutable results", async () => {
  const runs = await Promise.all([trainModel(data.id, asRevision(2)), trainModel(data.id, asRevision(2))]);
  const [a, b] = runs;
  expect(runs.map(r => r.version).sort()).toEqual([2, 3]);
  const before = await studio(await getViewer(), data.id);
  expect(before.runs).toHaveLength(3);
  expect(new Set(before.runs.map(r => r.hash)).size).toBe(1);
  expect(before.result).toEqual((await studio(await getViewer(), data.id, a.id)).result);
  const [stored] = await owner<{ snapshot: Snapshot; hash: string }[]>`
    select snapshot_json as snapshot, snapshot_sha256 as hash from app.model_runs where id = ${firstId}`;
  expect(snapshotHash(stored!.snapshot)).toBe(stored!.hash);
  expect(snapshotHash({ ...stored!.snapshot, rows: stored!.snapshot.rows.toReversed() })).toBe(stored!.hash);
  await Promise.all([activateModel(data.id, a.id, asRevision(2)), activateModel(data.id, b.id, asRevision(2))]);
  expect([a.id, b.id]).toContain(await active());
  expect((await studio(await getViewer(), data.id)).runs.filter(r => r.active)).toHaveLength(1);
});

it("exclusion marks stale, old activation conflicts, retraining clears stale only after activation", async () => {
  const viewer = await getViewer();
  const old = await studio(viewer, data.id);
  const [obs] = await owner`select id from app.observations where dataset_id = ${data.id} order by observation_code limit 1`;
  await excludeObservation(data.id, obs!.id, { ...asRevision(2), reason: "test-revision" });
  expect((await getAccessibleDataset(viewer, data.id))!.stale).toBe(true);
  expect((await post(activation(), admin, 2)).status).toBe(409);
  expect((await post(activation(), admin, 3)).status).toBe(409);
  await expect(activateModel(data.id, firstId, asRevision(3))).rejects.toMatchObject({ status: 409 });
  const next = await trainModel(data.id, asRevision(3));
  expect(next.hash).not.toBe(old.selected!.hash);
  expect((await studio(viewer, data.id)).selected).toMatchObject({ active: true, stale: true });
  await activateModel(data.id, next.id, asRevision(3));
  const updated = await studio(viewer, data.id, old.selected!.id);
  expect(updated.dataset.stale).toBe(false);
  expect(updated.runs.find(r => r.active)).toMatchObject({ id: next.id, stale: false, count: 25 });
  expect(updated.selected).toMatchObject({ hash: old.selected!.hash, stale: true, count: 26 });
  expect(updated.result).toEqual(old.result);
  console.log("Hashes before/after/retrained", old.selected!.hash, updated.selected!.hash, next.hash);
});

it("a persisted failed run cannot displace the previous pointer", async () => {
  const ten = modelCsv.split("\n").slice(0, 11).join("\n");
  await commitImport(other.id, new TextEncoder().encode(ten), asRevision(1));
  const good = await trainModel(other.id, asRevision(2));
  await activateModel(other.id, good.id, asRevision(2));
  const [obs] = await owner`select id from app.observations where dataset_id = ${other.id} limit 1`;
  await excludeObservation(other.id, obs!.id, { ...asRevision(2), reason: "test-minimum" });
  const failed = await trainModel(other.id, asRevision(3));
  expect(failed.status).toBe("failed");
  expect(failed.failure).toBe("INSUFFICIENT_DATA");
  const stored = await studio(await getViewer(), other.id, failed.id);
  expect(stored.selected).toMatchObject({ status: "failed", failure: failed.failure, count: 9 });
  expect(stored.runs.find(r => r.active)?.id).toBe(good.id);
  expect(stored.dataset.stale).toBe(true);
});

it("asks for confirmation before training data that already has a model", async () => {
  const fresh = await createPrivateDataset({ slug: testSlug("guard"), name: "Test guard", productionUnit: unit });
  await commitImport(fresh.id, new TextEncoder().encode(modelCsv), asRevision(1));
  const train = (body: object) => fetch(origin + api(fresh.id), {
    method: "POST", headers: { origin, "content-type": "application/json", cookie: cookieHeader(admin) },
    body: JSON.stringify(body),
  });
  const count = async () => (await studio(await getViewer(), fresh.id)).runs.length;

  const first = await train(asRevision(2));
  expect(first.status).toBe(201);
  const { run } = await first.json();

  const again = await train(asRevision(2));
  expect(again.status).toBe(409);
  expect((await again.json()).error).toMatchObject({
    code: "MODEL_EXISTS", message: "Model untuk data ini sudah ada (v1).", details: { runId: run.id, version: 1 },
  });
  expect(await count()).toBe(1);

  expect((await train({ ...asRevision(2), confirmRetrain: true })).status).toBe(201);
  expect(await count()).toBe(2);

  // A new revision is new data, so no confirmation is needed. A stale revision is still refused.
  const [obs] = await owner`select id from app.observations where dataset_id = ${fresh.id} limit 1`;
  await excludeObservation(fresh.id, obs!.id, { ...asRevision(2), reason: "test-guard" });
  expect((await train(asRevision(2))).status).toBe(409);
  expect(await count()).toBe(2);
  expect((await train(asRevision(3))).status).toBe(201);
});
