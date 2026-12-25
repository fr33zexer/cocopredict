import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseCsv } from "../../src/lib/data/csv";
import { IMPORT_HEADER, MAX_FILE_ROWS, MAX_IMPORT_BYTES } from "../../src/lib/data/import-validate";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { cookieHeader, signInForCookies, tamper, type Jar } from "./helpers/auth";
import { modelCsv, unit } from "./helpers/model-data";

// Security audit over real HTTP against a running production server, DEV database, test- data only.
const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3100";
const ROLES = ["guest", "forged", "user", "admin"] as const;
type Role = (typeof ROLES)[number];

let owner: Sql;
const jars: Partial<Record<Role, Jar>> = {};
const target = { id: "", slug: "", obs: "", run: "", demo: "", demoObs: "", demoRun: "" };
const table: Array<{ route: string; role: Role; expected: string; actual: string }> = [];

type Call = {
  method?: string;
  path: string;
  role?: Role;
  body?: unknown;
  csv?: string;
  headers?: Record<string, string>;
  origin?: string | null;
};

async function send({ method = "GET", path: url, role = "guest", body, csv, headers = {}, origin = BASE }: Call) {
  const jar = jars[role];
  const res = await fetch(BASE + url, {
    method,
    redirect: "manual",
    headers: {
      ...(origin === null ? {} : { origin }),
      ...(jar ? { cookie: cookieHeader(jar) } : {}),
      ...(csv !== undefined ? { "content-type": "text/csv" } : body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: csv ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let code: string | undefined;
  let json: unknown = null;
  try {
    json = JSON.parse(text);
    code = (json as { error?: { code?: string } } | null)?.error?.code;
  } catch {
    // CSV or HTML
  }
  return { status: res.status, text, code, json, headers: res.headers };
}

const revision = async (id: string) =>
  (await owner<{ revision: number }[]>`select revision from app.datasets where id = ${id}`)[0]!.revision;

/** Text that only exists in the private dataset. */
const leaks = (text: string) => [target.id, target.slug, "Test audit privat"].some((s) => text.includes(s));

beforeAll(async () => {
  const probe = await fetch(`${BASE}/`).catch(() => null);
  if (!probe) throw new Error(`No server at ${BASE}. Run \`npm run build\` then \`npx next start -p 3100\` first.`);
  owner = await ownerSql();
  await cleanupTestData(owner);
  jars.admin = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  jars.forged = tamper(jars.admin);
  jars.user = await signInForCookies(requireEnv("TEST_USER_EMAIL"), requireEnv("TEST_USER_PASSWORD"));

  target.slug = testSlug("audit");
  const created = await send({ method: "POST", path: "/api/datasets", role: "admin", body: { slug: target.slug, name: "Test audit privat", productionUnit: unit } });
  expect(created.status).toBe(201);
  target.id = (created.json as { dataset: { id: string } }).dataset.id;
  const api = `/api/datasets/${target.id}`;
  expect((await send({ method: "POST", path: `${api}/import/commit?expectedRevision=1`, role: "admin", csv: modelCsv })).status).toBe(201);
  const trained = await send({ method: "POST", path: `${api}/model-runs`, role: "admin", body: { expectedRevision: 2 } });
  target.run = (trained.json as { run: { id: string } }).run.id;
  expect((await send({ method: "POST", path: `${api}/model-runs/${target.run}/activate`, role: "admin", body: { expectedRevision: 2 } })).status).toBe(200);
  target.obs = (await owner<{ id: string }[]>`select id from app.observations where dataset_id = ${target.id} order by observation_code limit 1`)[0]!.id;
  const [demo] = await owner<{ id: string; run: string }[]>`select id, active_model_run_id as run from app.datasets where slug = 'aceh-demo'`;
  target.demo = demo!.id;
  target.demoRun = demo!.run;
  target.demoObs = (await owner<{ id: string }[]>`select id from app.observations where dataset_id = ${target.demo} order by observation_code limit 1`)[0]!.id;
});

afterAll(async () => {
  if (!owner) return;
  try {
    if (table.length) {
      const routes = [...new Set(table.map((r) => r.route))];
      const cell = (route: string, role: Role) => {
        const r = table.find((x) => x.route === route && x.role === role);
        return r ? (r.expected === r.actual ? r.actual : `**${r.actual}** (harapan ${r.expected})`) : "-";
      };
      const out = path.resolve("_ai/reports");
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, "audit_akses.md"), [
        "# Audit akses (HTTP nyata, DB dev, dataset test-)",
        "",
        `${table.length} pemeriksaan, ${table.filter((r) => r.expected !== r.actual).length} tidak sesuai harapan. Sel berisi hasil aktual; bila berbeda, harapan ditulis di sebelahnya.`,
        "`forged` = cookie admin yang tanda tangannya diubah. `user` = akun Supabase sah yang bukan admin.",
        "",
        "| Route | guest | forged | user | admin |",
        "|---|---|---|---|---|",
        ...routes.map((route) => `| ${route} | ${ROLES.map((role) => cell(route, role)).join(" | ")} |`),
        "",
      ].join("\n"), "utf8");
    }
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

type Probe = () => Call | Promise<Call>;
const newObservation = async (): Promise<unknown> => ({
  expectedRevision: await revision(target.id), observationCode: "audit-manual", treeAgeYears: "12", areaHa: "0.02", production: "150",
});
const importRow = [IMPORT_HEADER.join(","), `audit-import,annual-as-reported,13,0.03,200,${unit},ha,,`].join("\n") + "\n";
let manualId = "";

/** Every mutating route, in an order the admin can execute one after another. */
const mutations: Array<[route: string, adminStatus: number, probe: Probe]> = [
  ["POST /api/datasets", 201, () => ({ method: "POST", path: "/api/datasets", body: { slug: testSlug("audit-new"), name: "Test audit baru", productionUnit: unit } })],
  ["PATCH /api/datasets/{id}", 200, async () => ({ method: "PATCH", path: `/api/datasets/${target.id}`, body: { expectedRevision: await revision(target.id), description: "audit" } })],
  ["POST .../observations", 201, async () => ({ method: "POST", path: `/api/datasets/${target.id}/observations`, body: await newObservation() })],
  ["PATCH .../observations/{obs} edit", 200, async () => ({ method: "PATCH", path: `/api/datasets/${target.id}/observations/${manualId || target.obs}`, body: { action: "edit", expectedRevision: await revision(target.id), notes: "audit" } })],
  ["PATCH .../observations/{obs} exclude", 200, async () => ({ method: "PATCH", path: `/api/datasets/${target.id}/observations/${manualId || target.obs}`, body: { action: "exclude", expectedRevision: await revision(target.id), reason: "audit" } })],
  ["PATCH .../observations/{obs} restore", 200, async () => ({ method: "PATCH", path: `/api/datasets/${target.id}/observations/${manualId || target.obs}`, body: { action: "restore", expectedRevision: await revision(target.id), reason: "audit" } })],
  ["DELETE .../observations/{obs}", 200, async () => ({ method: "DELETE", path: `/api/datasets/${target.id}/observations/${manualId || target.obs}?expectedRevision=${await revision(target.id)}&reason=audit` })],
  ["POST .../import/preview", 200, () => ({ method: "POST", path: `/api/datasets/${target.id}/import/preview`, csv: importRow })],
  ["POST .../import/commit", 201, async () => ({ method: "POST", path: `/api/datasets/${target.id}/import/commit?expectedRevision=${await revision(target.id)}`, csv: importRow })],
  ["POST .../model-runs", 201, async () => ({ method: "POST", path: `/api/datasets/${target.id}/model-runs`, body: { expectedRevision: await revision(target.id) } })],
  ["POST .../model-runs/{run}/activate", 200, async () => {
    const [latest] = await owner<{ id: string; revision: number }[]>`select id, dataset_revision as revision from app.model_runs where dataset_id = ${target.id} order by run_version desc limit 1`;
    return { method: "POST", path: `/api/datasets/${target.id}/model-runs/${latest!.id}/activate`, body: { expectedRevision: await revision(target.id) } };
  }],
  ["POST /api/predictions", 201, async () => ({ method: "POST", path: "/api/predictions", body: { datasetId: target.id, modelRunId: target.run, expectedRevision: await revision(target.id), scenarios: [{ treeAgeYears: 20, areaHa: 0.03 }] } })],
  ["POST .../archive", 200, async () => ({ method: "POST", path: `/api/datasets/${target.id}/archive`, body: { expectedRevision: await revision(target.id), reason: "audit selesai" } })],
];

function record(route: string, role: Role, expected: string, actual: string) {
  table.push({ route, role, expected, actual });
  expect.soft(actual, `${route} as ${role}`).toBe(expected);
}

describe("reads of a private dataset", () => {
  const api = () => `/api/datasets/${target.id}`;
  const reads: Array<[route: string, probe: Probe]> = [
    ["GET /api/datasets/{id}", () => ({ path: api() })],
    ["GET /api/datasets/{slug}", () => ({ path: `/api/datasets/${target.slug}` })],
    ["GET .../analytics", () => ({ path: `${api()}/analytics` })],
    ["GET .../events", () => ({ path: `${api()}/events` })],
    ["GET .../export?scope=active", () => ({ path: `${api()}/export?scope=active` })],
    ["GET .../export?scope=all", () => ({ path: `${api()}/export?scope=all` })],
    ["GET .../observations", () => ({ path: `${api()}/observations` })],
    ["GET .../import/template", () => ({ path: `${api()}/import/template` })],
    ["GET .../model-runs", () => ({ path: `${api()}/model-runs` })],
    ["GET .../model-runs?run=", () => ({ path: `${api()}/model-runs?run=${target.run}` })],
    ["POST /api/predict", () => ({ method: "POST", path: "/api/predict", body: { datasetId: target.id, scenarios: [{ treeAgeYears: 20, areaHa: 0.03 }] } })],
  ];

  it("is 404 for guest, forged and non-admin, 200 for the admin", async () => {
    for (const [route, probe] of reads) {
      for (const role of ROLES) {
        const r = await send({ ...(await probe()), role });
        record(route, role, role === "admin" ? "200" : "404", String(r.status));
        if (role !== "admin") expect.soft(leaks(r.text), `${route} as ${role} leaks`).toBe(false);
      }
    }
  });

  it("never shows up in lists, pages or the saved history", async () => {
    for (const role of ROLES) {
      const list = await send({ path: "/api/datasets", role });
      record("GET /api/datasets (daftar)", role, role === "admin" ? "200, memuat privat" : "200, tanpa privat",
        `${list.status}, ${leaks(list.text) ? "memuat privat" : "tanpa privat"}`);

      const history = await send({ path: "/api/predictions", role });
      record("GET /api/predictions (riwayat)", role, role === "admin" ? "200" : role === "user" ? "403" : "401", String(history.status));

      for (const page of ["data", "model", "prediksi"]) {
        const r = await send({ path: `/${page}?dataset=${target.slug}`, role });
        // Next.js streams not-found pages with 200, and the address bar echoes the slug back,
        // so the check is on content that only the database holds.
        const shown = r.text.includes("Test audit privat") || r.text.includes(target.id);
        record(`halaman /${page}?dataset={privat}`, role, role === "admin" ? "memuat privat" : "tanpa privat", shown ? "memuat privat" : "tanpa privat");
      }

      const riwayat = await send({ path: "/riwayat", role });
      const outcome = riwayat.status === 307 ? "307 /masuk" : riwayat.text.includes("Akses ditolak") ? "ditolak" : "memuat riwayat";
      record("halaman /riwayat", role, role === "admin" ? "memuat riwayat" : role === "user" ? "ditolak" : "307 /masuk", outcome);
    }
  });

  it("cannot be reached through the demo dataset (cross-dataset ids)", async () => {
    expect((await send({ path: `/api/datasets/${target.demo}/model-runs?run=${target.run}` })).status).toBe(404);
    const activate = await send({ method: "POST", path: `/api/datasets/${target.demo}/model-runs/${target.run}/activate`, role: "admin", body: { expectedRevision: await revision(target.demo) } });
    expect(activate.status).toBe(404);
    const exclude = await send({ method: "PATCH", path: `/api/datasets/${target.demo}/observations/${target.obs}`, role: "admin", body: { action: "exclude", expectedRevision: await revision(target.demo), reason: "audit" } });
    expect(exclude.status).toBe(404);
    const save = await send({ method: "POST", path: "/api/predictions", role: "admin", body: { datasetId: target.id, modelRunId: target.demoRun, expectedRevision: await revision(target.id), scenarios: [{ treeAgeYears: 20, areaHa: 0.03 }] } });
    expect(save.status).toBe(404);
  });
});

describe("CSRF / Origin", () => {
  it("every mutating route refuses a valid admin session from a foreign or missing origin", async () => {
    const probes: Probe[] = [...mutations.map(([, , probe]) => probe),
      () => ({ method: "POST", path: "/api/predict", body: { datasetId: target.demo, scenarios: [{ treeAgeYears: 20, areaHa: 0.03 }] } })];
    const variants: Array<Partial<Call>> = [
      { origin: "https://evil.example" },
      { origin: null },
      { headers: { "sec-fetch-site": "cross-site" } },
    ];
    const before = await revision(target.id);
    for (const probe of probes) {
      const call = await probe();
      for (const variant of variants) {
        const r = await send({ ...call, ...variant, role: "admin", headers: { ...variant.headers, "x-forwarded-for": "198.51.100.30" } });
        expect.soft([r.status, r.code], `${call.method} ${call.path} ${JSON.stringify(variant)}`).toEqual([403, "BAD_ORIGIN"]);
      }
    }
    expect(await revision(target.id)).toBe(before);
  });

  it("form content types a browser can send cross-site are refused", async () => {
    for (const type of ["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain"]) {
      const r = await send({ method: "POST", path: "/api/datasets", role: "admin", headers: { "content-type": type } });
      expect.soft(r.status, type).toBe(415);
    }
  });
});

describe("payload tampering", () => {
  const scenarios = [{ treeAgeYears: 20, areaHa: 0.03 }];

  it("rejects client supplied coefficients, results and ownership fields", async () => {
    const rev = await revision(target.id);
    const predict = (extra: object) => send({ method: "POST", path: "/api/predict", body: { datasetId: target.demo, scenarios, ...extra } });
    expect((await predict({ coefficients: { intercept: 0, age: 0, area: 0 } })).status).toBe(422);
    expect((await predict({ modelRunId: target.run })).status).toBe(422);
    expect((await predict({ scenarios: [{ ...scenarios[0], predictedProduction: 1 }] })).status).toBe(422);
    const save = await send({ method: "POST", path: "/api/predictions", role: "admin", body: { datasetId: target.id, modelRunId: target.run, expectedRevision: rev, scenarios, predictedProduction: 1, createdBy: target.id } });
    expect(save.status).toBe(422);
    const patch = await send({ method: "PATCH", path: `/api/datasets/${target.id}`, role: "admin", body: { expectedRevision: rev, visibility: "public" } });
    expect(patch.status).toBe(422);
  });

  it("cannot create a public or demo dataset, edit demo values, or write stale or impossible values", async () => {
    const created = await send({ method: "POST", path: "/api/datasets", role: "admin", body: { slug: testSlug("audit-tamper"), name: "Test tamper", productionUnit: unit, visibility: "public", mode: "demo", revision: 99 } });
    expect((created.json as { dataset: object }).dataset).toMatchObject({ visibility: "private", mode: "user_actual", revision: 1 });

    const demo = await send({ method: "PATCH", path: `/api/datasets/${target.demo}/observations/${target.demoObs}`, role: "admin", body: { action: "edit", expectedRevision: await revision(target.demo), production: "1" } });
    expect([demo.status, demo.code]).toEqual([422, "DEMO_READONLY"]);

    const stale = await send({ method: "POST", path: `/api/datasets/${target.id}/observations`, role: "admin", body: { expectedRevision: 1, observationCode: "audit-stale", treeAgeYears: "1", areaHa: "1", production: "1" } });
    expect([stale.status, stale.code]).toEqual([409, "REVISION_CONFLICT"]);

    for (const bad of [{ treeAgeYears: "-1" }, { areaHa: "0" }, { production: "NaN" }, { production: "1e999" }, { origin: "seed_actual", production: "-5" }]) {
      const r = await send({ method: "POST", path: `/api/datasets/${target.id}/observations`, role: "admin", body: { ...(await newObservation()) as object, observationCode: "audit-bad", ...bad } });
      expect.soft(r.status, JSON.stringify(bad)).toBe(422);
    }
  });

  it("treats injection attempts in ids and search as plain text", async () => {
    const id = await send({ path: `/api/datasets/${encodeURIComponent("' or 1=1 --")}` });
    expect(id.status).toBe(404);
    const search = await send({ path: `/api/datasets/${target.demo}/observations?q=${encodeURIComponent("%' or '1'='1")}` });
    expect(search.status).toBe(200);
    expect(search.json).toMatchObject({ total: 0 });
  });
});

describe("size limits", () => {
  it("refuses large JSON before authorization, and large or long CSV files", async () => {
    const big = { padding: "x".repeat(40_000) };
    expect((await send({ method: "POST", path: "/api/datasets", body: big })).status).toBe(413);
    expect((await send({ method: "PATCH", path: `/api/datasets/${target.id}`, body: big })).status).toBe(413);
    expect((await send({ method: "POST", path: "/api/predict", body: { padding: "x".repeat(5_000) } })).status).toBe(413);
    const oversized = await send({ method: "POST", path: `/api/datasets/${target.id}/import/preview`, role: "admin", csv: "x".repeat(MAX_IMPORT_BYTES + 1) });
    expect(oversized.status).toBe(413);
    const rows = Array.from({ length: MAX_FILE_ROWS + 1 }, (_, i) => `r${i},annual-as-reported,10,0.02,100,${unit},ha,,`);
    const long = await send({ method: "POST", path: `/api/datasets/${target.id}/import/preview`, role: "admin", csv: [IMPORT_HEADER.join(","), ...rows].join("\n") });
    expect(long.text).toContain("TOO_MANY_ROWS");
  });
});

describe("spreadsheet formula injection", () => {
  it("neutralizes dangerous cells in both export scopes", async () => {
    const api = `/api/datasets/${target.id}`;
    const added = await send({ method: "POST", path: `${api}/observations`, role: "admin", body: { ...(await newObservation()) as object, observationCode: "audit-formula", sourceLocator: "+cmd|' /C calc'!A0", notes: '=HYPERLINK("https://evil.example","x")' } });
    expect(added.status).toBe(201);
    expect((await send({ method: "PATCH", path: api, role: "admin", body: { expectedRevision: await revision(target.id), sourceTitle: "@SUM(1+1)", sourceLocator: "-2+3" } })).status).toBe(200);
    for (const scope of ["active", "all"]) {
      const out = await send({ path: `${api}/export?scope=${scope}`, role: "admin" });
      expect(out.headers.get("content-disposition")).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
      const parsed = parseCsv(out.text);
      if (!parsed.ok) throw new Error(parsed.message);
      const dangerous = parsed.rows.flatMap((r) => r.cells).filter((c) => /^[=+\-@\t\r]/.test(c));
      expect(dangerous, scope).toEqual([]);
      expect(out.text).toContain("'=HYPERLINK");
    }
  });
});

describe("mutations", () => {
  it("are 401 / 401 / 403 without admin rights and succeed for the admin", async () => {
    const counts = async () => (await owner`
      select (select count(*) from app.datasets)::int as datasets, (select count(*) from app.observations)::int as observations,
             (select count(*) from app.model_runs)::int as runs, (select count(*) from app.predictions)::int as predictions,
             (select revision from app.datasets where id = ${target.id}) as revision`)[0];
    const before = await counts();
    for (const [route, , probe] of mutations) {
      for (const role of ["guest", "forged", "user"] as const) {
        const r = await send({ ...(await probe()), role });
        record(route, role, role === "user" ? "403" : "401", String(r.status));
      }
    }
    expect(await counts()).toEqual(before);

    for (const [route, status, probe] of mutations) {
      const r = await send({ ...(await probe()), role: "admin" });
      record(route, "admin", String(status), String(r.status));
      if (route === "POST .../observations") manualId = (r.json as { observation: { id: string } }).observation.id;
    }
  });
});

describe("Supabase Data API and Auth settings", () => {
  const url = () => requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const key = () => requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  it("schema app is refused with a signed-in admin token too", async () => {
    const [name, value] = [...jars.admin!].sort(([a], [b]) => a.localeCompare(b)).reduce<[string, string]>((acc, [n, v]) => [acc[0] || n, acc[1] + v], ["", ""]);
    expect(name).toContain("auth-token");
    const token = (JSON.parse(Buffer.from(value.replace(/^base64-/, ""), "base64url").toString("utf8")) as { access_token: string }).access_token;
    for (const table of ["datasets", "observations", "model_runs", "predictions", "data_events", "rate_limits"]) {
      const res = await fetch(`${url()}/rest/v1/${table}?select=*`, { headers: { apikey: key(), authorization: `Bearer ${token}`, "Accept-Profile": "app" } });
      expect.soft([res.status, (await res.text()).includes("PGRST106")], table).toEqual([406, true]);
    }
  });

  it("public sign-up is switched off on the DEV project", async () => {
    const res = await fetch(`${url()}/auth/v1/settings`, { headers: { apikey: key() } });
    expect((await res.json()) as object).toMatchObject({ disable_signup: true });
  });
});

describe("login form (Server Action)", () => {
  const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

  /** Submits the login form the way a browser without JavaScript does. */
  async function submit(client: string, password: string, origin = BASE) {
    const html = await (await fetch(`${BASE}/masuk`)).text();
    const form = new FormData();
    for (const tag of html.match(/<input type="hidden"[^>]*>/g) ?? []) {
      const name = /name="([^"]*)"/.exec(tag)?.[1];
      if (name) form.set(unescape(name), unescape(/value="([^"]*)"/.exec(tag)?.[1] ?? ""));
    }
    form.set("email", "audit-nobody@example.invalid");
    form.set("password", password);
    const res = await fetch(`${BASE}/masuk`, { method: "POST", redirect: "manual", headers: { origin, "x-forwarded-for": client }, body: form });
    return { status: res.status, text: await res.text(), cookies: res.headers.getSetCookie() };
  }

  it("blocks further attempts after ten failures from one address", async () => {
    const seen: string[] = [];
    for (let i = 0; i < 11; i++) {
      const r = await submit("198.51.100.40", "wrong-" + i);
      seen.push(r.text.includes("Terlalu banyak permintaan") ? "limited" : r.text.includes("Email atau kata sandi salah.") ? "wrong" : `other ${r.status}`);
    }
    console.log("login attempts:", seen.join(", "));
    expect(seen).toEqual([...Array<string>(10).fill("wrong"), "limited"]);
    expect((await submit("198.51.100.41", "wrong")).text).toContain("Email atau kata sandi salah.");
    const [row] = await owner<{ key_hash: string }[]>`select key_hash from app.rate_limits where bucket = 'login' order by hits desc limit 1`;
    expect(row!.key_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is refused from a foreign origin", async () => {
    const r = await submit("198.51.100.42", "wrong", "https://evil.example");
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.text).not.toContain("Email atau kata sandi salah.");
    expect(r.cookies.join()).not.toContain("auth-token");
  });
});
