import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { cookieHeader, signInForCookies, type Jar } from "./helpers/auth";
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
import { activateModel, trainModel } from "@/server/modeling/service";
import { listPredictions, predict, savePredictions } from "@/server/prediction/service";

const origin = process.env.TEST_BASE_URL ?? "http://localhost:3100";
const hasUser = !!(process.env.TEST_USER_EMAIL && process.env.TEST_USER_PASSWORD);
const guest = { kind: "guest" } as const;
let owner: Sql;
let admin: Jar;
let nonAdmin: Jar | undefined;
let demo: DatasetSummary;
let data: DatasetSummary;
let runId: string;
let otherRunId: string;

const scenario = (treeAgeYears: number, areaHa: number) => ({ treeAgeYears, areaHa });
const request = (datasetId: string, scenarios = [scenario(20, 0.03)], confirmExtrapolation = false) =>
  ({ datasetId, scenarios, confirmExtrapolation });
const http = (path: string, body?: unknown, jar?: Jar, headers: Record<string, string> = {}) =>
  fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { origin, "content-type": "application/json", cookie: jar ? cookieHeader(jar) : "", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const observationCount = async () => (await owner`select count(*)::int as n from app.observations`)[0]!.n as number;
const stored = async () => [...await owner`
  select id, model_run_id, tree_age_years::text, area_ha::text, predicted_production::text, warnings_json, scenario_group_id
  from app.predictions where dataset_id = ${data.id} order by created_at`];

beforeAll(async () => {
  owner = await ownerSql();
  await cleanupTestData(owner);
  admin = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  if (hasUser) nonAdmin = await signInForCookies(process.env.TEST_USER_EMAIL!, process.env.TEST_USER_PASSWORD!);
  env.cookies = new Map(admin);
  demo = (await getAccessibleDataset(guest, "aceh-demo"))!;
  const create = async (name: string) => {
    const d = await createPrivateDataset({ slug: testSlug(name), name: "Test " + name, productionUnit: unit });
    await commitImport(d.id, new TextEncoder().encode(modelCsv), { expectedRevision: 1 });
    const run = await trainModel(d.id, { expectedRevision: 2 });
    await activateModel(d.id, run.id, { expectedRevision: 2 });
    return [d, run.id] as const;
  };
  [data, runId] = await create("predict");
  [, otherRunId] = await create("predict-other");
}, 120_000);

afterAll(async () => {
  if (!owner) return;
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

it("guest gets the golden demo estimates from one run, with exact contributions", async () => {
  const response = await http("/api/predict",
    request(demo.id, [scenario(20, 0.03), scenario(18, 0.006), scenario(20, 0.03)]));
  expect(response.status).toBe(200);
  const body = await response.json();
  const [a, b, c] = body.results;
  expect(a.predictedProduction).toBeCloseTo(3291.304, 3);
  expect(b.predictedProduction).toBeCloseTo(-216.401, 3);
  expect(c.predictedProduction).toBe(a.predictedProduction);
  for (const r of body.results) {
    expect(r.contributions.intercept + r.contributions.treeAge + r.contributions.area).toBe(r.predictedProduction);
  }
  expect(a.warnings.map((w: { code: string }) => w.code)).toEqual(["PROVISIONAL_DATA"]);
  expect(b.warnings.map((w: { code: string }) => w.code)).toContain("NEGATIVE_ESTIMATE");
  const [d] = await owner`select active_model_run_id, revision from app.datasets where id = ${demo.id}`;
  // One response, one run: the three scenarios cannot come from different models.
  expect(body).toMatchObject({ modelRunId: d!.active_model_run_id, currentDatasetRevision: d!.revision, stale: false });
  console.log("Golden", a.predictedProduction, b.predictedProduction, body.modelRunId);
});

it("returns no number for extrapolation until it is confirmed", async () => {
  for (const s of [scenario(40, 0.03), scenario(20, 0.5)]) {
    const refused = await http("/api/predict", request(demo.id, [scenario(20, 0.03), s]));
    expect(refused.status).toBe(422);
    const text = await refused.text();
    expect(text).toContain("EXTRAPOLATION_CONFIRMATION_REQUIRED");
    expect(text).not.toContain("predictedProduction");
    expect(text).not.toContain("contributions");
    const accepted = await (await http("/api/predict", request(demo.id, [s], true))).json();
    expect(Number.isFinite(accepted.results[0].predictedProduction)).toBe(true);
    expect(accepted.results[0].warnings).toContainEqual(expect.objectContaining({ code: "OUTSIDE_TRAINING_RANGE" }));
  }
});

it("rejects tampered, malformed and oversized payloads", async () => {
  const valid = request(demo.id);
  const s = valid.scenarios[0]!;
  const bad: unknown[] = [
    { ...valid, coefficients: { intercept: 0, age: 0, area: 0 } },
    { ...valid, predictedProduction: 1 },
    { ...valid, modelRunId: runId },
    { ...valid, scenarios: [{ ...s, predictedProduction: 1 }] },
    { ...valid, scenarios: [s, s, s, s] },
    { ...valid, scenarios: [] },
    { ...valid, scenarios: [scenario(-1, 0.03)] },
    { ...valid, scenarios: [scenario(20, 0)] },
    { ...valid, scenarios: [{ treeAgeYears: "20", areaHa: 0.03 }] },
    { ...valid, scenarios: [{ treeAgeYears: "NaN", areaHa: 0.03 }] },
    `{"datasetId":"${demo.id}","scenarios":[{"treeAgeYears":NaN,"areaHa":0.03}]}`,
    `{"datasetId":"${demo.id}","scenarios":[{"treeAgeYears":1e999,"areaHa":0.03}]}`,
  ];
  for (const body of bad) expect((await http("/api/predict", body)).status, JSON.stringify(body)).toBe(422);
  await expect(predict(guest, { ...valid, scenarios: [scenario(Number.NaN, 0.03)] })).rejects.toThrow();
  const huge = await http("/api/predict", { ...valid, padding: "x".repeat(10_000) });
  expect(huge.status).toBe(413);
  expect((await http("/api/predict", valid, undefined, { origin: "https://example.invalid" })).status).toBe(403);
});

it("hides private datasets from guests exactly like a missing UUID", async () => {
  const hidden = await http("/api/predict", request(data.id));
  const missing = await http("/api/predict", request("00000000-0000-4000-8000-000000000000"));
  expect([hidden.status, missing.status]).toEqual([404, 404]);
  expect(await hidden.text()).toBe(await missing.text());
  await expect(predict(guest, request(data.id))).rejects.toMatchObject({ status: 404 });
  expect((await predict(await getViewer(), request(data.id))).modelRunId).toBe(runId);
});

for (const [role, status] of [["guest", 401], ["user", 403]] as const) {
  it.skipIf(role === "user" && !hasUser)(role + " cannot save or read history (service and HTTP)", async () => {
    const jar = role === "guest" ? undefined : nonAdmin;
    const body = { ...request(data.id), modelRunId: runId, expectedRevision: 2 };
    const before = await stored();
    env.cookies = new Map(jar);
    try {
      await expect(savePredictions(body)).rejects.toMatchObject({ status });
      await expect(listPredictions()).rejects.toMatchObject({ status });
      expect((await http("/api/predictions", body, jar)).status).toBe(status);
      expect((await http("/api/predictions", undefined, jar)).status).toBe(status);
      await expect(predict(await getViewer(), request(data.id))).rejects.toMatchObject({ status: 404 });
      const page = await fetch(origin + "/app/history", { redirect: "manual", headers: { cookie: jar ? cookieHeader(jar) : "" } });
      expect(await page.text()).not.toContain("Test predict");
    } finally {
      env.cookies = new Map(admin);
    }
    expect(await stored()).toEqual(before);
  });
}

it("saves server-computed history that survives retraining, and never adds observations", async () => {
  const viewer = await getViewer();
  const count = await observationCount();
  const scenarios = [scenario(20, 0.03), scenario(18, 0.006), scenario(25, 0.05)];
  const shown = await predict(viewer, request(data.id, scenarios, true));
  const body = { ...request(data.id, scenarios, true), modelRunId: shown.modelRunId, expectedRevision: 2 };

  expect((await http("/api/predictions", { ...body, predictedProduction: 1 }, admin)).status).toBe(422);
  expect((await http("/api/predictions", { ...body, modelRunId: otherRunId }, admin)).status).toBe(404);
  await expect(savePredictions({ ...body, modelRunId: otherRunId })).rejects.toMatchObject({ status: 404 });
  expect((await http("/api/predictions", { ...body, expectedRevision: 1 }, admin)).status).toBe(409);
  expect(await stored()).toHaveLength(0);

  const response = await http("/api/predictions", body, admin);
  expect(response.status).toBe(201);
  const first = await stored();
  expect(first).toHaveLength(3);
  expect(new Set(first.map(r => r.model_run_id))).toEqual(new Set([runId]));
  expect(new Set(first.map(r => r.scenario_group_id)).size).toBe(1);
  expect(first.map(r => Number(r.predicted_production))).toEqual(shown.results.map(r => r.predictedProduction));
  expect(await observationCount()).toBe(count);

  // Excluding a row makes the model stale but leaves its numbers alone.
  const [obs] = await owner`select id from app.observations where dataset_id = ${data.id} order by observation_code limit 1`;
  await excludeObservation(data.id, obs!.id, { expectedRevision: 2, reason: "test-stale" });
  const stale = await predict(viewer, request(data.id, scenarios, true));
  expect(stale).toMatchObject({ stale: true, modelRunId: runId, datasetRevision: 2, currentDatasetRevision: 3 });
  expect(stale.results.map(r => r.predictedProduction)).toEqual(shown.results.map(r => r.predictedProduction));
  expect(stale.results[0]!.warnings).toContainEqual({ code: "STALE_MODEL", modelRevision: 2, datasetRevision: 3 });

  const next = await trainModel(data.id, { expectedRevision: 3 });
  await activateModel(data.id, next.id, { expectedRevision: 3 });
  const fresh = await predict(viewer, request(data.id, scenarios, true));
  expect(fresh.modelRunId).toBe(next.id);
  expect(fresh.results[0]!.predictedProduction).not.toBe(shown.results[0]!.predictedProduction);
  expect(await stored()).toEqual(first);

  // Saving against the old run keeps computing with the old run.
  const old = await savePredictions({ ...request(data.id), modelRunId: runId, expectedRevision: 3 });
  expect(old.modelRunId).toBe(runId);
  expect(old.scenarioGroupId).toBeNull();
  expect(old.results[0]!.predictedProduction).toBe(shown.results[0]!.predictedProduction);
  expect((await stored()).slice(0, 3)).toEqual(first);
  expect(await observationCount()).toBe(count);

  const history = await (await http("/api/predictions", undefined, admin)).json();
  const mine = history.items.find((i: { id: string }) => i.id === old.ids[0]);
  expect(mine).toMatchObject({ modelRunId: runId, runVersion: 1, datasetRevision: 2, predictedProduction: shown.results[0]!.predictedProduction });
  expect((await listPredictions(99_999)).items).toEqual([]);
});

it("explains a dataset without an active model", async () => {
  const empty = await createPrivateDataset({ slug: testSlug("no-model"), name: "Test no model", productionUnit: unit });
  await expect(predict(await getViewer(), request(empty.id))).rejects.toMatchObject({ status: 422, code: "NO_ACTIVE_MODEL" });
});
