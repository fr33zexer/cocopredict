import { describe, expect, it } from "vitest";
import { computePrediction, equationText, rangeWarnings, unitLabel } from "@/lib/prediction";

// Arbitrary round coefficients for arithmetic only; the real ones live in the database.
const coefficients = { intercept: -778, age: -18, area: 147655 };

describe("prediction arithmetic", () => {
  it("sums the contributions exactly and keeps negative values", () => {
    const r = computePrediction(coefficients, { treeAgeYears: 18, areaHa: 0.006 });
    const c = r.contributions;
    expect(r.predictedProduction).toBe(c.intercept + c.treeAge + c.area);
    expect(r.predictedProduction).toBeLessThan(0);
  });

  it("flags each feature outside the range; the bounds are inside", () => {
    const ranges = { age: { min: 10, max: 30 }, area: { min: 0.01, max: 0.1 } };
    expect(rangeWarnings(ranges, { treeAgeYears: 10, areaHa: 0.1 })).toEqual([]);
    expect(rangeWarnings(ranges, { treeAgeYears: 40, areaHa: 0.5 }).map(w => w.code === "OUTSIDE_TRAINING_RANGE" && w.feature))
      .toEqual(["treeAgeYears", "areaHa"]);
  });

  it("writes a readable equation", () => {
    expect(equationText(coefficients, { treeAgeYears: 20, areaHa: 0.03 }))
      .toBe("\u2212778 + (\u221218 × 20) + (147.655 × 0,03) = 3.292");
    expect(unitLabel("kg/year as reported")).toBe("kg/tahun");
    expect(unitLabel("butir/tahun")).toBe("butir/tahun");
  });
});
