import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseCsv } from "@/lib/data/csv";

/**
 * Reads the provenance records shipped with the repository (data/provenance). They describe how the
 * Aceh candidate was cleaned and what each column means. Only metadata is read: no observation
 * values and no raw source tables. Rows that belong to the separate Riau reference are not shown here.
 */

export type CleaningStep = { step: number; operation: string; rowsIn: number; rowsOut: number; valuesChanged: number; decision: string };
export type VariableDef = { column: string; role: string; unit: string; source: string; meaning: string };

async function readCsv(file: string): Promise<Array<Record<string, string>>> {
  const text = await readFile(path.join(process.cwd(), "data", "provenance", file), "utf8");
  const parsed = parseCsv(text.replace(/^\ufeff/, ""));
  if (!parsed.ok) throw new Error(`${file}: ${parsed.message}`);
  const [head, ...rows] = parsed.rows;
  if (!head) return [];
  return rows.map((r) => Object.fromEntries(head.cells.map((h, i) => [h, r.cells[i] ?? ""])));
}

export async function loadAcehCleaningSteps(): Promise<CleaningStep[]> {
  const rows = await readCsv("cleaning_log.csv");
  return rows
    .filter((r) => r.candidate === "Aceh" || r.candidate === "Keduanya")
    .map((r) => ({
      step: Number(r.step),
      operation: r.operation ?? "",
      rowsIn: Number(r.rows_in),
      rowsOut: Number(r.rows_out),
      valuesChanged: Number(r.values_changed),
      decision: r.decision ?? "",
    }));
}

const ACEH_COLUMNS = new Set([
  "respondent_id",
  "tree_age_years",
  "area_ha_as_reported",
  "production_kg_per_year_as_reported",
  "implied_kg_per_ha_year",
]);

export async function loadAcehVariableDefs(): Promise<VariableDef[]> {
  const rows = await readCsv("data_dictionary.csv");
  return rows
    .filter((r) => ACEH_COLUMNS.has(r.column ?? ""))
    .map((r) => ({ column: r.column!, role: r.role ?? "", unit: r.unit ?? "", source: r.source ?? "", meaning: r.meaning ?? "" }));
}
