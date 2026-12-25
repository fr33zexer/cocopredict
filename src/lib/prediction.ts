/**
 * Pure prediction arithmetic and wording, shared by the server service and by the UI.
 * No database, no React: coefficients always come from a stored model run.
 */
import { formatNumber } from "./format";

export type Coefficients = { intercept: number; age: number; area: number };
export type Range = { min: number; max: number };
export type FeatureRanges = { age: Range; area: Range };
export type ScenarioInput = { treeAgeYears: number; areaHa: number };

export type Warning =
  | { code: "OUTSIDE_TRAINING_RANGE"; feature: "treeAgeYears" | "areaHa"; value: number; min: number; max: number }
  | { code: "NEGATIVE_ESTIMATE" }
  | { code: "STALE_MODEL"; modelRevision: number; datasetRevision: number }
  | { code: "PROVISIONAL_DATA" };

export type Contributions = { intercept: number; treeAge: number; area: number };

/** Raw estimate: never clamped or rounded. It is exactly the sum of the three contributions. */
export function computePrediction(coefficients: Coefficients, input: ScenarioInput) {
  const contributions: Contributions = {
    intercept: coefficients.intercept,
    treeAge: coefficients.age * input.treeAgeYears,
    area: coefficients.area * input.areaHa,
  };
  return {
    predictedProduction: contributions.intercept + contributions.treeAge + contributions.area,
    contributions,
  };
}

export function rangeWarnings(ranges: FeatureRanges, input: ScenarioInput): Warning[] {
  const checks = [
    ["treeAgeYears", input.treeAgeYears, ranges.age],
    ["areaHa", input.areaHa, ranges.area],
  ] as const;
  return checks
    .filter(([, value, range]) => value < range.min || value > range.max)
    .map(([feature, value, range]) => ({
      code: "OUTSIDE_TRAINING_RANGE", feature, value, min: range.min, max: range.max,
    }));
}

/** The demo unit is recorded in English "as reported"; show it in Indonesian. Other units stay as typed. */
export function unitLabel(unit: string): string {
  return unit.startsWith("kg/year") ? "kg/tahun" : unit;
}

/** Same idea for area: "ha as reported; ..." is shown as "ha". The full text stays in technical details. */
export function areaLabel(unit: string): string {
  return /^ha\b/.test(unit) ? "ha" : unit;
}

/** Form input: accepts "0,03" and "0.03". Thousands separators are refused to avoid guessing. */
export function parsePositive(text: string): number | null {
  const value = /^\d+([.,]\d+)?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Whole numbers for large values, three significant digits for small ones.
function short(value: number): string {
  const text = Math.abs(value) >= 100 ? formatNumber(value, 0) : formatNumber(Number(value.toPrecision(3)), 6);
  return text.replace("-", "\u2212");
}

/** Readable, rounded form of the equation, for example "−778 + (−18 × 20) + (147.655 × 0,03) = 3.291". */
export function equationText(coefficients: Coefficients, input: ScenarioInput): string {
  const input6 = (value: number) => formatNumber(value, 6);
  const { predictedProduction } = computePrediction(coefficients, input);
  return `${short(coefficients.intercept)} + (${short(coefficients.age)} × ${input6(input.treeAgeYears)}) + `
    + `(${short(coefficients.area)} × ${input6(input.areaHa)}) = ${short(predictedProduction)}`;
}
