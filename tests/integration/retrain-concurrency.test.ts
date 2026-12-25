import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

import { createPrivateDataset } from "@/server/datasets/service";
import { commitImport } from "@/server/datasets/import";
import { requestTraining } from "@/server/modeling/service";

// Two server processes (TEST_BASE_URL_B) stand in for two serverless instances.
const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3100";
const BASE_B = process.env.TEST_BASE_URL_B ?? BASE;

let owner: Sql;
let admin: Jar;

/** A disposable dataset at revision 2. With `constantArea` the fit fails (CONSTANT_FEATURE). */
async function dataset(label: string, constantArea = false): Promise<string> {
  const d = await createPrivateDataset({ slug: testSlug(label), name: "Test " + label, productionUnit: unit });
  const csv = constantArea
    ? modelCsv.split("\n").map((line, i) => (i === 0 ? line : line.split(",").map((c, j) => (j === 3 ? "0.01" : c)).join(","))).join("\n")
    : modelCsv;
  await commitImport(d.id, new TextEncoder().encode(csv), { expectedRevision: 1 });
  return d.id;
}

const runCount = async (id: string) =>
  (await owner<{ n: number }[]>`select count(*)::int as n from app.model_runs where dataset_id = ${id}`)[0]!.n;

const train = (id: string, confirmRetrain = false) => requestTraining(id, { expectedRevision: 2, confirmRetrain });

function split(results: PromiseSettledResult<Awaited<ReturnType<typeof train>>>[]) {
  return {
    ok: results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
    errors: results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code] : [])),
  };
}

beforeAll(async () => {
  owner = await ownerSql();
  await cleanupTestData(owner);
  admin = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  env.cookies = new Map(admin);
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

describe("concurrent training requests for the same revision and snapshot", () => {
  it("first training: three parallel requests create one run", async () => {
    const id = await dataset("race-first");
    const { ok, errors } = split(await Promise.allSettled([train(id), train(id), train(id)]));
    expect(await runCount(id)).toBe(1);
    expect(ok).toHaveLength(1);
    expect(errors).toEqual(["MODEL_EXISTS", "MODEL_EXISTS"]);
  });

  it("confirmed retrain: two parallel requests add one run, not two", async () => {
    const id = await dataset("race-confirmed");
    await train(id);
    const { ok, errors } = split(await Promise.allSettled([train(id, true), train(id, true)]));
    expect(await runCount(id)).toBe(2);
    expect(ok).toHaveLength(1);
    expect(errors).toEqual(["MODEL_EXISTS"]);
    // A later, deliberate retrain is still allowed.
    await train(id, true);
    expect(await runCount(id)).toBe(3);
  });

  it("failing fit: two parallel requests record one failed run", async () => {
    const id = await dataset("race-failed", true);
    const { ok, errors } = split(await Promise.allSettled([train(id), train(id)]));
    expect(await runCount(id)).toBe(1);
    expect(ok[0]?.status).toBe("failed");
    expect(errors).toEqual(["TRAINING_DUPLICATE"]);
    // A failed run does not block a later attempt.
    await train(id);
    expect(await runCount(id)).toBe(2);
  });

  it("direct HTTP: parallel POSTs give one 201 and one 409", async () => {
    const id = await dataset("race-http");
    const post = (base: string) =>
      fetch(`${base}/api/datasets/${id}/model-runs`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base, cookie: cookieHeader(admin) },
        body: JSON.stringify({ expectedRevision: 2 }),
      });
    const responses = await Promise.all([post(BASE), post(BASE_B)]);
    const statuses = responses.map((r) => r.status).sort();
    console.log(`parallel training over HTTP (${BASE}, ${BASE_B}): ${statuses.join(", ")}; runs stored: ${await runCount(id)}`);
    expect(statuses).toEqual([201, 409]);
    expect(await runCount(id)).toBe(1);
  });
});
