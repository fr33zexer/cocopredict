import "server-only";
import { z } from "zod";
import { requireAdmin, type Viewer } from "../auth/viewer";
import { getSql, read } from "../db/client";
import { expectedRevisionSchema, lockDataset, notFound, UUID_RE, type Tx } from "../datasets/internal";
import { getAccessibleDataset } from "../datasets/service";
import { HttpError } from "../http/errors";
import { evaluate, type Evaluation } from "./evaluate";
import { ModelError } from "./ols";
import { snapshotHash, type Snapshot, type SnapshotRow } from "./snapshot";

const revisionInput = z.strictObject({ expectedRevision: expectedRevisionSchema });
const implementation = "qr-loocv-v1";

async function capture(tx: Tx, id: string, revision: number): Promise<Snapshot> {
  const d = await lockDataset(tx, id, revision);
  const [metadata] = await tx<Pick<Snapshot, "observationLevel" | "ageDefinition" | "periodDefinition" | "sourceTitle" | "sourceLocator" | "sourceSha256">[]>`
    select observation_level as "observationLevel", age_definition as "ageDefinition",
           period_definition as "periodDefinition", source_title as "sourceTitle",
           source_locator as "sourceLocator", source_sha256 as "sourceSha256"
    from app.datasets where id = ${id}`;
  const rows = await tx<SnapshotRow[]>`
    select id, observation_code as code, tree_age_years::text as age, area_ha::text as area,
           production::text, origin, source_locator as source
    from app.observations where dataset_id = ${id} and row_status = 'included'
    order by observation_code collate "C"`;
  return {
    datasetId: d.id, revision: d.revision, period: d.period_key,
    productionUnit: d.production_unit, areaUnit: d.area_unit, ...metadata!, rows: [...rows],
  };
}

/** Set by requestTraining. Without it, every call records a new run. */
type DuplicateGuard = { confirmRetrain: boolean };

/**
 * Must run in the insert transaction, after the dataset row lock. A run numbered above `since` was
 * stored while this request was computing, so two parallel requests can never both insert.
 */
async function refuseDuplicate(tx: Tx, datasetId: string, hash: string, since: number, guard: DuplicateGuard) {
  const [same] = await tx<{ id: string; version: number; status: "failed" | "succeeded" }[]>`
    select r.id, r.run_version as version, r.status
    from app.model_runs r join app.datasets d on d.id = r.dataset_id
    where r.dataset_id = ${datasetId} and r.snapshot_sha256 = ${hash}
      and (r.run_version > ${since} or (${!guard.confirmRetrain} and r.status = 'succeeded'))
    order by (r.status = 'succeeded') desc, coalesce(r.id = d.active_model_run_id, false) desc, r.run_version desc
    limit 1`;
  if (!same) return;
  const details = { runId: same.id, version: same.version };
  if (same.status === "succeeded") {
    throw new HttpError(409, "MODEL_EXISTS", `Model untuk data ini sudah ada (v${same.version}).`, details);
  }
  throw new HttpError(409, "TRAINING_DUPLICATE",
    `Pelatihan yang sama baru saja dijalankan dan gagal (v${same.version}). Periksa daftar versi.`, details);
}

export async function trainModel(datasetId: string, input: unknown, guard?: DuplicateGuard) {
  const admin = await requireAdmin();
  const { expectedRevision } = revisionInput.parse(input);
  const sql = getSql();
  const { snapshot, since } = await sql.begin(async tx => {
    const snapshot = await capture(tx, datasetId, expectedRevision); // takes the dataset row lock
    const [latest] = await tx<{ version: number }[]>`
      select coalesce(max(run_version), 0)::int as version from app.model_runs where dataset_id = ${datasetId}`;
    return { snapshot, since: latest!.version };
  });
  const hash = snapshotHash(snapshot);
  let result: Evaluation | null = null;
  let failure: string | null = null;
  try {
    result = evaluate(snapshot.rows.map(row => ({
      code: row.code, age: Number(row.age), area: Number(row.area), production: Number(row.production),
    })));
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    failure = error.code;
  }

  // Allocate the version at insert time. The dataset lock serializes writers across
  // instances. A newer revision may now exist: preserve this run for review anyway.
  return sql.begin(async tx => {
    await tx`select id from app.datasets where id = ${datasetId} for update`;
    if (guard) await refuseDuplicate(tx, datasetId, hash, since, guard);
    const [run] = await tx<{ id: string; version: number; status: "failed" | "succeeded" }[]>`
      insert into app.model_runs (
        dataset_id, dataset_revision, run_version, status, implementation_version, created_by,
        snapshot_json, snapshot_sha256, n_observations, coefficients_json, feature_ranges_json,
        metrics_json, oof_predictions_json, diagnostics_json, failure_code
      )
      select ${datasetId}, ${snapshot.revision}, coalesce(max(run_version), 0) + 1,
             ${result ? "succeeded" : "failed"}, ${implementation}, ${admin.id},
             ${tx.json(snapshot)}, ${hash}, ${snapshot.rows.length || null},
             ${result && tx.json(result.coefficients)}, ${result && tx.json(result.ranges)},
             ${result && tx.json(result.metrics)}, ${result && tx.json(result.oof)},
             ${result && tx.json(result.diagnostics)}, ${failure}
      from app.model_runs where dataset_id = ${datasetId}
      returning id, run_version as version, status`;
    return { ...run!, revision: snapshot.revision, hash, failure };
  });
}

const trainingRequest = z.strictObject({
  expectedRevision: expectedRevisionSchema,
  confirmRetrain: z.boolean().default(false),
});

/**
 * Training as requested over HTTP: identical data gives an identical model, so a repeat needs an
 * explicit confirmation, and parallel requests for the same data store one run.
 */
export async function requestTraining(datasetId: string, input: unknown) {
  await requireAdmin(); // must stay the first statement
  const { expectedRevision, confirmRetrain } = trainingRequest.parse(input);
  return trainModel(datasetId, { expectedRevision }, { confirmRetrain });
}

export async function activateModel(datasetId: string, runId: string, input: unknown) {
  await requireAdmin();
  const { expectedRevision } = revisionInput.parse(input);
  if (!UUID_RE.test(runId)) throw notFound();
  return getSql().begin(async tx => {
    const d = await lockDataset(tx, datasetId, expectedRevision);
    const [run] = await tx<{ status: string; dataset_revision: number }[]>`
      select status, dataset_revision from app.model_runs where id = ${runId} and dataset_id = ${d.id}`;
    if (!run) throw notFound();
    if (run.status !== "succeeded") throw new HttpError(422, "RUN_FAILED", "Versi yang gagal tidak bisa dipakai.");
    if (run.dataset_revision !== d.revision) {
      throw new HttpError(409, "REVISION_CONFLICT", "Versi ini dibuat dari data lama. Latih ulang dengan data terbaru.");
    }
    await tx`update app.datasets set active_model_run_id = ${runId} where id = ${d.id}`;
    return { activeRunId: runId, revision: d.revision };
  });
}

export type Run = {
  id: string;
  revision: number;
  version: number;
  status: "succeeded" | "failed";
  count: number;
  hash: string;
  failure: ModelError["code"] | null;
  created: Date;
  active: boolean;
  stale: boolean;
};

export async function studio(viewer: Viewer, dataset: string, runId?: string) {
  const d = await getAccessibleDataset(viewer, dataset);
  if (!d || (runId && !UUID_RE.test(runId))) throw notFound();
  const runs = await read((sql) => sql<Run[]>`
    select r.id, r.dataset_revision as revision, r.run_version as version, r.status,
           coalesce(r.n_observations, 0) as count, r.snapshot_sha256 as hash,
           r.failure_code as failure, r.created_at as created,
           coalesce(d.active_model_run_id = r.id, false) as active, d.revision > r.dataset_revision as stale
    from app.datasets d join app.model_runs r on d.id = r.dataset_id
    where d.id = ${d.id} order by r.run_version desc`);
  const selected = runId ? runs.find(r => r.id === runId) : runs.find(r => r.active) ?? runs[0];
  if (runId && !selected) throw notFound();
  let result: Evaluation | null = null;
  if (selected?.status === "succeeded") {
    const [details] = await read((sql) => sql<Evaluation[]>`
      select coefficients_json as coefficients, feature_ranges_json as ranges, metrics_json as metrics,
             oof_predictions_json as oof, diagnostics_json as diagnostics
      from app.model_runs where dataset_id = ${d.id} and id = ${selected.id}`);
    result = details!;
  }
  return { dataset: d, runs: [...runs], selected: selected ?? null, result };
}
