import "server-only";
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;

const globalForSql = globalThis as unknown as { __cocoSql?: Sql };

/**
 * Runtime database connection: role app_runtime through the Supabase TRANSACTION pooler
 * (port 6543). The pooler does not support prepared statements in transaction mode, hence
 * `prepare: false`. One connection per server instance; the pooler does the multiplexing.
 *
 * `max_pipeline: 1` is REQUIRED. By default postgres.js pipelines several queries on one
 * connection; behind the transaction pooler that made concurrent queries (two Server
 * Components rendering at once) hang forever. Reproduced and fixed in EXEC-01; guarded by
 * tests/integration/db-runtime.test.ts.
 * Created lazily so `next build` never needs the database.
 */
export function getSql(): Sql {
  if (!globalForSql.__cocoSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set.");
    globalForSql.__cocoSql = postgres(url, {
      prepare: false,
      max: 1,
      max_pipeline: 1,
      ssl: "require",
      idle_timeout: 20,
      connect_timeout: 15,
      onnotice: () => {},
    });
  }
  return globalForSql.__cocoSql;
}
