import { describe, expect, it } from "vitest";
import { isAdminUserId, parseAdminIds } from "@/server/auth/admin-ids";
import { assertJsonContentType, assertSameOrigin, checkOrigin } from "@/server/auth/origin";
import { safeNextPath } from "@/server/auth/redirect";
import { HttpError } from "@/server/http/errors";

const A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const B = "11111111-2222-4333-8444-555555555555";

describe("ADMIN_USER_IDS allowlist", () => {
  it("fails closed when empty or missing", () => {
    expect(parseAdminIds(undefined).size).toBe(0);
    expect(parseAdminIds("").size).toBe(0);
    expect(isAdminUserId(A, "")).toBe(false);
    expect(isAdminUserId(A, undefined)).toBe(false);
  });
  it("matches exact ids, trimmed and case-insensitive", () => {
    expect(isAdminUserId(A, ` ${A.toUpperCase()} , ${B}`)).toBe(true);
    expect(isAdminUserId(B, A)).toBe(false);
  });
  it("ignores malformed entries and never does partial matching", () => {
    expect(parseAdminIds("admin, *, 0a1b2c3d").size).toBe(0);
    expect(isAdminUserId("0a1b2c3d", A)).toBe(false);
    expect(isAdminUserId(null, A)).toBe(false);
    expect(isAdminUserId("", A)).toBe(false);
  });
});

describe("Origin check for Route Handlers", () => {
  const base = { host: "localhost:3000", forwardedHost: null, secFetchSite: null, siteUrl: null };
  it("accepts same-origin", () => {
    expect(checkOrigin({ ...base, origin: "http://localhost:3000" }).ok).toBe(true);
  });
  it("rejects a missing Origin", () => {
    expect(checkOrigin({ ...base, origin: null }).ok).toBe(false);
  });
  it("rejects another origin and cross-site fetches", () => {
    expect(checkOrigin({ ...base, origin: "https://evil.example" }).ok).toBe(false);
    expect(checkOrigin({ ...base, origin: "http://localhost:3000", secFetchSite: "cross-site" }).ok).toBe(false);
    expect(checkOrigin({ ...base, origin: "not a url" }).ok).toBe(false);
  });
  it("does not accept a host that merely contains ours", () => {
    expect(checkOrigin({ ...base, origin: "http://localhost:3000.evil.example" }).ok).toBe(false);
  });
  it("accepts the configured site URL and the forwarded host", () => {
    expect(checkOrigin({ ...base, host: "internal:8080", origin: "https://app.example", siteUrl: "https://app.example" }).ok).toBe(true);
    expect(checkOrigin({ ...base, host: "internal:8080", forwardedHost: "app.example", origin: "https://app.example" }).ok).toBe(true);
  });
  it("assertSameOrigin throws 403 for a mutating request without Origin, but lets GET through", () => {
    const post = new Request("http://localhost:3000/api/datasets", { method: "POST", headers: { host: "localhost:3000" } });
    try {
      assertSameOrigin(post);
      throw new Error("expected a throw");
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError);
      expect((e as HttpError).status).toBe(403);
    }
    expect(() => assertSameOrigin(new Request("http://localhost:3000/api/datasets"))).not.toThrow();
  });
  it("requires application/json", () => {
    const ok = new Request("http://x/", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" } });
    const bad = new Request("http://x/", { method: "POST", headers: { "content-type": "text/plain" } });
    expect(() => assertJsonContentType(ok)).not.toThrow();
    expect(() => assertJsonContentType(bad)).toThrow(HttpError);
  });
});

describe("safeNextPath (open redirect guard)", () => {
  it("allows same-site relative paths", () => {
    expect(safeNextPath("/app/history")).toBe("/app/history");
  });
  it.each(["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "app", "/a\nb", "", null, undefined])(
    "rejects %j",
    (v) => {
      expect(safeNextPath(v as string)).toBe("/app");
    },
  );
});
