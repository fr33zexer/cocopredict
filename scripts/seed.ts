import { readFileSync } from "node:fs";
import path from "node:path";
import { verifySeed, type SeedManifest } from "../src/lib/seed-verify";

/**
 * Entry point for `npm run db:seed`.
 * EXEC-01 only provides the guard: the seed file is verified against the manifest before
 * anything else may happen. Writing the 26 observations to the database (idempotently, with
 * audit event and no overwrite of admin changes) is EXEC-02 work, so this script stops here
 * with a non-zero exit code instead of pretending to seed.
 */
const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(readFileSync(path.join(root, "data/seed/seed_manifest.json"), "utf8")) as SeedManifest;
const result = verifySeed(readFileSync(path.join(root, "data/seed", manifest.seed_file)), manifest);

if (!result.ok) {
  for (const e of result.errors) console.error(`ERROR: ${e}`);
  console.error("Seed verification failed. Nothing was written.");
  process.exit(1);
}

console.log(`Seed file verified (sha256 ${result.sha256.slice(0, 12)}..., ${result.rows.length} rows).`);
console.error("db:seed is not implemented yet: database seeding belongs to EXEC-02. Nothing was written.");
process.exit(2);
