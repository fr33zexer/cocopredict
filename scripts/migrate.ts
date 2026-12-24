import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { connectWithRetry } from "../src/lib/pg-connect";

/**
 * Applies db/migrations/*.sql in order through the SESSION pooler
 * (MIGRATION_DATABASE_URL). Each file runs in one transaction and is recorded in
 * app.schema_migrations with its SHA-256. Re-running is a no-op; an edited, already
 * applied migration is an error (never silently re-applied).
 */
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error("MIGRATION_DATABASE_URL is not set (see .env.example).");
  process.exit(1);
}

const dir = path.resolve(__dirname, "..", "db", "migrations");
const files = readdirSync(dir)
  .filter((f) => /^\d{4}_.+\.sql$/.test(f))
  .sort();

const checksum = (text: string) => createHash("sha256").update(text).digest("hex");

async function main() {
  const sql = await connectWithRetry(url!);
  let failed = false;
  try {
    await sql`select pg_advisory_lock(hashtext('cocopredict_migrate'))`;
    await sql.unsafe(`
      create schema if not exists app;
      create table if not exists app.schema_migrations (
        name       text primary key,
        sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
        applied_at timestamptz not null default now()
      );
      revoke all on app.schema_migrations from public, anon, authenticated, service_role;
    `);

    const applied = new Map<string, string>(
      (await sql<{ name: string; sha256: string }[]>`select name, sha256 from app.schema_migrations`).map(
        (r) => [r.name, r.sha256],
      ),
    );

    for (const file of files) {
      const text = readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n");
      const sum = checksum(text);
      const prev = applied.get(file);
      if (prev) {
        if (prev !== sum) {
          console.error(`ERROR ${file}: already applied with a different checksum. Add a new migration instead.`);
          failed = true;
          break;
        }
        console.log(`skip    ${file} (already applied)`);
        continue;
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into app.schema_migrations (name, sha256) values (${file}, ${sum})`;
      });
      console.log(`applied ${file}`);
    }
  } catch (e) {
    console.error(`ERROR: ${(e as Error).message}`);
    failed = true;
  } finally {
    await sql.end({ timeout: 5 });
  }
  if (failed) process.exit(1);
  console.log("db:migrate done");
}

void main();
