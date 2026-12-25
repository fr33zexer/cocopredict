import { describe, expect, it } from "vitest";
import { requireEnv } from "./helpers/db";

const base = () => requireEnv("NEXT_PUBLIC_SUPABASE_URL");
const key = () => requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

async function rest(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const res = await fetch(`${base()}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key(), ...(init.headers ?? {}) },
  });
  const text = await res.text();
  return { status: res.status, text };
}

describe("schema app is not exposed through the Supabase Data API (PostgREST)", () => {
  for (const table of ["datasets", "observations", "model_runs", "predictions", "data_events", "rate_limits"]) {
    it(`GET ${table} with Accept-Profile: app is refused`, async () => {
      const r = await rest(`${table}?select=*`, { headers: { "Accept-Profile": "app" } });
      expect(r.status).toBe(406);
      expect(r.text).toContain("PGRST106"); // "Invalid schema: app"
    });
  }

  it("POST with Content-Profile: app is refused", async () => {
    const r = await rest("datasets", {
      method: "POST",
      headers: { "Content-Profile": "app", "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "test-should-never-exist", name: "x" }),
    });
    expect(r.status).toBe(406);
    expect(r.text).toContain("PGRST106");
  });

  it("the default (public) schema has none of the application tables", async () => {
    const r = await rest("datasets?select=*");
    expect([404, 401, 403]).toContain(r.status); // relation not found in public
    expect(r.text).not.toContain("test-");
  });
});
