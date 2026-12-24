import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { verifySeed } from "@/lib/seed-verify";
import { evaluate } from "@/server/modeling/evaluate";
import { ModelError, type Observation } from "@/server/modeling/ols";

const fixture = Array.from({ length: 12 }, (_, i) => {
  const age = i + 1;
  const area = (i % 3) + 1;
  return { code: 'test-' + i, age, area, production: 8 + 3 * age - 2 * area };
});

it("recovers an exact plane including its intercept and ranges", () => {
  const result = evaluate(fixture);
  expect(result.coefficients.intercept).toBeCloseTo(8, 11);
  expect(result.coefficients.age).toBeCloseTo(3, 11);
  expect(result.coefficients.area).toBeCloseTo(-2, 11);
  expect(result.metrics.main.rmse).toBeLessThan(1e-11);
  expect(result.ranges).toEqual({ age: { min: 1, max: 12 }, area: { min: 1, max: 3 } });
  expect(result.diagnostics.every(p => p.cook === null)).toBe(true);
  expect(evaluate(fixture.slice(0, 10)).oof).toHaveLength(10);
});

function rejects(rows: Observation[], code: ModelError["code"]) {
  expect(() => evaluate(rows)).toThrowError(expect.objectContaining({ code }));
}

it("rejects small samples, zero variance, rank loss and non-finite input/output", () => {
  rejects(fixture.slice(0, 9), "INSUFFICIENT_DATA");
  rejects(fixture.map(r => ({ ...r, area: r.age * 2 })), "RANK_DEFICIENT");
  rejects(fixture.map(r => ({ ...r, age: 18 })), "CONSTANT_FEATURE");
  rejects(fixture.map(r => ({ ...r, area: 0.03 })), "CONSTANT_FEATURE");
  rejects(fixture.map(r => ({ ...r, production: 0.1 })), "CONSTANT_TARGET");
  for (const value of [NaN, Infinity, -Infinity]) {
    for (const key of ["age", "area", "production"]) rejects([{ ...fixture[0]!, [key]: value }, ...fixture.slice(1)], "NON_FINITE");
  }
  rejects(fixture.map(r => ({ ...r, production: r.production * 1e155 })), "NON_FINITE");
});

it("checks variance and rank inside each fold", () => {
  const tail = fixture.slice(1);
  rejects([fixture[0]!, ...tail.map(r => ({ ...r, production: 3 }))], "CONSTANT_TARGET");
  rejects([fixture[0]!, ...tail.map(r => ({ ...r, area: r.age * 2 }))], "RANK_DEFICIENT");
});

it("the held-out target cannot affect any of its three estimates", () => {
  const before = evaluate(fixture);
  for (const [i, row] of fixture.entries()) {
    const changed = fixture.with(i, { ...row, production: row.production + 1000 });
    const after = evaluate(changed);
    for (const key of ["main", "area", "average"] as const) expect(after.oof[i]![key]).toBe(before.oof[i]![key]);
  }
});

function reference(file: string) {
  const lines = readFileSync(path.join("data/reference", file), "utf8").trim().split(/\r?\n/);
  const [header, ...body] = lines.map(line => line.split(","));
  return body.map(fields => Object.fromEntries(header!.map((key, i) => [key, fields[i]!])) as Record<string, string>)
    .filter(row => row.candidate === "Aceh" && row.scenario === "all_rows");
}

it("reproduces Aceh/all_rows pilot within relative 1e-6", () => {
  const manifest = JSON.parse(readFileSync("data/seed/seed_manifest.json", "utf8"));
  const seed = verifySeed(readFileSync(path.join("data/seed", manifest.seed_file)), manifest);
  expect(seed.errors).toEqual([]);
  const rows = seed.rows.map(r => ({
    code: r.respondentId, age: +r.treeAgeYears, area: +r.areaHaAsReported, production: +r.productionKgPerYearAsReported,
  }));
  const result = evaluate(rows);
  expect(evaluate(rows)).toEqual(result);
  const comparisons: [string, number, number, number][] = [];
  function compare(name: string, actual: number, reference: string) {
    const expected = Number(reference);
    const delta = Math.abs(actual - expected);
    comparisons.push([name, actual, expected, delta]);
    expect(delta, name).toBeLessThanOrEqual(Math.abs(expected) * 1e-6);
  }
  const [pilot] = reference("pilot_coefficients.csv");
  const { intercept, age, area } = result.coefficients;
  compare("intercept", intercept, pilot!.intercept!);
  compare("age", age, pilot!.coef_age!);
  compare("area", area, pilot!.coef_area!);
  const metrics = reference("pilot_loocv_metrics.csv");
  for (const [model, key] of [["age_and_area", "main"], ["area_only", "area"], ["mean_baseline", "average"]] as const) {
    const ref = metrics.find(m => m.model === model)!;
    const actual = result.metrics[key];
    if (key === "main") compare("train R2", result.metrics.trainR2, ref.train_r2!);
    compare(model + " MAE", actual.mae, ref.loocv_mae!);
    compare(model + " RMSE", actual.rmse, ref.loocv_rmse!);
    compare(model + " R2", actual.r2, ref.loocv_pooled_r2!);
  }
  const folds = new Map(reference("pilot_loocv_predictions.csv").map(r => [r.respondent_id, r]));
  expect(folds.size).toBe(26);
  expect(result.oof).toHaveLength(26);
  for (const fold of result.oof) {
    const ref = folds.get(fold.code)!;
    expect(fold.actual).toBe(Number(ref.actual));
    compare(fold.code, fold.main, ref.loocv_prediction!);
    folds.delete(fold.code);
  }
  expect(folds.size).toBe(0);
  const check = (years: number, ha: number) => intercept + years * age + ha * area;
  expect(check(20, 0.03)).toBeCloseTo(3291.304, 3);
  expect(check(18, 0.006)).toBeLessThan(0);
  const influential = result.diagnostics.toSorted((a, b) => b.cook! - a.cook!)[0]!;
  expect(influential.code).toBe("ACEH-024");
  console.log(JSON.stringify({ comparisons, influential, examples: [check(20, 0.03), check(18, 0.006)] }));
});
