import { createServerClient } from "@supabase/ssr";
import { DEMO_SLUG } from "../src/lib/seed-db";
import type { studio } from "../src/server/modeling/service";

// The CLI uses a real admin session against the local app. No direct SQL write path.
const origin = "http://localhost:3100";
const jar = new Map<string, string>();

async function call(path: string, revision?: number) {
  return fetch(origin + path, {
    method: revision ? "POST" : "GET",
    redirect: "error",
    headers: {
      origin, "content-type": "application/json",
      cookie: [...jar].map(([key, value]) => key + "=" + value).join("; "),
    },
    body: revision ? JSON.stringify({ expectedRevision: revision }) : undefined,
  });
}

async function request(path: string, revision?: number) {
  const res = await call(path, revision);
  if (!res.ok) throw new Error("Model HTTP " + res.status);
  return res.json();
}

async function trainDemo() {
  const path = "/api/datasets/" + DEMO_SLUG + "/model-runs";
  const before: Awaited<ReturnType<typeof studio>> = await request(path);
  const { id, revision, mode } = before.dataset;
  if (mode !== "demo") throw new Error("Dataset demo tidak ditemukan.");
  if (!before.runs.some(run => run.active && run.revision === revision)) {
    const auth = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: items => items.forEach(item => jar.set(item.name, item.value)),
      },
    });
    const { error } = await auth.auth.signInWithPassword({
      email: process.env.TEST_ADMIN_EMAIL!, password: process.env.TEST_ADMIN_PASSWORD!,
    });
    if (error) throw new Error("Login admin DEV gagal.");
    const base = "/api/datasets/" + id + "/model-runs";
    const res = await call(base, revision);
    const body = await res.json();
    // A successful run for this exact data already exists: activate it instead of training a copy.
    const existing: string | undefined = body.error?.code === "MODEL_EXISTS" ? body.error.details.runId : undefined;
    if (!res.ok && !existing) throw new Error("Model HTTP " + res.status);
    if (body.run?.failure) throw new Error(body.run.failure);
    await request(base + "/" + (existing ?? body.run.id) + "/activate", revision);
  }
  const after: typeof before = await request(path);
  if (!after.selected?.active || after.selected.stale || !after.result) throw new Error("Periksa ulang revisi dan versi aktif.");
  console.log(JSON.stringify({
    version: after.selected.version, revision: after.selected.revision, count: after.selected.count, hash: after.selected.hash,
    coefficients: after.result.coefficients, metrics: after.result.metrics, runs: after.runs.length,
  }));
}

trainDemo().catch(error => {
  console.error(error instanceof Error ? error.message : "Pelatihan gagal.");
  process.exitCode = 1;
});
