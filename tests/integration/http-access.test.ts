import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { cookieHeader, signInForCookies, tamper, type Jar } from "./helpers/auth";

// Direct HTTP against a running production server (`npm run build && npx next start -p 3100`).
const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3100";

let owner: Sql;
let session: Jar;
let privateDatasetId: string;
let privateSlug: string;

async function post(body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}/api/datasets`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, json: json as { error?: { code?: string }; dataset?: { id: string; slug: string; visibility: string } } | null, text };
}

const valid = () => ({ slug: testSlug("http"), name: "Test http", productionUnit: "kg/year as reported" });

beforeAll(async () => {
  const probe = await fetch(`${BASE}/`).catch(() => null);
  if (!probe) throw new Error(`No server at ${BASE}. Run \`npm run build\` then \`npx next start -p 3100\` first.`);
  owner = await ownerSql();
  await cleanupTestData(owner);
  session = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
});

afterAll(async () => {
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

describe("POST /api/datasets (mutation) without a valid admin session", () => {
  it("no session, same-origin JSON request -> 401 and no row created", async () => {
    const body = valid();
    const r = await post(body);
    expect(r.status).toBe(401);
    expect(r.json?.error?.code).toBe("UNAUTHENTICATED");
    expect((await owner`select 1 from app.datasets where slug = ${body.slug}`).length).toBe(0);
  });

  it("forged session cookie -> 401", async () => {
    const r = await post(valid(), { cookie: cookieHeader(tamper(session)) });
    expect(r.status).toBe(401);
  });

  it("garbage cookie -> 401", async () => {
    const r = await post(valid(), { cookie: `sb-${new URL(requireEnv("NEXT_PUBLIC_SUPABASE_URL")).hostname.split(".")[0]}-auth-token=garbage` });
    expect(r.status).toBe(401);
  });

  it("missing Origin -> 403 BAD_ORIGIN (even with a valid admin session)", async () => {
    const res = await fetch(`${BASE}/api/datasets`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookieHeader(session) },
      body: JSON.stringify(valid()),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("BAD_ORIGIN");
  });

  it("cross-site Origin -> 403 (even with a valid admin session)", async () => {
    const r = await post(valid(), { origin: "https://evil.example", cookie: cookieHeader(session) });
    expect(r.status).toBe(403);
    expect(r.json?.error?.code).toBe("BAD_ORIGIN");
  });

  it("non-JSON content type -> 415", async () => {
    const r = await post("a=b", { "content-type": "application/x-www-form-urlencoded" });
    expect(r.status).toBe(415);
  });

  it("other write methods are not routed (PUT, PATCH, DELETE -> 405)", async () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await fetch(`${BASE}/api/datasets`, { method, headers: { origin: BASE } });
      expect(res.status).toBe(405);
    }
  });
});

describe("POST /api/datasets as the real admin", () => {
  it("creates a private dataset (201)", async () => {
    const body = valid();
    const r = await post(body, { cookie: cookieHeader(session) });
    expect(r.status).toBe(201);
    expect(r.json?.dataset).toMatchObject({ slug: body.slug, visibility: "private" });
    privateDatasetId = r.json!.dataset!.id;
    privateSlug = body.slug;
  });

  it("validation error -> 422 with field issues, no stack trace", async () => {
    const r = await post({ slug: "Bad Slug", name: "", productionUnit: "" }, { cookie: cookieHeader(session) });
    expect(r.status).toBe(422);
    expect(r.json?.error?.code).toBe("VALIDATION_FAILED");
    expect(r.text).not.toMatch(/at .*\.(ts|js):\d+/);
  });

  it("malformed JSON body -> 422, not 500", async () => {
    const r = await post("{not json", { cookie: cookieHeader(session) });
    expect(r.status).toBe(422);
  });
});

describe("private dataset is not disclosed to guests by direct request", () => {
  it("guest GET by UUID and by slug -> 404, same body as a missing dataset", async () => {
    const byId = await fetch(`${BASE}/api/datasets/${privateDatasetId}`);
    const bySlug = await fetch(`${BASE}/api/datasets/${privateSlug}`);
    const missing = await fetch(`${BASE}/api/datasets/${crypto.randomUUID()}`);
    expect(byId.status).toBe(404);
    expect(bySlug.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await byId.text()).toBe(await missing.text());
  });

  it("guest list does not include it; forged cookie behaves like a guest", async () => {
    const variants: Array<Record<string, string>> = [{}, { cookie: cookieHeader(tamper(session)) }];
    for (const headers of variants) {
      const res = await fetch(`${BASE}/api/datasets`, { headers });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(privateSlug);
      expect(text).not.toContain(privateDatasetId);
    }
  });

  it("admin can read it by UUID and sees it in the list", async () => {
    const one = await fetch(`${BASE}/api/datasets/${privateDatasetId}`, { headers: { cookie: cookieHeader(session) } });
    expect(one.status).toBe(200);
    const list = await fetch(`${BASE}/api/datasets`, { headers: { cookie: cookieHeader(session) } });
    expect(await list.text()).toContain(privateSlug);
  });

  it("malformed ids -> 404", async () => {
    const res = await fetch(`${BASE}/api/datasets/${encodeURIComponent("' or 1=1 --")}`);
    expect(res.status).toBe(404);
  });
});

describe("pages and headers", () => {
  it("admin-only page redirects a guest to /login", async () => {
    const res = await fetch(`${BASE}/riwayat`, { redirect: "manual" });
    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toContain("/masuk");
  });

  it("security headers are present and X-Powered-By is absent", async () => {
    const res = await fetch(`${BASE}/`);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("x-powered-by")).toBeNull();
  });

  it("public pages open for a guest", async () => {
    for (const p of ["/", "/prediksi", "/model", "/data", "/metodologi", "/masuk"]) {
      const res = await fetch(`${BASE}${p}`);
      expect(res.status, p).toBe(200);
    }
  });

  it.each([
    ["/app", "/"],
    ["/app/predict", "/prediksi"],
    ["/app/data", "/data"],
    ["/app/models", "/model"],
    ["/app/methodology", "/metodologi"],
    ["/app/history", "/riwayat"],
    ["/login", "/masuk"],
    ["/app/data?dataset=aceh-demo&status=excluded", "/data?dataset=aceh-demo&status=excluded"],
  ])("old address %s redirects permanently to %s", async (from, to) => {
    const res = await fetch(`${BASE}${from}`, { redirect: "manual" });
    expect(res.status).toBe(308);
    const location = new URL(res.headers.get("location")!, BASE);
    expect(location.pathname + location.search).toBe(to);
  });

  it("there is no sign-up route", async () => {
    for (const p of ["/signup", "/register", "/sign-up", "/auth/signup"]) {
      const res = await fetch(`${BASE}${p}`);
      expect(res.status, p).toBe(404);
    }
  });
});
