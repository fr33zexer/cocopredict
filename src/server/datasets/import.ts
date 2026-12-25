import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getSql, read } from "../db/client";
import { requireAdmin } from "../auth/viewer";
import { HttpError } from "../http/errors";
import {
  MAX_IMPORT_BYTES,
  validateImport,
  type ExistingObservation,
  type ImportReport,
  type RowReport,
} from "@/lib/data/import-validate";
import { bumpRevision, expectedRevisionSchema, lockDataset, notFound, requireUserDataset, UUID_RE, writeEvent, type Tx } from "./internal";

/**
 * CSV import. Two entry points that share one validator:
 *  - previewImport: read-only. Selects, validates, returns a report. Never writes.
 *  - commitImport: re-validates on the server inside one transaction that also locks the dataset,
 *    checks expectedRevision, inserts the whole batch, bumps the revision and writes the audit event.
 *    Any invalid row means nothing is saved.
 */

export type PublicRowReport = Omit<RowReport, "row">;
export type PublicImportReport = Omit<ImportReport, "rows"> & { rows: PublicRowReport[] };

const toPublic = (r: ImportReport): PublicImportReport => ({
  ...r,
  // Build a copy without the internal `row` payload (what a commit would insert).
  rows: r.rows.map((x) => ({
    line: x.line,
    observationCode: x.observationCode,
    valid: x.valid,
    errors: x.errors,
    warnings: x.warnings,
    values: x.values,
  })),
});

/** Size is checked on the raw bytes BEFORE any decoding or parsing. */
function decodeUpload(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new HttpError(413, "FILE_TOO_LARGE", `Berkas melebihi batas ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new HttpError(422, "BAD_ENCODING", "Berkas harus berupa teks UTF-8.");
  }
}

type DefRow = { id: string; mode: "demo" | "user_actual"; revision: number; production_unit: string; area_unit: string; period_key: string; archived_at: Date | null };

async function loadExisting(tx: Pick<Tx, "unsafe">, datasetId: string): Promise<ExistingObservation[]> {
  const rows = await tx.unsafe<
    { observation_code: string; period_key: string; tree_age_years: string; area_ha: string; production: string; row_status: ExistingObservation["rowStatus"] }[]
  >(
    `select observation_code, period_key, tree_age_years::text as tree_age_years, area_ha::text as area_ha,
            production::text as production, row_status
     from app.observations where dataset_id = $1::uuid`,
    [datasetId],
  );
  return rows.map((r) => ({
    observationCode: r.observation_code,
    periodKey: r.period_key,
    treeAgeYears: r.tree_age_years,
    areaHa: r.area_ha,
    production: r.production,
    rowStatus: r.row_status,
  }));
}

export type PreviewResult = { datasetId: string; datasetRevision: number; fileSha256: string; report: PublicImportReport };

/** Admin only. Performs SELECTs only. */
export async function previewImport(datasetId: string, bytes: Uint8Array): Promise<PreviewResult> {
  await requireAdmin(); // must stay the first statement
  const csv = decodeUpload(bytes);
  if (!UUID_RE.test(datasetId)) throw notFound();
  const [d] = await read((sql) => sql<DefRow[]>`
    select id, mode, revision, production_unit, area_unit, period_key, archived_at
    from app.datasets where id = ${datasetId}::uuid`);
  if (!d) throw notFound();
  if (d.archived_at) throw new HttpError(409, "DATASET_ARCHIVED", "Dataset sudah diarsipkan dan tidak bisa diubah.");
  requireUserDataset({ ...d, archived_at: null });
  const existing = await read((sql) => loadExisting(sql, d.id));
  const report = validateImport({
    csv,
    dataset: { productionUnit: d.production_unit, areaUnit: d.area_unit, periodKey: d.period_key },
    existing,
  });
  return {
    datasetId: d.id,
    datasetRevision: d.revision,
    fileSha256: createHash("sha256").update(bytes).digest("hex"),
    report: toPublic(report),
  };
}

export const commitSchema = z.object({ expectedRevision: expectedRevisionSchema });

export type CommitResult = { datasetId: string; datasetRevision: number; inserted: number; warningRows: number; fileSha256: string };

/** Admin only. All rows or nothing. */
export async function commitImport(datasetId: string, bytes: Uint8Array, input: z.input<typeof commitSchema>): Promise<CommitResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const { expectedRevision } = commitSchema.parse(input);
  const csv = decodeUpload(bytes);
  const fileSha256 = createHash("sha256").update(bytes).digest("hex");
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, expectedRevision);
    requireUserDataset(d);
    // Re-validated against the rows as they are NOW, under the dataset lock.
    const existing = await loadExisting(tx, d.id);
    const report = validateImport({
      csv,
      dataset: { productionUnit: d.production_unit, areaUnit: d.area_unit, periodKey: d.period_key },
      existing,
    });
    if (!report.canCommit) {
      throw new HttpError(422, "IMPORT_INVALID", "Impor ditolak. Tidak ada data yang disimpan.", toPublic(report));
    }
    const rows = report.rows.map((r) => r.row!);
    const params: unknown[] = [d.id];
    const tuples = rows.map((r) => {
      const base = params.length;
      params.push(r.observationCode, r.periodKey, r.treeAgeYears, r.areaHa, r.production, r.sourceLocator, r.notes);
      return `($1::uuid, $${base + 1}, $${base + 2}, $${base + 3}::numeric, $${base + 4}::numeric, $${base + 5}::numeric, 'user_actual', $${base + 6}, $${base + 7})`;
    });
    await tx.unsafe(
      `insert into app.observations
         (dataset_id, observation_code, period_key, tree_age_years, area_ha, production, origin, source_locator, notes)
       values ${tuples.join(",")}`,
      params as never[],
    );
    const revision = await bumpRevision(tx, d.id);
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "import",
      summary: {
        file_sha256: fileSha256,
        file_bytes: bytes.byteLength,
        rows_imported: rows.length,
        rows_with_warnings: report.warningRows,
        observation_codes: rows.map((r) => r.observationCode),
      },
    });
    return { datasetId: d.id, datasetRevision: revision, inserted: rows.length, warningRows: report.warningRows, fileSha256 };
  });
}
