import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { cookieHeader, signInForCookies, tamper, type Jar } from "./helpers/auth";
import { IMPORT_HEADER, MAX_IMPORT_BYTES } from "../../src/lib/data/import-validate";

// Direct HTTP against a running production server (`npm run build && npx next start -p 3100`).
const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3100";

let owner: Sql;
let session: Jar;
let demoId: string;
let userId: string;
let userSlug: string;
let otherId: string;
let otherObsId: string;

type Res = { status: number; text: string; json: any; headers: Headers }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; csv?: string | Uint8Array; origin?: string | null; contentType?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? BASE;
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.csv !== undefined) {
    headers["content-type"] = opts.contentType ?? "text/csv";
    body = opts.csv as BodyInit;
  } else if (opts.body !== undefined) {
    headers["content-type"] = opts.contentType ?? "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body, redirect: "manual" });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, text, json, headers: res.headers };
}

const admin = () => cookieHeader(session);
const H = IMPORT_HEADER.join(",");
const row = (code: string, age: string, area: string, prod: string, pu = "kg/year as reported") =>
  [code, "annual-as-reported", age, area, prod, pu, "ha", "", ""].join(",");
const csv = (...rows: string[]) => [H, ...rows].join("\n") + "\n";

async function counts(id: string) {
  const [r] = await owner<{ rev: number; obs: number; ev: number }[]>`
    select (select revision from app.datasets where id = ${id}::uuid) rev,
           (select count(*) from app.observations where dataset_id = ${id}::uuid)::int obs,
           (select count(*) from app.data_events where dataset_id = ${id}::uuid)::int ev`;
  return r!;
}

beforeAll(async () => {
  const probe = await fetch(`${BASE}/`).catch(() => null);
  if (!probe) throw new Error(`No server at ${BASE}. Run \`npm run build\` then \`npx next start -p 3100\` first.`);
  owner = await ownerSql();
  await cleanupTestData(owner);
  session = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));

  const list = await call("GET", "/api/datasets");
  demoId = list.json.datasets.find((d: { slug: string }) => d.slug === "aceh-demo").id;

  userSlug = testSlug("httpdata");
  const c = await call("POST", "/api/datasets", { cookie: admin(), body: { slug: userSlug, name: "Test http data", productionUnit: "kg/year as reported" } });
  expect(c.status).toBe(201);
  userId = c.json.dataset.id;
  const o = await call("POST", "/api/datasets", { cookie: admin(), body: { slug: testSlug("httpother"), name: "Test other", productionUnit: "kg/year as reported" } });
  otherId = o.json.dataset.id;
  const a = await call("POST", `/api/datasets/${otherId}/observations`, {
    cookie: admin(),
    body: { expectedRevision: 1, observationCode: "O-1", treeAgeYears: "5", areaHa: "0.1", production: "10" },
  });
  expect(a.status).toBe(201);
  otherObsId = a.json.observation.id;
});

afterAll(async () => {
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

describe("every new mutation endpoint rejects guests and forged sessions (401), writing nothing", () => {
  const someObs = () => randomUUID();
  const endpoints = (ds: string): Array<[string, string, string, { body?: unknown; csv?: string }]> => [
    ["POST add observation", "POST", `/api/datasets/${ds}/observations`, { body: { expectedRevision: 1, observationCode: "G-1", treeAgeYears: "5", areaHa: "0.1", production: "1" } }],
    ["PATCH exclude", "PATCH", `/api/datasets/${ds}/observations/${someObs()}`, { body: { action: "exclude", expectedRevision: 1, reason: "x" } }],
    ["PATCH restore", "PATCH", `/api/datasets/${ds}/observations/${someObs()}`, { body: { action: "restore", expectedRevision: 1, reason: "x" } }],
    ["PATCH edit", "PATCH", `/api/datasets/${ds}/observations/${someObs()}`, { body: { action: "edit", expectedRevision: 1, notes: "x" } }],
    ["DELETE archive observation", "DELETE", `/api/datasets/${ds}/observations/${someObs()}?expectedRevision=1`, {}],
    ["PATCH metadata", "PATCH", `/api/datasets/${ds}`, { body: { expectedRevision: 1, name: "hacked" } }],
    ["POST archive dataset", "POST", `/api/datasets/${ds}/archive`, { body: { expectedRevision: 1, reason: "x" } }],
    ["POST import preview", "POST", `/api/datasets/${ds}/import/preview`, { csv: csv(row("G-1", "5", "0.1", "1")) }],
    ["POST import commit", "POST", `/api/datasets/${ds}/import/commit?expectedRevision=1`, { csv: csv(row("G-1", "5", "0.1", "1")) }],
  ];

  it("guest and forged cookie, on the demo dataset and on a private dataset", async () => {
    const beforeDemo = await counts(demoId);
    const beforeUser = await counts(userId);
    let n = 0;
    for (const target of [demoId, userId]) {
      for (const [name, method, path, o] of endpoints(target)) {
        for (const cookie of [undefined, cookieHeader(tamper(session))]) {
          const r = await call(method, path, { ...o, cookie });
          expect(r.status, `${name} (${cookie ? "forged" : "guest"}) -> ${r.text.slice(0, 120)}`).toBe(401);
          expect(r.json?.error?.code).toBe("UNAUTHENTICATED");
          n++;
        }
      }
    }
    expect(n).toBe(36);
    expect(await counts(demoId)).toEqual(beforeDemo);
    expect(await counts(userId)).toEqual(beforeUser);
  });

  it("missing or cross-site Origin is 403 even with a valid admin session", async () => {
    for (const origin of [null, "https://evil.example"] as const) {
      const r = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), origin, body: { expectedRevision: 1, observationCode: "E-1", treeAgeYears: "5", areaHa: "1", production: "1" } });
      expect(r.status).toBe(403);
      expect(r.json.error.code).toBe("BAD_ORIGIN");
      const p = await call("POST", `/api/datasets/${userId}/import/preview`, { cookie: admin(), origin, csv: csv(row("E-1", "5", "1", "1")) });
      expect(p.status).toBe(403);
      const d = await call("DELETE", `/api/datasets/${userId}/observations/${randomUUID()}?expectedRevision=1`, { cookie: admin(), origin });
      expect(d.status).toBe(403);
    }
    expect((await counts(userId)).obs).toBe(0);
  });

  it("wrong content types: JSON endpoint 415, CSV endpoint 415", async () => {
    const a = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), csv: "a=b", contentType: "application/x-www-form-urlencoded" });
    expect(a.status).toBe(415);
    const b = await call("POST", `/api/datasets/${userId}/import/preview`, { cookie: admin(), body: { csv: "x" } });
    expect(b.status).toBe(415);
  });
});

describe("private dataset is a 404 for guests on every read path (same body as a missing dataset)", () => {
  it("detail, observations, analytics, export (both scopes), events and template", async () => {
    const paths = ["", "/observations", "/analytics", "/export?scope=active", "/export?scope=all", "/events", "/import/template"];
    for (const p of paths) {
      const priv = await call("GET", `/api/datasets/${userId}${p}`, { origin: null });
      const forged = await call("GET", `/api/datasets/${userId}${p}`, { origin: null, cookie: cookieHeader(tamper(session)) });
      const missing = await call("GET", `/api/datasets/${randomUUID()}${p}`, { origin: null });
      expect(priv.status, p).toBe(404);
      expect(forged.status, p).toBe(404);
      expect(priv.text).toBe(missing.text);
      expect(priv.text).not.toContain(userSlug);
    }
  });

  it("the admin can read the same paths", async () => {
    for (const p of ["", "/observations", "/analytics", "/export?scope=all", "/events", "/import/template"]) {
      const r = await call("GET", `/api/datasets/${userId}${p}`, { origin: null, cookie: admin() });
      expect(r.status, p).toBe(200);
    }
  });

  it("the public demo is readable by a guest: observations (paginated), analytics, export, events", async () => {
    const obs = await call("GET", `/api/datasets/${demoId}/observations?limit=10&offset=20`, { origin: null });
    expect(obs.status).toBe(200);
    expect(obs.json).toMatchObject({ total: 26, limit: 10, offset: 20 });
    expect(obs.json.items).toHaveLength(6);
    const an = await call("GET", `/api/datasets/${demoId}/analytics`, { origin: null });
    expect(an.json.result.n).toBe(26);
    const ex = await call("GET", `/api/datasets/${demoId}/export?scope=all`, { origin: null });
    expect(ex.status).toBe(200);
    expect(ex.headers.get("content-type")).toContain("text/csv");
    expect(ex.headers.get("content-disposition")).toContain("attachment");
    expect(ex.text.split("\n")[0]).toContain("observation_code,period_key");
    const ev = await call("GET", `/api/datasets/${demoId}/events`, { origin: null });
    expect(ev.status).toBe(200);
    expect(ev.text).not.toMatch(/actor/i);
    expect((await call("GET", `/api/datasets/${demoId}/observations?limit=5000`, { origin: null })).status).toBe(422);
  });
});

describe("admin over HTTP: add, stale revision, preview, commit, export, cross-dataset", () => {
  it("adds an observation (201), a stale revision is 409, and a duplicate id is 409", async () => {
    const ok = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), body: { expectedRevision: 1, observationCode: "H-1", treeAgeYears: "10", areaHa: "0.02", production: "100", notes: "=1+1" } });
    expect(ok.status).toBe(201);
    expect(ok.json.datasetRevision).toBe(2);
    const stale = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), body: { expectedRevision: 1, observationCode: "H-2", treeAgeYears: "10", areaHa: "0.02", production: "100" } });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("REVISION_CONFLICT");
    const dup = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), body: { expectedRevision: 2, observationCode: "H-1", treeAgeYears: "11", areaHa: "0.03", production: "110" } });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("DUPLICATE_ID");
    const bad = await call("POST", `/api/datasets/${userId}/observations`, { cookie: admin(), body: { expectedRevision: 2, observationCode: "H-3", treeAgeYears: "-1", areaHa: "0.03", production: "110" } });
    expect(bad.status).toBe(422);
    expect(bad.json.error.code).toBe("VALIDATION_FAILED");
  });

  it("preview writes nothing; a file with an invalid row cannot be committed; a valid file can", async () => {
    const before = await counts(userId);
    const good = csv(row("H-10", "10", "0.02", "100"), row("H-11", "11", "0.03", "0"));
    const p = await call("POST", `/api/datasets/${userId}/import/preview`, { cookie: admin(), csv: good });
    expect(p.status).toBe(200);
    // H-11 has production 0 (warning); H-10 repeats the numbers of H-1 under a different id (flagged, not rejected)
    expect(p.json.report).toMatchObject({ validRows: 2, invalidRows: 0, warningRows: 2, canCommit: true });
    expect(p.json.report.rows[0].warnings[0].code).toBe("IDENTICAL_VALUES");
    expect(p.json.report.rows[1].warnings[0].code).toBe("ZERO_PRODUCTION");
    expect(p.json.datasetRevision).toBe(before.rev);
    expect(await counts(userId)).toEqual(before);

    const badFile = csv(row("H-12", "10", "0.02", "100"), row("H-13", "11", "0.03", "5", "nuts/year"));
    const rejected = await call("POST", `/api/datasets/${userId}/import/commit?expectedRevision=${before.rev}`, { cookie: admin(), csv: badFile });
    expect(rejected.status).toBe(422);
    expect(rejected.json.error.code).toBe("IMPORT_INVALID");
    expect(rejected.json.error.details.rows[1].errors[0].code).toBe("UNIT_MISMATCH");
    expect(await counts(userId)).toEqual(before);

    const staleCommit = await call("POST", `/api/datasets/${userId}/import/commit?expectedRevision=${before.rev - 1}`, { cookie: admin(), csv: good });
    expect(staleCommit.status).toBe(409);
    expect(await counts(userId)).toEqual(before);

    const noRev = await call("POST", `/api/datasets/${userId}/import/commit`, { cookie: admin(), csv: good });
    expect(noRev.status).toBe(422);

    const committed = await call("POST", `/api/datasets/${userId}/import/commit?expectedRevision=${before.rev}`, { cookie: admin(), csv: good });
    expect(committed.status).toBe(201);
    expect(committed.json).toMatchObject({ inserted: 2, datasetRevision: before.rev + 1 });
    expect(await counts(userId)).toEqual({ rev: before.rev + 1, obs: before.obs + 2, ev: before.ev + 1 });
  });

  it("an upload over 2 MB is 413 (Content-Length checked before reading), with no write", async () => {
    const before = await counts(userId);
    const big = new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x41);
    for (const path of ["import/preview", `import/commit?expectedRevision=${before.rev}`]) {
      const r = await call("POST", `/api/datasets/${userId}/${path}`, { cookie: admin(), csv: big });
      expect(r.status, path).toBe(413);
      expect(r.json.error.code).toBe("FILE_TOO_LARGE");
    }
    expect(await counts(userId)).toEqual(before);
  });

  it("export neutralizes formula cells", async () => {
    const r = await call("GET", `/api/datasets/${userId}/export?scope=all`, { origin: null, cookie: admin() });
    expect(r.status).toBe(200);
    expect(r.text).toContain("'=1+1");
    for (const line of r.text.split("\n").slice(1)) {
      for (const cell of line.split(",")) expect(cell).not.toMatch(/^[=+\-@]/);
    }
  });

  it("an observation of another dataset addressed through this dataset is 404 (PATCH and DELETE)", async () => {
    const rev = (await counts(userId)).rev;
    const patch = await call("PATCH", `/api/datasets/${userId}/observations/${otherObsId}`, { cookie: admin(), body: { action: "exclude", expectedRevision: rev, reason: "x" } });
    expect(patch.status).toBe(404);
    const del = await call("DELETE", `/api/datasets/${userId}/observations/${otherObsId}?expectedRevision=${rev}`, { cookie: admin() });
    expect(del.status).toBe(404);
    const [o] = await owner`select row_status from app.observations where id = ${otherObsId}::uuid`;
    expect(o!.row_status).toBe("included");
  });

  it("exclude/restore/archive over HTTP: reason is required, revision moves", async () => {
    const list = await call("GET", `/api/datasets/${userId}/observations?q=H-1&limit=1`, { origin: null, cookie: admin() });
    const id = list.json.items[0].id as string;
    const rev = (await counts(userId)).rev;
    const noReason = await call("PATCH", `/api/datasets/${userId}/observations/${id}`, { cookie: admin(), body: { action: "exclude", expectedRevision: rev } });
    expect(noReason.status).toBe(422);
    const ex = await call("PATCH", `/api/datasets/${userId}/observations/${id}`, { cookie: admin(), body: { action: "exclude", expectedRevision: rev, reason: "uji http" } });
    expect(ex.status).toBe(200);
    expect(ex.json.datasetRevision).toBe(rev + 1);
    const re = await call("PATCH", `/api/datasets/${userId}/observations/${id}`, { cookie: admin(), body: { action: "restore", expectedRevision: rev + 1, reason: "uji http" } });
    expect(re.status).toBe(200);
    const ar = await call("DELETE", `/api/datasets/${userId}/observations/${id}?expectedRevision=${rev + 2}&reason=uji`, { cookie: admin() });
    expect(ar.status).toBe(200);
    expect(ar.json.observation.rowStatus).toBe("archived");
    expect(ar.json.datasetRevision).toBe(rev + 3);
  });
});
