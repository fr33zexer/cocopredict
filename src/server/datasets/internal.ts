import "server-only";
import type postgres from "postgres";
import { z } from "zod";
import { HttpError } from "../http/errors";

/** Shared building blocks of the dataset DAL. Not an entry point: services import from here. */

export type Tx = postgres.TransactionSql<Record<string, never>>;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const PERIOD_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

export const notFound = () => new HttpError(404, "NOT_FOUND", "Data tidak ditemukan.");

export const expectedRevisionSchema = z
  .number({ error: "Nomor revisi data tidak terbaca. Muat ulang halaman." })
  .int("Nomor revisi data tidak terbaca. Muat ulang halaman.")
  .min(1, "expectedRevision minimal 1.");

/**
 * Accepts a plain decimal string (preferred, keeps source precision) or a finite JSON number.
 * Output is always the decimal text; nothing is rounded or converted.
 */
function decimalText(rule: "positive" | "nonnegative") {
  return z
    .union([z.string(), z.number()])
    .transform((v, ctx) => {
      const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
      if (s.includes(",")) {
        ctx.addIssue({ code: "custom", message: "Gunakan titik sebagai pemisah desimal." });
        return z.NEVER;
      }
      // Strings must be plain decimals. A JSON number may stringify with an exponent (1e-7).
      const okFormat = DECIMAL_RE.test(s) || (typeof v === "number" && /^-?\d+(\.\d+)?e[+-]?\d+$/i.test(s));
      if (!okFormat) {
        ctx.addIssue({ code: "custom", message: "Harus berupa angka." });
        return z.NEVER;
      }
      const n = Number(s);
      if (!Number.isFinite(n) || s.length > 40) {
        ctx.addIssue({ code: "custom", message: "Harus berupa angka." });
        return z.NEVER;
      }
      if (rule === "positive" && n <= 0) {
        ctx.addIssue({ code: "custom", message: "Harus lebih besar dari 0." });
        return z.NEVER;
      }
      if (rule === "nonnegative" && n < 0) {
        ctx.addIssue({ code: "custom", message: "Tidak boleh negatif." });
        return z.NEVER;
      }
      return s;
    });
}
export const positiveDecimal = decimalText("positive");
export const nonNegativeDecimal = decimalText("nonnegative");

export const optionalText = (max: number) => z.string().trim().max(max).optional();
export const reasonText = z.string().trim().min(1, "Alasan wajib diisi.").max(500);

export type LockedDataset = {
  id: string;
  mode: "demo" | "user_actual";
  revision: number;
  production_unit: string;
  area_unit: string;
  period_key: string;
  archived_at: Date | null;
};

/**
 * Locks the dataset row (serializes concurrent mutations) and enforces optimistic concurrency.
 * Must be called inside the transaction that performs the mutation.
 */
export async function lockDataset(tx: Tx, datasetId: string, expectedRevision: number): Promise<LockedDataset> {
  if (!UUID_RE.test(datasetId)) throw notFound();
  const [d] = await tx<LockedDataset[]>`
    select id, mode, revision, production_unit, area_unit, period_key, archived_at
    from app.datasets where id = ${datasetId}::uuid for update`;
  if (!d) throw notFound();
  if (d.revision !== expectedRevision) {
    throw new HttpError(
      409,
      "REVISION_CONFLICT",
      `Data sudah berubah sejak halaman ini dibuka (revisi saat ini ${d.revision}, yang kamu lihat ${expectedRevision}). Muat ulang halaman lalu coba lagi.`,
    );
  }
  if (d.archived_at) throw new HttpError(409, "DATASET_ARCHIVED", "Dataset sudah diarsipkan dan tidak bisa diubah.");
  return d;
}

export function requireUserDataset(d: LockedDataset): void {
  if (d.mode === "demo") {
    throw new HttpError(
      422,
      "DEMO_READONLY",
      "Di data contoh, baris hanya bisa dikecualikan atau dipulihkan. Nilai aslinya tidak bisa diubah.",
    );
  }
}

export async function bumpRevision(tx: Tx, datasetId: string): Promise<number> {
  const [r] = await tx<{ revision: number }[]>`
    update app.datasets set revision = revision + 1 where id = ${datasetId}::uuid returning revision`;
  return r!.revision;
}

export async function writeEvent(
  tx: Tx,
  e: {
    datasetId: string;
    actorId: string;
    revision: number;
    type: "import" | "manual_create" | "edit" | "exclude" | "restore" | "archive" | "metadata_change";
    reason?: string | null;
    summary: Record<string, unknown>;
  },
): Promise<void> {
  await tx`
    insert into app.data_events (dataset_id, actor_id, revision, event_type, reason, change_summary_json)
    values (${e.datasetId}::uuid, ${e.actorId}::uuid, ${e.revision}, ${e.type}, ${e.reason ?? null},
            ${tx.json(e.summary as Parameters<typeof tx.json>[0])})`;
}

export async function countIncluded(tx: Tx, datasetId: string): Promise<number> {
  const [r] = await tx<{ n: number }[]>`
    select count(*)::int as n from app.observations where dataset_id = ${datasetId}::uuid and row_status = 'included'`;
  return r!.n;
}
