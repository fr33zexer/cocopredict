import postgres, { type Options } from "postgres";

/**
 * Connects to Postgres and retries on connect timeouts.
 * Used by migration scripts and tests. The Supabase session pooler (port 5432) timed out
 * intermittently from the development machine; a short timeout plus retry is more
 * reliable than one long wait. Not used by the web runtime.
 */
export async function connectWithRetry(
  url: string,
  options: Options<Record<string, never>> = {},
  attempts = 6,
) {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    const sql = postgres(url, {
      max: 1,
      max_pipeline: 1, // pipelining hangs behind the Supabase transaction pooler
      ssl: "require",
      prepare: false,
      connect_timeout: 10,
      onnotice: () => {},
      ...options,
    });
    try {
      await sql`select 1`;
      return sql;
    } catch (e) {
      lastError = e;
      await sql.end({ timeout: 1 }).catch(() => {});
      const code = (e as { code?: string }).code;
      if (code !== "CONNECT_TIMEOUT" && code !== "ECONNRESET" && code !== "CONNECTION_CLOSED") throw e;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw lastError;
}
