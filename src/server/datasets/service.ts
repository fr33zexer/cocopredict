import "server-only";
import { z } from "zod";
import { getSql } from "../db/client";
import { requireAdmin, type Viewer } from "../auth/viewer";
import { HttpError } from "../http/errors";

/**
 * Dataset access layer (DAL). This is the ONLY module that queries app.datasets.
 *  - Reads go through getAccessibleDataset / listAccessibleDatasets, which hide private
 *    datasets from everyone except an admin. A hidden dataset looks exactly like a
 *    missing one (null / 404), so a guessed UUID reveals nothing.
 *  - Writes call requireAdmin() as their first statement.
 * EXEC-01 contains one write path (createPrivateDataset). It exists to put the
 * authorization boundary under test; the dataset lifecycle itself belongs to EXEC-02.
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
  revision: number;
  hasActiveModel: boolean;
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
  revision: number;
  active_model_run_id: string | null;
  created_at: Date;
};

// created_by is intentionally never selected: it would leak the admin's user id to guests.
const COLUMNS = `id, slug, name, description, mode, visibility, quality_state,
  production_unit, area_unit, revision, active_model_run_id, created_at`;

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
    revision: r.revision,
    hasActiveModel: r.active_model_run_id !== null,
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;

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

export const createDatasetSchema = z.object({
  slug: z.string().regex(SLUG_RE, "slug: huruf kecil, angka dan tanda hubung (2-63 karakter)"),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  productionUnit: z.string().trim().min(1).max(60),
  observationLevel: z.string().trim().max(120).optional(),
  periodDefinition: z.string().trim().max(240).optional(),
  ageDefinition: z.string().trim().max(240).optional(),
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
           observation_level, period_definition, age_definition, created_by)
        values
          (${data.slug}, ${data.name}, ${data.description ?? null}, 'user_actual', 'private', 'user_declared',
           ${data.productionUnit}, ${data.observationLevel ?? null}, ${data.periodDefinition ?? null},
           ${data.ageDefinition ?? null}, ${admin.id})
        returning id, slug, name, description, mode, visibility, quality_state, production_unit,
                  area_unit, revision, active_model_run_id, created_at`;
      await tx`
        insert into app.data_events (dataset_id, actor_id, revision, event_type, change_summary_json)
        values (${d!.id}, ${admin.id}, ${d!.revision}, 'dataset_create',
                ${tx.json({ slug: data.slug, visibility: "private" })})`;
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
