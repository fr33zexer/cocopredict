import "server-only";
import postgres from "postgres";
import { runRead } from "./retry";

type Sql = ReturnType<typeof postgres>;

const globalForSql = globalThis as unknown as { __cocoSql?: Sql };

/**
 * Runtime database connection: role app_runtime through the Supabase TRANSACTION pooler
 * (port 6543). The pooler does not support prepared statements in transaction mode, hence
 * `prepare: false`. One connection per server instance; the pooler does the multiplexing.
 *
 * `max_pipeline: 1` is REQUIRED. By default postgres.js pipelines several queries on one
 * connection; behind the transaction pooler that made concurrent queries (two Server
 * Components rendering at once) hang forever. Guarded by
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
      connect_timeout: 10,
      onnotice: () => {},
    });
  }
  return globalForSql.__cocoSql;
}

/**
 * Drops the current client so the next query opens a new connection. The old one gets time to
 * finish what is already running (the role's statement_timeout is 30 s).
 */
function reconnect(): void {
  const old = globalForSql.__cocoSql;
  globalForSql.__cocoSql = undefined;
  void old?.end({ timeout: 30 }).catch(() => {});
}

/** For idempotent SELECTs only: deadline plus one retry on a connection failure. */
export function read<T>(query: (sql: Sql) => PromiseLike<T>): Promise<T> {
  return runRead(() => query(getSql()), reconnect);
}
