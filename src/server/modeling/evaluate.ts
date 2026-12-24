import { centered, finite, fit, mean, ModelError, type Observation } from "./ols";

export type Metrics = { mae: number; rmse: number; r2: number };

function pooled(errors: number[], sst: number): Metrics {
  const sse = finite(errors.reduce((sum, e) => sum + e * e, 0));
  return { mae: mean(errors.map(Math.abs)), rmse: finite(Math.sqrt(sse / errors.length)), r2: finite(1 - sse / sst) };
}

export function evaluate(rows: Observation[]) {
  if (rows.length < 10) throw new ModelError("INSUFFICIENT_DATA");
  for (const r of rows) {
    finite(r.age);
    finite(r.area);
    finite(r.production);
  }
  const { sst } = centered(rows.map(r => r.production));
  const oof = rows.map((row, i) => {
    const train = rows.filter((_, j) => i !== j);
    const average = mean(train.map(r => r.production));
    const area = fit(train, false).fitted(row);
    const main = fit(train, true).fitted(row);
    return { code: row.code, actual: row.production, average, area, main, residual: finite(row.production - main) };
  });
  const full = fit(rows, true);
  const residuals = rows.map(r => finite(r.production - full.fitted(r)));
  const training = pooled(residuals, sst);
  const mse = residuals.reduce((sum, e) => sum + e * e, 0) / (rows.length - 3);
  const diagnostics = residuals.map((residual, i) => {
    const h = full.leverage[i]!;
    if (h >= 1) throw new ModelError("RANK_DEFICIENT");
    // Cook's D is undefined for an exact fit. Do not rank round-off noise.
    const cook = mse <= Number.EPSILON ** 2 * sst * rows.length
      ? null
      : finite((residual ** 2 / (3 * mse)) * h / (1 - h) ** 2);
    return { code: rows[i]!.code, residual, leverage: h, cook };
  });
  function range(key: "age" | "area") {
    const values = rows.map(r => r[key]);
    return { min: Math.min(...values), max: Math.max(...values) };
  }
  return {
    coefficients: full.coefficients,
    ranges: { age: range("age"), area: range("area") },
    metrics: {
      trainR2: training.r2,
      main: pooled(oof.map(p => p.residual), sst),
      area: pooled(oof.map(p => p.actual - p.area), sst),
      average: pooled(oof.map(p => p.actual - p.average), sst),
    },
    oof,
    diagnostics,
  };
}

export type Evaluation = ReturnType<typeof evaluate>;
