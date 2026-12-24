import "server-only";
import { z } from "zod";
import { getSql } from "../db/client";
import type { Viewer } from "../auth/viewer";
import { analyze, type AnalyticsResult } from "@/lib/data/stats";
import { toCsv } from "@/lib/data/csv";
import { IMPORT_HEADER } from "@/lib/data/import-validate";
import { getDatasetDetail, resolveDataset, type DatasetRef, type DatasetSummary } from "./service";

/**
 * Read-only views over a dataset: audit trail, descriptive analytics, CSV export.
 * Every function resolves the dataset through getAccessibleDataset, so a private dataset is
 * invisible (null, mapped to 404) to guests and non-admins on all three paths.
 */

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

export type DataEventDTO = {
  id: string;
  revision: number;
  eventType: string;
  reason: string | null;
  summary: Record<string, unknown>;
  createdAt: string;
};

export const eventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

/** actor_id is never selected: it would reveal the admin's user id to guests of the demo dataset. */
export async function listDataEvents(
  viewer: Viewer,
  ref: DatasetRef,
  query: z.input<typeof eventsQuerySchema> = {},
): Promise<{ items: DataEventDTO[]; total: number; limit: number; offset: number } | null> {
  const dataset = await resolveDataset(viewer, ref);
  if (!dataset) return null;
  const q = eventsQuerySchema.parse(query);
  const sql = getSql();
  const rows = await sql<
    { id: string; revision: number; event_type: string; reason: string | null; change_summary_json: Record<string, unknown>; created_at: Date; total: number }[]
  >`select id, revision, event_type, reason, change_summary_json, created_at, (count(*) over())::int as total
    from app.data_events where dataset_id = ${dataset.id}::uuid
    order by created_at desc, revision desc, id
    limit ${q.limit} offset ${q.offset}`;
  let total = rows[0]?.total;
  if (total === undefined) {
    const [c] = await sql<{ n: number }[]>`select count(*)::int as n from app.data_events where dataset_id = ${dataset.id}::uuid`;
    total = c!.n;
  }
  return {
    items: rows.map((r) => ({
      id: r.id,
      revision: r.revision,
      eventType: r.event_type,
      reason: r.reason,
      summary: r.change_summary_json,
      createdAt: r.created_at.toISOString(),
    })),
    total,
    limit: q.limit,
    offset: q.offset,
  };
}

// ---------------------------------------------------------------------------
// Analytics (included rows only)
// ---------------------------------------------------------------------------

export type DatasetAnalytics = {
  dataset: Pick<DatasetSummary, "id" | "slug" | "name" | "productionUnit" | "areaUnit" | "periodKey" | "revision" | "qualityState">;
  excludedCount: number;
  result: AnalyticsResult;
};

export async function getAnalytics(viewer: Viewer, ref: DatasetRef): Promise<DatasetAnalytics | null> {
  const dataset = await resolveDataset(viewer, ref);
  if (!dataset) return null;
  const sql = getSql();
  // One query: included rows feed the statistics, excluded rows are only counted.
  const rows = await sql<{ id: string; observation_code: string; row_status: string; age: number; area: number; production: number }[]>`
    select id, observation_code, row_status, tree_age_years::float8 as age, area_ha::float8 as area, production::float8 as production
    from app.observations where dataset_id = ${dataset.id}::uuid and row_status in ('included', 'excluded')
    order by observation_code`;
  const included = rows.filter((r) => r.row_status === "included");
  const x = { n: rows.length - included.length };
  const result = analyze(included.map((r) => ({ id: r.id, code: r.observation_code, age: r.age, area: r.area, production: r.production })));
  return {
    dataset: {
      id: dataset.id,
      slug: dataset.slug,
      name: dataset.name,
      productionUnit: dataset.productionUnit,
      areaUnit: dataset.areaUnit,
      periodKey: dataset.periodKey,
      revision: dataset.revision,
      qualityState: dataset.qualityState,
    },
    excludedCount: x.n,
    result,
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportScope = "active" | "all";

const META_HEADER = [
  "row_status",
  "exclusion_reason",
  "origin",
  "created_at",
  "updated_at",
  "dataset_slug",
  "dataset_mode",
  "dataset_revision",
  "quality_state",
  "period_definition",
  "age_definition",
  "observation_level",
  "source_title",
  "source_url",
  "source_locator_dataset",
  "source_sha256",
] as const;

/**
 * `active`: included rows, in the same columns as the import template (re-importable).
 * `all`: every row with status, reason and origin plus the dataset metadata repeated on each row
 * (a CSV has no room for a header block that tools would still parse). Text cells are neutralized
 * against spreadsheet formula injection in toCsv.
 */
export async function exportDataset(
  viewer: Viewer,
  ref: DatasetRef,
  scope: ExportScope,
): Promise<{ filename: string; csv: string } | null> {
  const detail = await getDatasetDetail(viewer, ref);
  if (!detail) return null;
  const sql = getSql();
  const rows = await sql<
    {
      observation_code: string;
      period_key: string;
      tree_age_years: string;
      area_ha: string;
      production: string;
      source_locator: string | null;
      notes: string | null;
      row_status: string;
      exclusion_reason: string | null;
      origin: string;
      created_at: Date;
      updated_at: Date;
    }[]
  >`select observation_code, period_key, tree_age_years::text as tree_age_years, area_ha::text as area_ha,
           production::text as production, source_locator, notes, row_status, exclusion_reason, origin,
           created_at, updated_at
    from app.observations
    where dataset_id = ${detail.id}::uuid and (${scope === "all"} or row_status = 'included')
    order by observation_code, period_key`;

  const base = (r: (typeof rows)[number]) => [
    r.observation_code,
    r.period_key,
    r.tree_age_years,
    r.area_ha,
    r.production,
    detail.productionUnit,
    detail.areaUnit,
    r.source_locator,
    r.notes,
  ];
  const csv =
    scope === "active"
      ? toCsv(IMPORT_HEADER, rows.map(base))
      : toCsv(
          [...IMPORT_HEADER, ...META_HEADER],
          rows.map((r) => [
            ...base(r),
            r.row_status,
            r.exclusion_reason,
            r.origin,
            r.created_at.toISOString(),
            r.updated_at.toISOString(),
            detail.slug,
            detail.mode,
            detail.revision,
            detail.qualityState,
            detail.periodDefinition,
            detail.ageDefinition,
            detail.observationLevel,
            detail.sourceTitle,
            detail.sourceUrl,
            detail.sourceLocator,
            detail.sourceSha256,
          ]),
        );
  return { filename: `${detail.slug}-${scope === "all" ? "semua-data" : "data-aktif"}-rev${detail.revision}.csv`, csv };
}
