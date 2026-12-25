import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  computePrediction, rangeWarnings,
  type Coefficients, type Contributions, type FeatureRanges, type ScenarioInput, type Warning,
} from "@/lib/prediction";
import { requireAdmin, type Viewer } from "../auth/viewer";
import { getSql, read } from "../db/client";
import { expectedRevisionSchema, lockDataset, notFound, UUID_RE } from "../datasets/internal";
import { getAccessibleDataset, type DatasetSummary } from "../datasets/service";
import { HttpError } from "../http/errors";

export const MAX_SCENARIOS = 3;
export const HISTORY_PAGE_SIZE = 20;

const positive = z.number({ error: "Harus berupa angka." }).positive("Harus lebih besar dari 0.");
const uuid = z.string().regex(UUID_RE, "Harus berupa UUID.");
// Strict objects: a client that sends coefficients or result numbers is rejected, not ignored.
const predictFields = {
  datasetId: uuid,
  scenarios: z.array(z.strictObject({ treeAgeYears: positive, areaHa: positive }))
    .min(1, "Isi minimal satu skenario.").max(MAX_SCENARIOS, `Maksimal ${MAX_SCENARIOS} skenario.`),
  confirmExtrapolation: z.boolean().default(false),
};
const predictSchema = z.strictObject(predictFields);
const saveSchema = z.strictObject({ ...predictFields, modelRunId: uuid, expectedRevision: expectedRevisionSchema });
const pageSchema = z.coerce.number().int().min(1).max(100_000).catch(1);

type RunRow = {
  id: string;
  version: number;
  revision: number;
  coefficients: Coefficients;
  ranges: FeatureRanges;
  productionUnit: string;
  areaUnit: string;
  trainedAt: Date;
};

export type ScenarioResult = ScenarioInput & {
  predictedProduction: number;
  contributions: Contributions;
  productionUnit: string;
  warnings: Warning[];
};

export type PredictionResponse = {
  datasetId: string;
  modelRunId: string;
  runVersion: number;
  datasetRevision: number;
  currentDatasetRevision: number;
  stale: boolean;
  productionUnit: string;
  coefficients: Coefficients;
  warnings: Warning[];
  results: ScenarioResult[];
};

function calculate(
  dataset: { id: string; qualityState: string; revision: number },
  run: RunRow,
  scenarios: ScenarioInput[],
  confirmed: boolean,
): PredictionResponse {
  const outside = scenarios.map((input, scenario) => ({ scenario, warnings: rangeWarnings(run.ranges, input) }));
  if (!confirmed && outside.some(o => o.warnings.length)) {
    // No estimate leaves the server until the user accepts the extrapolation.
    throw new HttpError(422, "EXTRAPOLATION_CONFIRMATION_REQUIRED",
      "Ada input di luar rentang data latih. Konfirmasi untuk melanjutkan.",
      { modelRunId: run.id, scenarios: outside.filter(o => o.warnings.length) });
  }
  const stale = dataset.revision > run.revision;
  const shared: Warning[] = [];
  if (stale) shared.push({ code: "STALE_MODEL", modelRevision: run.revision, datasetRevision: dataset.revision });
  if (dataset.qualityState === "provisional") shared.push({ code: "PROVISIONAL_DATA" });

  const results = scenarios.map((input, i): ScenarioResult => {
    const { predictedProduction, contributions } = computePrediction(run.coefficients, input);
    if (!Number.isFinite(predictedProduction)) {
      throw new HttpError(422, "NON_FINITE", "Angka terlalu besar untuk dihitung. Periksa input.");
    }
    const warnings = [...outside[i]!.warnings, ...shared];
    if (predictedProduction < 0) warnings.push({ code: "NEGATIVE_ESTIMATE" });
    return { ...input, predictedProduction, contributions, productionUnit: run.productionUnit, warnings };
  });

  return {
    datasetId: dataset.id,
    modelRunId: run.id,
    runVersion: run.version,
    datasetRevision: run.revision,
    currentDatasetRevision: dataset.revision,
    stale,
    productionUnit: run.productionUnit,
    coefficients: run.coefficients,
    warnings: shared,
    results,
  };
}

/** Active run and current revision in ONE statement, so both describe the same instant. */
async function activeRun(datasetId: string): Promise<(RunRow & { currentRevision: number }) | undefined> {
  const [row] = await read((sql) => sql<(RunRow & { currentRevision: number })[]>`
    select r.id, r.run_version as version, r.dataset_revision as revision, d.revision as "currentRevision",
           r.coefficients_json as coefficients, r.feature_ranges_json as ranges, r.created_at as "trainedAt",
           r.snapshot_json->>'productionUnit' as "productionUnit", r.snapshot_json->>'areaUnit' as "areaUnit"
    from app.datasets d join app.model_runs r on r.dataset_id = d.id and r.id = d.active_model_run_id
    where d.id = ${datasetId}::uuid`);
  return row;
}

/** What the form needs to know before predicting. Same visibility rule as every dataset read. */
export async function predictionContext(viewer: Viewer, idOrSlug: string): Promise<{
  dataset: DatasetSummary;
  model: (RunRow & { currentRevision: number }) | null;
}> {
  const dataset = await getAccessibleDataset(viewer, idOrSlug);
  if (!dataset) throw notFound();
  return { dataset, model: (await activeRun(dataset.id)) ?? null };
}

export async function predict(viewer: Viewer, input: unknown): Promise<PredictionResponse> {
  const data = predictSchema.parse(input);
  const dataset = await getAccessibleDataset(viewer, data.datasetId);
  if (!dataset) throw notFound();
  const run = await activeRun(dataset.id);
  if (!run) {
    throw new HttpError(422, "NO_ACTIVE_MODEL", "Belum ada model yang dipakai untuk data ini.");
  }
  return calculate({ ...dataset, revision: run.currentRevision }, run, data.scenarios, data.confirmExtrapolation);
}

/** Recomputes with the run the admin actually saw, which may no longer be the active one. */
export async function savePredictions(input: unknown) {
  const admin = await requireAdmin(); // must stay the first statement
  const data = saveSchema.parse(input);
  return getSql().begin(async tx => {
    const locked = await lockDataset(tx, data.datasetId, data.expectedRevision);
    const [run] = await tx<(RunRow & { status: string; qualityState: string })[]>`
      select r.id, r.run_version as version, r.dataset_revision as revision, r.status,
             d.quality_state as "qualityState", r.coefficients_json as coefficients,
             r.feature_ranges_json as ranges, r.created_at as "trainedAt",
             r.snapshot_json->>'productionUnit' as "productionUnit", r.snapshot_json->>'areaUnit' as "areaUnit"
      from app.model_runs r join app.datasets d on d.id = r.dataset_id
      where r.id = ${data.modelRunId}::uuid and r.dataset_id = ${locked.id}::uuid`;
    if (!run) throw notFound();
    if (run.status !== "succeeded") throw new HttpError(422, "RUN_FAILED", "Versi model ini gagal dilatih.");

    const response = calculate(
      { id: locked.id, revision: locked.revision, qualityState: run.qualityState },
      run, data.scenarios, data.confirmExtrapolation,
    );
    const scenarioGroupId = response.results.length > 1 ? randomUUID() : null;
    const ids: string[] = [];
    for (const r of response.results) {
      // clock_timestamp keeps the scenario order inside one transaction.
      const [row] = await tx<{ id: string }[]>`
        insert into app.predictions (dataset_id, model_run_id, created_by, tree_age_years, area_ha,
          predicted_production, production_unit, warnings_json, scenario_group_id, created_at)
        values (${locked.id}, ${run.id}, ${admin.id}, ${r.treeAgeYears}, ${r.areaHa},
          ${r.predictedProduction}, ${r.productionUnit}, ${tx.json(r.warnings)}, ${scenarioGroupId}, clock_timestamp())
        returning id`;
      ids.push(row!.id);
    }
    return { ids, scenarioGroupId, ...response };
  });
}

export type HistoryItem = {
  id: string;
  createdAt: Date;
  datasetName: string;
  modelRunId: string;
  runVersion: number;
  datasetRevision: number;
  treeAgeYears: number;
  areaHa: number;
  predictedProduction: number;
  productionUnit: string;
  warnings: Warning[];
  scenarioGroupId: string | null;
};

/** Admin only. Newest first. */
export async function listPredictions(page?: unknown) {
  await requireAdmin();
  const current = pageSchema.parse(page ?? 1);
  const [count] = await read((sql) => sql<{ total: number }[]>`select count(*)::int as total from app.predictions`);
  const rows = await read((sql) => sql<(Omit<HistoryItem, "treeAgeYears" | "areaHa" | "predictedProduction"> & {
    treeAgeYears: string; areaHa: string; predictedProduction: string;
  })[]>`
    select p.id, p.created_at as "createdAt", d.name as "datasetName", p.model_run_id as "modelRunId",
           r.run_version as "runVersion", r.dataset_revision as "datasetRevision",
           p.tree_age_years as "treeAgeYears", p.area_ha as "areaHa",
           p.predicted_production as "predictedProduction", p.production_unit as "productionUnit",
           p.warnings_json as warnings, p.scenario_group_id as "scenarioGroupId"
    from app.predictions p
    join app.model_runs r on r.id = p.model_run_id
    join app.datasets d on d.id = p.dataset_id
    order by p.created_at desc, p.id
    limit ${HISTORY_PAGE_SIZE} offset ${(current - 1) * HISTORY_PAGE_SIZE}`);
  const items: HistoryItem[] = rows.map(row => ({
    ...row,
    treeAgeYears: Number(row.treeAgeYears),
    areaHa: Number(row.areaHa),
    predictedProduction: Number(row.predictedProduction),
  }));
  return { items, page: current, pageSize: HISTORY_PAGE_SIZE, total: count!.total };
}
