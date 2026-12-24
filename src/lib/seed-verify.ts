import { createHash } from "node:crypto";

/**
 * Pure verification of the provisional Aceh seed. No I/O, no DB, no server-only
 * import, so it is usable from Vitest and from `scripts/verify-data.ts`.
 * It never rewrites or normalizes values: it only reports.
 */

export const SEED_HEADER = [
  "respondent_id",
  "tree_age_years",
  "area_ha_as_reported",
  "production_kg_per_year_as_reported",
] as const;

export type SeedManifest = {
  seed_file: string;
  sha256: string;
  row_count: number;
};

export type SeedRow = {
  respondentId: string;
  treeAgeYears: string; // kept as the original text so no precision is lost
  areaHaAsReported: string;
  productionKgPerYearAsReported: string;
};

export type VerifyResult = {
  ok: boolean;
  sha256: string;
  errors: string[];
  rows: SeedRow[];
};

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function parseSeedCsv(text: string): { header: string[]; rows: string[][] } {
  if (text.includes('"')) {
    throw new Error("Seed CSV must not contain quoted fields.");
  }
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const [headerLine, ...body] = lines;
  if (headerLine === undefined) throw new Error("Seed CSV is empty.");
  return {
    header: headerLine.split(","),
    rows: body.map((l) => l.split(",")),
  };
}

const POSITIVE_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function verifySeed(bytes: Uint8Array, manifest: SeedManifest): VerifyResult {
  const errors: string[] = [];
  const sha256 = sha256Hex(bytes);
  if (sha256 !== manifest.sha256) {
    errors.push(`SHA-256 mismatch: file=${sha256} manifest=${manifest.sha256}`);
  }

  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (text.includes("\r")) errors.push("Seed contains CR characters (line-ending conversion).");
  if (text.charCodeAt(0) === 0xfeff) errors.push("Seed starts with a BOM.");

  let parsed: { header: string[]; rows: string[][] };
  try {
    parsed = parseSeedCsv(text);
  } catch (e) {
    errors.push((e as Error).message);
    return { ok: false, sha256, errors, rows: [] };
  }

  if (parsed.header.join(",") !== SEED_HEADER.join(",")) {
    errors.push(`Unexpected header: ${parsed.header.join(",")}`);
  }
  if (parsed.rows.length !== manifest.row_count) {
    errors.push(`Row count ${parsed.rows.length} != manifest ${manifest.row_count}`);
  }

  const seen = new Set<string>();
  const rows: SeedRow[] = [];
  parsed.rows.forEach((cols, i) => {
    const line = i + 2;
    if (cols.length !== SEED_HEADER.length) {
      errors.push(`Line ${line}: expected ${SEED_HEADER.length} columns, got ${cols.length}`);
      return;
    }
    const [id, age, area, prod] = cols as [string, string, string, string];
    if (!/^ACEH-\d{3}$/.test(id)) errors.push(`Line ${line}: bad respondent_id '${id}'`);
    if (seen.has(id)) errors.push(`Line ${line}: duplicate respondent_id '${id}'`);
    seen.add(id);
    for (const [name, value] of [
      ["tree_age_years", age],
      ["area_ha_as_reported", area],
      ["production_kg_per_year_as_reported", prod],
    ] as const) {
      if (!POSITIVE_DECIMAL.test(value) || !Number.isFinite(Number(value)) || Number(value) <= 0) {
        errors.push(`Line ${line}: ${name} must be a finite number > 0, got '${value}'`);
      }
    }
    rows.push({
      respondentId: id,
      treeAgeYears: age,
      areaHaAsReported: area,
      productionKgPerYearAsReported: prod,
    });
  });

  return { ok: errors.length === 0, sha256, errors, rows };
}

/**
 * Cross-check: the pilot per-fold file (Aceh/all_rows) must list the same IDs
 * and actual production values as the seed. Comparison only, never an input to
 * any model.
 */
export function compareReferenceToSeed(seedRows: SeedRow[], predictionsCsv: string): string[] {
  const errors: string[] = [];
  const lines = predictionsCsv.split("\n").filter((l) => l.length > 0);
  const header = lines[0]?.split(",") ?? [];
  const idx = (name: string) => header.indexOf(name);
  const ci = idx("candidate");
  const si = idx("scenario");
  const ri = idx("respondent_id");
  const ai = idx("actual");
  if ([ci, si, ri, ai].some((v) => v < 0)) {
    return ["Reference predictions file has an unexpected header."];
  }
  const ref = lines
    .slice(1)
    .map((l) => l.split(","))
    .filter((c) => c[ci] === "Aceh" && c[si] === "all_rows");
  if (ref.length !== seedRows.length) {
    errors.push(`Reference has ${ref.length} Aceh/all_rows rows, seed has ${seedRows.length}`);
  }
  seedRows.forEach((s, i) => {
    const r = ref[i];
    if (!r) return;
    if (r[ri] !== s.respondentId) errors.push(`Reference row ${i + 1}: id ${r[ri]} != ${s.respondentId}`);
    if (Number(r[ai]) !== Number(s.productionKgPerYearAsReported)) {
      errors.push(`Reference row ${i + 1}: actual ${r[ai]} != ${s.productionKgPerYearAsReported}`);
    }
  });
  return errors;
}
