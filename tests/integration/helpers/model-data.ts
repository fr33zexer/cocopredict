import { readFileSync } from "node:fs";
import path from "node:path";
import { verifySeed } from "../../../src/lib/seed-verify";
import { IMPORT_HEADER } from "../../../src/lib/data/import-validate";

const root = path.resolve("data/seed");
const manifest = JSON.parse(readFileSync(path.join(root, "seed_manifest.json"), "utf8"));
const fixture = verifySeed(readFileSync(path.join(root, manifest.seed_file)), manifest);
if (!fixture.ok) throw new Error("Invalid seed checksum or values");

export const unit = "kg/year as reported";
export const modelCsv = [IMPORT_HEADER.join(","), ...fixture.rows.map(row => [
  "test-" + row.respondentId, "annual-as-reported", row.treeAgeYears, row.areaHaAsReported,
  row.productionKgPerYearAsReported, unit, "ha", "test-" + row.respondentId, "",
].join(","))].join("\n");
