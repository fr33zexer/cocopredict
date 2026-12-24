import "server-only";
import { z } from "zod";
import { getSql } from "../db/client";
import { requireAdmin, type Viewer } from "../auth/viewer";
import { HttpError } from "../http/errors";
import { resolveDataset, type DatasetRef } from "./service";
import {
  bumpRevision,
  CODE_RE,
  countIncluded,
  expectedRevisionSchema,
  lockDataset,
  nonNegativeDecimal,
  notFound,
  optionalText,
  positiveDecimal,
  reasonText,
  requireUserDataset,
  UUID_RE,
  writeEvent,
  type Tx,
} from "./internal";
import { MAX_ACTIVE_OBSERVATIONS } from "@/lib/data/import-validate";

/**
 * Observation DAL. Source values are text (exact numeric representation from Postgres) so
 * nothing is rounded between the database and the screen.
 */

export type RowStatus = "included" | "excluded" | "archived";

export type ObservationDTO = {
  id: string;
  datasetId: string;
  observationCode: string;
  periodKey: string;
  treeAgeYears: string;
  areaHa: string;
  production: string;
  origin: "seed_actual" | "user_actual";
  sourceLocator: string | null;
  notes: string | null;
  rowStatus: RowStatus;
  exclusionReason: string | null;
  createdAt: string;
  updatedAt: string;
};

type ObsRow = {
  id: string;
  dataset_id: string;
  observation_code: string;
  period_key: string;
  tree_age_years: string;
  area_ha: string;
  production: string;
  origin: ObservationDTO["origin"];
  source_locator: string | null;
  notes: string | null;
  row_status: RowStatus;
  exclusion_reason: string | null;
  created_at: Date;
  updated_at: Date;
};

export const OBS_COLUMNS = `id, dataset_id, observation_code, period_key, tree_age_years::text as tree_age_years,
  area_ha::text as area_ha, production::text as production, origin, source_locator, notes,
  row_status, exclusion_reason, created_at, updated_at`;

export function toObservation(r: ObsRow): ObservationDTO {
  return {
    id: r.id,
    datasetId: r.dataset_id,
    observationCode: r.observation_code,
    periodKey: r.period_key,
    treeAgeYears: r.tree_age_years,
    areaHa: r.area_ha,
    production: r.production,
    origin: r.origin,
    sourceLocator: r.source_locator,
    notes: r.notes,
    rowStatus: r.row_status,
    exclusionReason: r.exclusion_reason,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

// Qualified with the table in the query: the select list aliases the numeric columns as text, and a bare
// ORDER BY name would resolve to that alias and sort "1000" before "9".
export const SORTS = {
  code: "observation_code",
  age: "tree_age_years",
  area: "area_ha",
  production: "production",
} as const;

export const listQuerySchema = z.object({
  status: z.enum(["all", "included", "excluded", "archived"]).default("all"),
  q: z.string().trim().max(64).optional(),
  sort: z.enum(["code", "age", "area", "production"]).default("code"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type ListQuery = z.input<typeof listQuerySchema>;

export type ObservationPage = { items: ObservationDTO[]; total: number; limit: number; offset: number };

/** Null when the dataset does not exist or the viewer may not see it (private data stays hidden). */
export async function listObservations(viewer: Viewer, ref: DatasetRef, query: ListQuery = {}): Promise<ObservationPage | null> {
  const dataset = await resolveDataset(viewer, ref);
  if (!dataset) return null;
  const f = listQuerySchema.parse(query);
  const where = ["dataset_id = $1::uuid"];
  const params: unknown[] = [dataset.id];
  if (f.status !== "all") {
    params.push(f.status);
    where.push(`row_status = $${params.length}`);
  }
  if (f.q) {
    params.push(`%${f.q.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`observation_code ilike $${params.length}`);
  }
  const sql = getSql();
  const clause = where.join(" and ");
  // Sort column and direction come from a closed whitelist; the code tiebreaker keeps pages stable.
  // The total comes from a window count in the same query; it is only missing when the page is past the end.
  const items = await sql.unsafe<(ObsRow & { total: number })[]>(
    `select ${OBS_COLUMNS}, (count(*) over())::int as total from app.observations where ${clause}
     order by app.observations.${SORTS[f.sort]} ${f.dir === "desc" ? "desc" : "asc"}, app.observations.observation_code asc
     limit ${f.limit} offset ${f.offset}`,
    params as never[],
  );
  let total = items[0]?.total;
  if (total === undefined) {
    const [c] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from app.observations where ${clause}`, params as never[]);
    total = c!.n;
  }
  return { items: items.map(toObservation), total, limit: f.limit, offset: f.offset };
}

// ---------------------------------------------------------------------------
// Mutations (admin only)
// ---------------------------------------------------------------------------

export type MutationResult = { observation: ObservationDTO; datasetRevision: number; warnings: string[] };

const manualFields = {
  treeAgeYears: positiveDecimal,
  areaHa: positiveDecimal,
  production: nonNegativeDecimal,
  sourceLocator: optionalText(240),
  notes: optionalText(500),
};

export const addObservationSchema = z
  .object({
    expectedRevision: expectedRevisionSchema,
    observationCode: z.string().trim().regex(CODE_RE, "observationCode: huruf, angka, titik, garis bawah, tanda hubung (maks 64)"),
    periodKey: z.string().trim().optional(),
    ...manualFields,
  })
  .strict();

async function capCheck(tx: Tx, datasetId: string, adding: number) {
  const active = await countIncluded(tx, datasetId);
  if (active + adding > MAX_ACTIVE_OBSERVATIONS) {
    throw new HttpError(422, "CAP_EXCEEDED", `Maksimal ${MAX_ACTIVE_OBSERVATIONS} observasi aktif per dataset (saat ini ${active}).`);
  }
}

async function valueWarnings(tx: Tx, datasetId: string, selfId: string | null, v: { age: string; area: string; prod: string }) {
  const warnings: string[] = [];
  if (Number(v.prod) === 0) warnings.push("ZERO_PRODUCTION");
  const twins = await tx<{ observation_code: string }[]>`
    select observation_code from app.observations
    where dataset_id = ${datasetId}::uuid and row_status <> 'archived'
      and tree_age_years = ${v.age}::numeric and area_ha = ${v.area}::numeric and production = ${v.prod}::numeric
      and (${selfId}::uuid is null or id <> ${selfId}::uuid)
    limit 1`;
  if (twins[0]) warnings.push(`IDENTICAL_VALUES:${twins[0].observation_code}`);
  return warnings;
}

/** Admin only, user datasets only. Adds one actual observation; raises the revision. */
export async function addObservation(datasetId: string, input: z.input<typeof addObservationSchema>): Promise<MutationResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = addObservationSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    requireUserDataset(d);
    const period = data.periodKey && data.periodKey !== "" ? data.periodKey : d.period_key;
    if (period !== d.period_key) {
      throw new HttpError(422, "PERIOD_MISMATCH", `Periode "${period}" tidak sama dengan periode dataset "${d.period_key}".`);
    }
    await capCheck(tx, d.id, 1);
    let row: ObsRow;
    try {
      const inserted = await tx<ObsRow[]>`
        insert into app.observations
          (dataset_id, observation_code, period_key, tree_age_years, area_ha, production, origin, source_locator, notes)
        values (${d.id}::uuid, ${data.observationCode}, ${period}, ${data.treeAgeYears}::numeric, ${data.areaHa}::numeric,
                ${data.production}::numeric, 'user_actual', ${data.sourceLocator ?? null}, ${data.notes ?? null})
        returning id, dataset_id, observation_code, period_key, tree_age_years::text as tree_age_years,
                  area_ha::text as area_ha, production::text as production, origin, source_locator, notes,
                  row_status, exclusion_reason, created_at, updated_at`;
      row = inserted[0]!;
    } catch (e) {
      if ((e as { code?: string }).code === "23505") {
        throw new HttpError(409, "DUPLICATE_ID", `ID "${data.observationCode}" pada periode "${period}" sudah ada di dataset.`);
      }
      throw e;
    }
    const revision = await bumpRevision(tx, d.id);
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "manual_create",
      summary: {
        observation_id: row.id,
        observation_code: row.observation_code,
        values: { tree_age_years: row.tree_age_years, area_ha: row.area_ha, production: row.production },
      },
    });
    const warnings = await valueWarnings(tx, d.id, row.id, { age: row.tree_age_years, area: row.area_ha, prod: row.production });
    return { observation: toObservation(row), datasetRevision: revision, warnings };
  });
}

/** Loads one observation that belongs to THIS dataset (cross-dataset ids are 404) and locks it. */
async function lockObservation(tx: Tx, datasetId: string, obsId: string): Promise<ObsRow> {
  if (!UUID_RE.test(obsId)) throw notFound();
  const [o] = await tx.unsafe<ObsRow[]>(
    `select ${OBS_COLUMNS} from app.observations where id = $1::uuid and dataset_id = $2::uuid for update`,
    [obsId, datasetId],
  );
  if (!o) throw notFound();
  return o;
}

const same = (a: string, b: string) => Number(a) === Number(b);

export const editObservationSchema = z
  .object({
    expectedRevision: expectedRevisionSchema,
    treeAgeYears: manualFields.treeAgeYears.optional(),
    areaHa: manualFields.areaHa.optional(),
    production: manualFields.production.optional(),
    sourceLocator: manualFields.sourceLocator,
    notes: manualFields.notes,
  })
  .strict()
  .refine((v) => Object.keys(v).some((k) => k !== "expectedRevision" && (v as Record<string, unknown>)[k] !== undefined), {
    message: "Tidak ada field yang diubah.",
  });

/**
 * Admin only, user datasets only. Editing an included row's numbers changes the working set
 * (revision + 1). Editing notes or a source locator, or a row that is not included, does not.
 */
export async function editObservation(datasetId: string, obsId: string, input: z.input<typeof editObservationSchema>): Promise<MutationResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = editObservationSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    requireUserDataset(d);
    const o = await lockObservation(tx, d.id, obsId);
    if (o.row_status === "archived") throw new HttpError(409, "OBSERVATION_ARCHIVED", "Observasi yang diarsipkan tidak dapat diedit.");

    const next = {
      age: data.treeAgeYears ?? o.tree_age_years,
      area: data.areaHa ?? o.area_ha,
      prod: data.production ?? o.production,
      loc: data.sourceLocator === undefined ? o.source_locator : data.sourceLocator || null,
      notes: data.notes === undefined ? o.notes : data.notes || null,
    };
    const numbersChanged = !same(next.age, o.tree_age_years) || !same(next.area, o.area_ha) || !same(next.prod, o.production);
    const metaChanged = next.loc !== o.source_locator || next.notes !== o.notes;
    if (!numbersChanged && !metaChanged) throw new HttpError(422, "NO_CHANGES", "Nilai baru sama dengan nilai tersimpan.");

    const [row] = await tx.unsafe<ObsRow[]>(
      `update app.observations set tree_age_years = $3::numeric, area_ha = $4::numeric, production = $5::numeric,
              source_locator = $6, notes = $7
       where id = $1::uuid and dataset_id = $2::uuid returning ${OBS_COLUMNS}`,
      [o.id, d.id, next.age, next.area, next.prod, next.loc, next.notes] as never[],
    );
    const affectsWorkingSet = numbersChanged && o.row_status === "included";
    const revision = affectsWorkingSet ? await bumpRevision(tx, d.id) : d.revision;
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "edit",
      summary: {
        observation_id: o.id,
        observation_code: o.observation_code,
        row_status: o.row_status,
        before: { tree_age_years: o.tree_age_years, area_ha: o.area_ha, production: o.production, source_locator: o.source_locator, notes: o.notes },
        after: { tree_age_years: row!.tree_age_years, area_ha: row!.area_ha, production: row!.production, source_locator: row!.source_locator, notes: row!.notes },
        working_set_changed: affectsWorkingSet,
      },
    });
    const warnings = await valueWarnings(tx, d.id, o.id, { age: row!.tree_age_years, area: row!.area_ha, prod: row!.production });
    return { observation: toObservation(row!), datasetRevision: revision, warnings };
  });
}

export const archiveObservationSchema = z.object({ expectedRevision: expectedRevisionSchema, reason: optionalText(500) });

/** Admin only, user datasets only. Soft archive (row kept, never deleted). */
export async function archiveObservation(datasetId: string, obsId: string, input: z.input<typeof archiveObservationSchema>): Promise<MutationResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = archiveObservationSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    requireUserDataset(d);
    const o = await lockObservation(tx, d.id, obsId);
    if (o.row_status === "archived") throw new HttpError(409, "ALREADY_ARCHIVED", "Observasi sudah diarsipkan.");
    const [row] = await tx.unsafe<ObsRow[]>(
      `update app.observations set row_status = 'archived', exclusion_reason = null
       where id = $1::uuid and dataset_id = $2::uuid returning ${OBS_COLUMNS}`,
      [o.id, d.id],
    );
    const affectsWorkingSet = o.row_status === "included";
    const revision = affectsWorkingSet ? await bumpRevision(tx, d.id) : d.revision;
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "archive",
      reason: data.reason || null,
      summary: { observation_id: o.id, observation_code: o.observation_code, previous_status: o.row_status, working_set_changed: affectsWorkingSet },
    });
    return { observation: toObservation(row!), datasetRevision: revision, warnings: [] };
  });
}

export const exclusionSchema = z.object({ expectedRevision: expectedRevisionSchema, reason: reasonText });

/**
 * Admin only. Works on demo AND user datasets (the only change allowed on seed rows). The source
 * values stay untouched; only the working-set status and the reason change. Revision + 1.
 */
export async function excludeObservation(datasetId: string, obsId: string, input: z.input<typeof exclusionSchema>): Promise<MutationResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = exclusionSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    const o = await lockObservation(tx, d.id, obsId);
    if (o.row_status !== "included") {
      throw new HttpError(409, "INVALID_TRANSITION", `Hanya observasi berstatus included yang dapat dieksklusi (status saat ini: ${o.row_status}).`);
    }
    const [row] = await tx.unsafe<ObsRow[]>(
      `update app.observations set row_status = 'excluded', exclusion_reason = $3
       where id = $1::uuid and dataset_id = $2::uuid returning ${OBS_COLUMNS}`,
      [o.id, d.id, data.reason],
    );
    const revision = await bumpRevision(tx, d.id);
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "exclude",
      reason: data.reason,
      summary: { observation_id: o.id, observation_code: o.observation_code, previous_status: "included", working_set_changed: true },
    });
    return { observation: toObservation(row!), datasetRevision: revision, warnings: [] };
  });
}

export async function restoreObservation(datasetId: string, obsId: string, input: z.input<typeof exclusionSchema>): Promise<MutationResult> {
  const admin = await requireAdmin(); // must stay the first statement
  const data = exclusionSchema.parse(input);
  const sql = getSql();
  return sql.begin(async (tx) => {
    const d = await lockDataset(tx, datasetId, data.expectedRevision);
    const o = await lockObservation(tx, d.id, obsId);
    if (o.row_status !== "excluded") {
      throw new HttpError(409, "INVALID_TRANSITION", `Hanya observasi berstatus excluded yang dapat dipulihkan (status saat ini: ${o.row_status}).`);
    }
    await capCheck(tx, d.id, 1);
    const [row] = await tx.unsafe<ObsRow[]>(
      `update app.observations set row_status = 'included', exclusion_reason = null
       where id = $1::uuid and dataset_id = $2::uuid returning ${OBS_COLUMNS}`,
      [o.id, d.id],
    );
    const revision = await bumpRevision(tx, d.id);
    await writeEvent(tx, {
      datasetId: d.id,
      actorId: admin.id,
      revision,
      type: "restore",
      reason: data.reason,
      summary: {
        observation_id: o.id,
        observation_code: o.observation_code,
        previous_status: "excluded",
        previous_exclusion_reason: o.exclusion_reason,
        working_set_changed: true,
      },
    });
    return { observation: toObservation(row!), datasetRevision: revision, warnings: [] };
  });
}
