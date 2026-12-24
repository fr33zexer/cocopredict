import "server-only";
import { z } from "zod";
import { getSql } from "../db/client";
import { requireAdmin, type Viewer } from "../auth/viewer";
import { HttpError } from "../http/errors";
import {
  bumpRevision,
  expectedRevisionSchema,
  lockDataset,
  PERIOD_RE,
  reasonText,
  requireUserDataset,
  SLUG_RE,
  UUID_RE,
  writeEvent,
} from "./internal";

/**
 * Dataset access layer (DAL) for app.datasets: reads, create, metadata edit, archive.
 * Observation and import services live next to it and share ./internal.
 *  - Reads go through getAccessibleDataset / listAccessibleDatasets, which hide private
 *    datasets from everyone except an admin. A hidden dataset looks exactly like a
 *    missing one (null / 404), so a guessed UUID reveals nothing.
 *  - Writes call requireAdmin() as their first statement.
 */

export type DatasetSummary = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  mode: "demo" | "user_actual";
  visibility: "public" | "private";
  qualityState: "provisional" | "user_declared";
  productionUnit: string;
  areaUnit: string;
  periodKey: string;
  revision: number;
  hasActiveModel: boolean;
  activeModelRevision: number | null;
  stale: boolean;
  archived: boolean;
  createdAt: string;
};

type Row = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  mode: DatasetSummary["mode"];
  visibility: DatasetSummary["visibility"];
  quality_state: DatasetSummary["qualityState"];
  production_unit: string;
  area_unit: string;
  period_key: string;
  revision: number;
  active_model_run_id: string | null;
  active_revision?: number | null;
  archived_at: Date | null;
  created_at: Date;
};

// created_by is intentionally never selected: it would leak the admin's user id to guests.
const COLUMNS = `id, slug, name, description, mode, visibility, quality_state,
  production_unit, area_unit, period_key, revision, active_model_run_id, archived_at, created_at,
  (select m.dataset_revision from app.model_runs m where m.id = datasets.active_model_run_id) as active_revision`;

function toSummary(r: Row): DatasetSummary {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    mode: r.mode,
    visibility: r.visibility,
    qualityState: r.quality_state,
    productionUnit: r.production_unit,
    areaUnit: r.area_unit,
    periodKey: r.period_key,
    revision: r.revision,
    hasActiveModel: r.active_model_run_id !== null,
    activeModelRevision: r.active_revision ?? null,
    stale: r.active_revision != null && r.revision > r.active_revision,
    archived: r.archived_at !== null,
    createdAt: r.created_at.toISOString(),
  };
}

const isAdminViewer = (v: Viewer) => v.kind === "user" && v.isAdmin;

export async function listAccessibleDatasets(viewer: Viewer): Promise<DatasetSummary[]> {
  const sql = getSql();
  const rows = isAdminViewer(viewer)
    ? await sql.unsafe<Row[]>(`select ${COLUMNS} from app.datasets order by created_at, slug`)
    : await sql.unsafe<Row[]>(
        `select ${COLUMNS} from app.datasets where visibility = 'public' order by created_at, slug`,
      );
  return rows.map(toSummary);
}

/** Returns null when the dataset does not exist OR the viewer may not see it. */
export async function getAccessibleDataset(viewer: Viewer, idOrSlug: string): Promise<DatasetSummary | null> {
  const byId = UUID_RE.test(idOrSlug);
  if (!byId && !SLUG_RE.test(idOrSlug)) return null;
  const sql = getSql();
  const admin = isAdminViewer(viewer);
  const rows = await sql.unsafe<Row[]>(
    `select ${COLUMNS} from app.datasets
     where ${byId ? "id = $1::uuid" : "slug = $1"} ${admin ? "" : "and visibility = 'public'"}
     limit 1`,
    [idOrSlug],
  );
  const row = rows[0];
  return row ? toSummary(row) : null;
}

/**
 * Either an id/slug to look up, or a DatasetSummary that a caller already obtained from
 * getAccessibleDataset / listAccessibleDatasets for the same viewer (saves a round trip per call on
 * a page that reads several views of one dataset). A summary can only be produced by those two
 * functions, so it already passed the visibility check. Route handlers only ever pass strings.
 */
export type DatasetRef = string | DatasetSummary;

export async function resolveDataset(viewer: Viewer, ref: DatasetRef): Promise<DatasetSummary | null> {
  return typeof ref === "string" ? getAccessibleDataset(viewer, ref) : ref;
}

export const createDatasetSchema = z.object({
  slug: z.string().regex(SLUG_RE, "slug: huruf kecil, angka dan tanda hubung (2-63 karakter)"),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  productionUnit: z.string().trim().min(1).max(60),
  observationLevel: z.string().trim().max(120).optional(),
  periodDefinition: z.string().trim().max(240).optional(),
  ageDefinition: z.string().trim().max(240).optional(),
  periodKey: z.string().regex(PERIOD_RE, "periodKey: huruf, angka, titik, garis bawah, tanda hubung (maks 64)").optional(),
});
export type CreateDatasetInput = z.input<typeof createDatasetSchema>;

/** Admin only. Creates an empty PRIVATE user dataset and its audit event in one transaction. */
export async function createPrivateDataset(input: CreateDatasetInput): Promise<DatasetSummary> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = createDatasetSchema.parse(input);
  const sql = getSql();
  try {
    const row = await sql.begin(async (tx) => {
      const [d] = await tx<Row[]>`
        insert into app.datasets
          (slug, name, description, mode, visibility, quality_state, production_unit,
           observation_level, period_definition, age_definition, period_key, created_by)
        values
          (${data.slug}, ${data.name}, ${data.description ?? null}, 'user_actual', 'private', 'user_declared',
           ${data.productionUnit}, ${data.observationLevel ?? null}, ${data.periodDefinition ?? null},
           ${data.ageDefinition ?? null}, ${data.periodKey ?? "annual-as-reported"}, ${admin.id})
        returning id, slug, name, description, mode, visibility, quality_state, production_unit,
                  area_unit, period_key, revision, active_model_run_id, archived_at, created_at`;
      await tx`
        insert into app.data_events (dataset_id, actor_id, revision, event_type, change_summary_json)
        values (${d!.id}, ${admin.id}, ${d!.revision}, 'dataset_create',
                ${tx.json({ slug: data.slug, visibility: "private", period_key: d!.period_key })})`;
      return d!;
    });
    return toSummary(row);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      throw new HttpError(409, "SLUG_TAKEN", "Slug dataset sudah dipakai.");
    }
    throw e;
  }
}

export type DatasetDetail = DatasetSummary & {
  qualityNotes: string | null;
  observationLevel: string | null;
  periodDefinition: string | null;
  ageDefinition: string | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
  sourceLocator: string | null;
  sourceSha256: string | null;
  counts: { included: number; excluded: number; archived: number; total: number };
};

/** Metadata, source citation and row counts. Same visibility rule as getAccessibleDataset (null = 404). */
export async function getDatasetDetail(viewer: Viewer, ref: DatasetRef): Promise<DatasetDetail | null> {
  const summary = await resolveDataset(viewer, ref);
  if (!summary) return null;
  const sql = getSql();
  // One round trip: metadata plus the three row counts.
  const [m] = await sql<
    {
      quality_notes: string | null;
      observation_level: string | null;
      period_definition: string | null;
      age_definition: string | null;
      source_title: string | null;
      source_url: string | null;
      source_locator: string | null;
      source_sha256: string | null;
      included: number;
      excluded: number;
      archived: number;
    }[]
  >`select d.quality_notes, d.observation_level, d.period_definition, d.age_definition,
           d.source_title, d.source_url, d.source_locator, d.source_sha256,
           count(o.id) filter (where o.row_status = 'included')::int as included,
           count(o.id) filter (where o.row_status = 'excluded')::int as excluded,
           count(o.id) filter (where o.row_status = 'archived')::int as archived
    from app.datasets d left join app.observations o on o.dataset_id = d.id
    where d.id = ${summary.id}::uuid
    group by d.id`;
  const c = m!;
  return {
    ...summary,
    qualityNotes: m!.quality_notes,
    observationLevel: m!.observation_level,
    periodDefinition: m!.period_definition,
    ageDefinition: m!.age_definition,
    sourceTitle: m!.source_title,
    sourceUrl: m!.source_url,
    sourceLocator: m!.source_locator,
    sourceSha256: m!.source_sha256,
    counts: { included: c.included, excluded: c.excluded, archived: c.archived, total: c.included + c.excluded + c.archived },
  };
}

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .optional();

export const updateMetadataSchema = z
  .object({
    expectedRevision: expectedRevisionSchema,
    name: z.string().trim().min(1).max(120).optional(),
    description: nullableText(1000),
    qualityNotes: nullableText(1000),
    observationLevel: nullableText(120),
    periodDefinition: nullableText(240),
    ageDefinition: nullableText(240),
    sourceTitle: nullableText(240),
    sourceUrl: z
      .string()
      .trim()
      .max(500)
      .refine((s) => s === "" || /^https?:\/\/[^\s]+$/i.test(s), "sourceUrl harus diawali http:// atau https://")
      .transform((s) => (s === "" ? null : s))
      .optional(),
    sourceLocator: nullableText(240),
    // Definition fields that change what a number means: allowed only while the dataset has no observations.
    productionUnit: z.string().trim().min(1).max(60).optional(),
    areaUnit: z.string().trim().min(1).max(60).optional(),
    periodKey: z.string().regex(PERIOD_RE).optional(),
  })
  .strict();
export type UpdateMetadataInput = z.input<typeof updateMetadataSchema>;

const META_COLUMNS = {
  name: "name",
  description: "description",
  qualityNotes: "quality_notes",
  observationLevel: "observation_level",
  periodDefinition: "period_definition",
  ageDefinition: "age_definition",
  sourceTitle: "source_title",
  sourceUrl: "source_url",
  sourceLocator: "source_locator",
  productionUnit: "production_unit",
  areaUnit: "area_unit",
  periodKey: "period_key",
} as const;
const DEFINITION_KEYS = ["productionUnit", "areaUnit", "periodKey"] as const;

/**
 * Admin only, user datasets only. Metadata edits do not change the working set, so the revision moves
 * only when a definition field (unit or period) changes, which is allowed only on an empty dataset.
 */
export async function updateDatasetMetadata(datasetId: string, input: UpdateMetadataInput): Promise<DatasetSummary> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = updateMetadataSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    requireUserDataset(d);

    const changes = Object.keys(META_COLUMNS).filter((k) => (data as Record<string, unknown>)[k] !== undefined) as Array<
      keyof typeof META_COLUMNS
    >;
    if (changes.length === 0) throw new HttpError(422, "NO_CHANGES", "Tidak ada field yang diubah.");

    const definitionChange = changes.some((k) => (DEFINITION_KEYS as readonly string[]).includes(k));
    if (definitionChange) {
      const [n] = await tx<{ n: number }[]>`
        select count(*)::int as n from app.observations where dataset_id = ${d.id}::uuid`;
      if (n!.n > 0) {
        throw new HttpError(
          409,
          "DEFINITION_LOCKED",
          "Satuan dan periode tidak dapat diubah setelah dataset berisi observasi. Buat dataset baru untuk definisi yang berbeda.",
        );
      }
    }

    const before = await tx.unsafe<Record<string, unknown>[]>(
      `select ${changes.map((k) => META_COLUMNS[k]).join(", ")} from app.datasets where id = $1::uuid`,
      [d.id],
    );
    const sets = changes.map((k, i) => `${META_COLUMNS[k]} = $${i + 2}`).join(", ");
    const values = changes.map((k) => ((data as Record<string, unknown>)[k] as string | null | undefined) ?? null);
    const [row] = await tx.unsafe<Row[]>(
      `update app.datasets set ${sets} where id = $1::uuid returning ${COLUMNS}`,
      [d.id, ...values] as never[],
    );
    const revision = definitionChange ? await bumpRevision(tx, d.id) : d.revision;
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "metadata_change",
      summary: {
        changed: changes.map((k) => ({ field: k, before: before[0]![META_COLUMNS[k]] ?? null, after: (data as Record<string, unknown>)[k] ?? null })),
      },
    });
    return toSummary({ ...row!, revision });
  });
}

export const archiveDatasetSchema = z.object({ expectedRevision: expectedRevisionSchema, reason: reasonText });

/** Admin only, user datasets only. Soft archive: the dataset and its rows stay for the audit trail. */
export async function archiveDataset(datasetId: string, input: z.input<typeof archiveDatasetSchema>): Promise<DatasetSummary> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = archiveDatasetSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    requireUserDataset(d);
    const revision = await bumpRevision(tx, d.id);
    const [row] = await tx<Row[]>`
      update app.datasets set archived_at = now() where id = ${d.id}::uuid
      returning id, slug, name, description, mode, visibility, quality_state, production_unit,
                area_unit, period_key, revision, active_model_run_id, archived_at, created_at`;
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "archive",
      reason: data.reason,
      summary: { scope: "dataset" },
    });
    return toSummary(row!);
  });
}
