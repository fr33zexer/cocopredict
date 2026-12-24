import { readFileSync } from "node:fs";
import path from "node:path";
import { connectWithRetry } from "../src/lib/pg-connect";
import { seedDemoDataset, SeedError } from "../src/lib/seed-db";

/**
 * `npm run db:seed`: idempotent seed of the provisional Aceh demo dataset (see src/lib/seed-db.ts).
 * Connects as the least-privilege runtime role (DATABASE_URL), verifies the SHA-256 first.
 */
const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(readFileSync(path.join(root, "data/seed/seed_manifest.json"), "utf8"));
const bytes = readFileSync(path.join(root, "data/seed", manifest.seed_file));

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set (see .env.example).");
    process.exit(1);
  }
  const sql = await connectWithRetry(url);
  try {
    const r = await seedDemoDataset(sql, bytes, manifest);
    console.log(
      `seed ok: dataset ${r.datasetCreated ? "created" : "already present"}, ` +
        `${r.rowsInserted} inserted, ${r.rowsExisting} already existed, revision ${r.revision}, ` +
        `data_event ${r.eventWritten ? "written" : "not written (nothing changed)"}`,
    );
  } catch (e) {
    console.error(e instanceof SeedError ? e.message : `seed failed: ${(e as Error).message}`);
    process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

void main();
