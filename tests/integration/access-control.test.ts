import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug, type Sql } from "./helpers/db";
import { signInForCookies, tamper, type Jar } from "./helpers/auth";

// Only the cookie TRANSPORT is simulated. The cookies come from a real Supabase sign-in and every
// auth decision below is made by the real Supabase Auth server (getUser / getClaims).
const h = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...h.jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      h.jar.set(name, value);
    },
  }),
}));

import { AuthError, HttpError } from "@/server/http/errors";
import { getViewer, requireAdmin } from "@/server/auth/viewer";
import {
  createPrivateDataset,
  getAccessibleDataset,
  listAccessibleDatasets,
} from "@/server/datasets/service";

let owner: Sql;
let adminSession: Jar;
let adminId: string;
const ADMIN_IDS = process.env.ADMIN_USER_IDS ?? "";
const OTHER_ID = randomUUID(); // an allowlist that does not contain the logged-in test user

const useGuest = () => {
  h.jar.clear();
  process.env.ADMIN_USER_IDS = ADMIN_IDS;
};
const useNonAdmin = () => {
  h.jar.clear();
  for (const [k, v] of adminSession) h.jar.set(k, v);
  process.env.ADMIN_USER_IDS = OTHER_ID; // real logged-in user, but not on the allowlist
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
    expect(e).toBeInstanceOf(HttpError);
    return e as HttpError;
  }
  throw new Error("expected the call to be rejected, but it succeeded");
}

const input = (label: string) => ({
  slug: testSlug(label),
  name: `Test ${label}`,
  productionUnit: "kg/year as reported",
});

beforeAll(async () => {
  owner = await ownerSql();
  await cleanupTestData(owner);
  adminSession = await signInForCookies(requireEnv("TEST_ADMIN_EMAIL"), requireEnv("TEST_ADMIN_PASSWORD"));
  const ids = ADMIN_IDS.split(",").map((s) => s.trim()).filter(Boolean);
  expect(ids.length).toBeGreaterThan(0);
  adminId = ids[0]!;
});

beforeEach(() => useGuest());

afterAll(async () => {
  process.env.ADMIN_USER_IDS = ADMIN_IDS;
  try {
    await cleanupTestData(owner);
    expect(await countTestRows(owner)).toBe(0);
  } finally {
    await owner.end({ timeout: 5 });
  }
});

describe("(a) guest is rejected by every mutating service", () => {
  it("requireAdmin -> 401", async () => {
    const e = await rejects(requireAdmin());
    expect(e).toBeInstanceOf(AuthError);
    expect(e.status).toBe(401);
    expect(e.code).toBe("UNAUTHENTICATED");
  });

  it("createPrivateDataset -> 401 and nothing is written", async () => {
    const i = input("guest");
    const e = await rejects(createPrivateDataset(i));
    expect(e.status).toBe(401);
    const rows = await owner`select 1 from app.datasets where slug = ${i.slug}`;
    expect(rows.length).toBe(0);
  });

  it("a forged session cookie is also 401", async () => {
    h.jar.clear();
    for (const [k, v] of tamper(adminSession)) h.jar.set(k, v);
    const e = await rejects(createPrivateDataset(input("forged")));
    expect(e.status).toBe(401);
  });

  it("an invalid payload from a guest is rejected as 401 before validation runs", async () => {
    const e = await rejects(createPrivateDataset({ slug: "!!", name: "", productionUnit: "" }));
    expect(e.status).toBe(401);
  });
});

describe("(b) logged-in user who is not an admin is rejected", () => {
  it("requireAdmin -> 403 (valid Supabase session, not on ADMIN_USER_IDS)", async () => {
    useNonAdmin();
    const e = await rejects(requireAdmin());
    expect(e).toBeInstanceOf(AuthError);
    expect(e.status).toBe(403);
    expect(e.code).toBe("FORBIDDEN");
    const viewer = await getViewer();
    expect(viewer.kind).toBe("user"); // authenticated...
    expect(viewer.kind === "user" && viewer.isAdmin).toBe(false); // ...but not admin
  });

  it("createPrivateDataset -> 403 and nothing is written", async () => {
    useNonAdmin();
    const i = input("nonadmin");
    const e = await rejects(createPrivateDataset(i));
    expect(e.status).toBe(403);
    const rows = await owner`select 1 from app.datasets where slug = ${i.slug}`;
    expect(rows.length).toBe(0);
  });

  it("an empty allowlist makes nobody admin (fail closed)", async () => {
    useAdmin();
    process.env.ADMIN_USER_IDS = "";
    const e = await rejects(requireAdmin());
    expect(e.status).toBe(403);
  });
});

describe("admin succeeds, and private datasets stay hidden from everyone else", () => {
  it("admin creates a private dataset with an audit event", async () => {
    useAdmin();
    const i = input("admin");
    const d = await createPrivateDataset(i);
    expect(d).toMatchObject({
      slug: i.slug,
      mode: "user_actual",
      visibility: "private",
      qualityState: "user_declared",
      revision: 1,
      hasActiveModel: false,
    });
    expect(JSON.stringify(d)).not.toContain(adminId); // created_by is never exposed

    const [row] = await owner`select created_by from app.datasets where id = ${d.id}`;
    expect(row!.created_by).toBe(adminId);
    const ev = await owner`select event_type, actor_id, revision from app.data_events where dataset_id = ${d.id}`;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ event_type: "dataset_create", actor_id: adminId, revision: 1 });
  });

  it("duplicate slug -> 409; invalid input -> validation error (admin)", async () => {
    useAdmin();
    const i = input("dup");
    await createPrivateDataset(i);
    const e = await rejects(createPrivateDataset(i));
    expect(e.status).toBe(409);
    await expect(createPrivateDataset({ slug: "Bad Slug", name: "", productionUnit: "" })).rejects.toThrow();
  });

  it("guest and non-admin cannot read a private dataset, even by exact UUID or slug", async () => {
    useAdmin();
    const d = await createPrivateDataset(input("private"));

    useGuest();
    expect(await getAccessibleDataset(await getViewer(), d.id)).toBeNull();
    expect(await getAccessibleDataset(await getViewer(), d.slug)).toBeNull();
    expect((await listAccessibleDatasets(await getViewer())).map((x) => x.id)).not.toContain(d.id);

    useNonAdmin();
    const viewer = await getViewer();
    expect(await getAccessibleDataset(viewer, d.id)).toBeNull();
    expect((await listAccessibleDatasets(viewer)).map((x) => x.id)).not.toContain(d.id);

    useAdmin();
    const adminView = await getViewer();
    expect((await getAccessibleDataset(adminView, d.id))?.slug).toBe(d.slug);
    expect((await listAccessibleDatasets(adminView)).map((x) => x.id)).toContain(d.id);
  });

  it("malformed ids are treated as not found, not as an error", async () => {
    useAdmin();
    const viewer = await getViewer();
    expect(await getAccessibleDataset(viewer, "'; drop table app.datasets; --")).toBeNull();
    expect(await getAccessibleDataset(viewer, "not a uuid or slug")).toBeNull();
  });
});
