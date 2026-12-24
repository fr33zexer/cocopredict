import { readFileSync } from "node:fs";
import path from "node:path";
import {
  compareReferenceToSeed,
  verifySeed,
  type SeedManifest,
} from "../src/lib/seed-verify";

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  readFileSync(path.join(root, "data/seed/seed_manifest.json"), "utf8"),
) as SeedManifest;
const bytes = readFileSync(path.join(root, "data/seed", manifest.seed_file));

const result = verifySeed(bytes, manifest);
const refCsv = readFileSync(path.join(root, "data/reference/pilot_loocv_predictions.csv"), "utf8");
const refErrors = compareReferenceToSeed(result.rows, refCsv);

console.log(`seed file     : ${manifest.seed_file}`);
console.log(`sha256 (file) : ${result.sha256}`);
console.log(`sha256 (mani) : ${manifest.sha256}`);
console.log(`rows          : ${result.rows.length} (manifest ${manifest.row_count})`);
console.log(`reference ids : ${refErrors.length === 0 ? "match seed (ids + actual)" : "MISMATCH"}`);

const errors = [...result.errors, ...refErrors];
if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR: ${e}`);
  process.exit(1);
}
console.log("data:verify OK");
