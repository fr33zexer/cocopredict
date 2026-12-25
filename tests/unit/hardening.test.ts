import { describe, expect, it, vi } from "vitest";
import { isConnectionError, runRead } from "@/server/db/retry";
import { contentSecurityPolicy } from "@/server/http/csp";
import { RateLimitError } from "@/server/http/errors";
import { addressHash, clientAddress } from "@/server/http/rate-limit";
import { readMutationJson, readSmallJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

const failure = (code: string) => Object.assign(new Error("boom at db.example:6543"), { code });

describe("read retry", () => {
  it("retries once on a connection failure, on a new connection", async () => {
    const query = vi.fn().mockRejectedValueOnce(failure("CONNECTION_CLOSED")).mockResolvedValue("rows");
    const reconnect = vi.fn();
    await expect(runRead(query, reconnect)).resolves.toBe("rows");
    expect(query).toHaveBeenCalledTimes(2);
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it("gives up after the second failure", async () => {
    const query = vi.fn().mockRejectedValue(failure("CONNECT_TIMEOUT"));
    await expect(runRead(query, () => {})).rejects.toMatchObject({ code: "CONNECT_TIMEOUT" });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("does not retry a query error", async () => {
    const query = vi.fn().mockRejectedValue(failure("23505"));
    await expect(runRead(query, () => {})).rejects.toMatchObject({ code: "23505" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("applies a deadline to a query that never answers", async () => {
    const query = vi.fn(() => new Promise<string>(() => {}));
    await expect(runRead(query, () => {}, 20)).rejects.toMatchObject({ code: "READ_TIMEOUT" });
    expect(query).toHaveBeenCalledTimes(2);
    expect(isConnectionError(failure("READ_TIMEOUT"))).toBe(true);
    expect(isConnectionError(null)).toBe(false);
  });
});

describe("error responses", () => {
  it("answers a database outage with 503 and no driver detail", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(failure("ECONNREFUSED"));
    log.mockRestore();
    const body = await res.text();
    expect(res.status).toBe(503);
    expect(body).toContain("DB_UNAVAILABLE");
    expect(body).not.toContain("db.example");
    expect(body).not.toContain("boom");
  });

  it("sends Retry-After with 429", () => {
    const res = errorResponse(new RateLimitError(42));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
  });
});

describe("request body caps", () => {
  const json = (bytes: number) =>
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: JSON.stringify({ padding: "x".repeat(bytes) }),
    });

  it("refuses oversized JSON before parsing it", async () => {
    await expect(readMutationJson(json(40_000))).rejects.toMatchObject({ status: 413 });
    await expect(readSmallJson(json(5_000))).rejects.toMatchObject({ status: 413 });
    await expect(readMutationJson(json(5_000))).resolves.toHaveProperty("padding");
  });
});

describe("client address", () => {
  it("prefers x-real-ip, then the first forwarded address", () => {
    expect(clientAddress(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }))).toBe("203.0.113.7");
    expect(clientAddress(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientAddress(new Headers())).toBe("unknown");
  });

  it("is stored as a keyed hash, never as the address itself", () => {
    const hash = addressHash("203.0.113.7", "secret-a");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(addressHash("203.0.113.7", "secret-b"));
    expect(hash).toBe(addressHash("203.0.113.7", "secret-a"));
  });
});

describe("content security policy", () => {
  const policy = contentSecurityPolicy("abc", { dev: false, https: true });

  it("allows scripts by nonce only in production", () => {
    expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';");
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("upgrade-insecure-requests");
  });

  it("does not upgrade requests on plain http (local npm start)", () => {
    expect(contentSecurityPolicy("abc", { dev: false, https: false })).not.toContain("upgrade-insecure-requests");
  });
});
