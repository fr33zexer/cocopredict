import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { connectWithRetry } from "../../../src/lib/pg-connect";

export type Sql = ReturnType<typeof postgres>;

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(`${name} is not set. Integration tests need .env.local for the DEV project.`);
  }
  return v;
}

/** Owner connection (session pooler). Used only for catalog checks and test cleanup. */
export async function ownerSql(): Promise<Sql> {
  return connectWithRetry(requireEnv("MIGRATION_DATABASE_URL"));
}

/** Runtime connection exactly as the app uses it: app_runtime on the transaction pooler. */
export async function runtimeSql(): Promise<Sql> {
  return connectWithRetry(requireEnv("DATABASE_URL"));
}

export const TEST_PREFIX = "test-";

export function testSlug(label: string): string {
  return `${TEST_PREFIX}${label}-${randomUUID().slice(0, 8)}`;
}

/**
 * Removes every row created by tests (slug starts with `test-`). Append-only triggers are
 * disabled only inside this single transaction (owner connection), then re-enabled; the
 * transaction rolls back as a whole on error.
 */
export async function cleanupTestData(owner: Sql): Promise<void> {
  await owner.begin(async (tx) => {
    await tx.unsafe(`
      alter table app.observations disable trigger observations_guard_delete;
      alter table app.model_runs   disable trigger model_runs_immutable;
      alter table app.predictions  disable trigger predictions_immutable;
      alter table app.data_events  disable trigger data_events_immutable;
      update app.datasets set active_model_run_id = null where slug like 'test-%';
      delete from app.predictions  where dataset_id in (select id from app.datasets where slug like 'test-%');
      delete from app.data_events  where dataset_id in (select id from app.datasets where slug like 'test-%');
      delete from app.observations where dataset_id in (select id from app.datasets where slug like 'test-%');
      delete from app.model_runs   where dataset_id in (select id from app.datasets where slug like 'test-%');
      delete from app.datasets     where slug like 'test-%';
      -- DEV only: request counters are disposable and would otherwise carry over between runs.
      delete from app.rate_limits;
      alter table app.observations enable trigger observations_guard_delete;
      alter table app.model_runs   enable trigger model_runs_immutable;
      alter table app.predictions  enable trigger predictions_immutable;
      alter table app.data_events  enable trigger data_events_immutable;
    `);
  });
}

export async function countTestRows(owner: Sql): Promise<number> {
  const [r] = await owner<{ n: number }[]>`
    select (select count(*) from app.datasets where slug like 'test-%')::int as n`;
  return r?.n ?? -1;
}

/** Asserts that the promise rejects with the given Postgres SQLSTATE. */
export async function expectPgError(p: PromiseLike<unknown>, code: string, messagePart?: string) {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code !== code) {
      throw new Error(`Expected SQLSTATE ${code}, got ${err.code}: ${err.message}`);
    }
    if (messagePart && !(err.message ?? "").includes(messagePart)) {
      throw new Error(`Expected message containing "${messagePart}", got: ${err.message}`);
    }
    return;
  }
  throw new Error(`Expected SQLSTATE ${code} but the statement succeeded`);
}
