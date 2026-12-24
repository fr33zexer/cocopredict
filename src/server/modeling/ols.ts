export type Observation = { code: string; age: number; area: number; production: number };
export type Coefficients = { intercept: number; age: number; area: number };

export class ModelError extends Error {
  constructor(readonly code: "INSUFFICIENT_DATA" | "NON_FINITE" | "CONSTANT_TARGET" | "CONSTANT_FEATURE" | "RANK_DEFICIENT") {
    super(code);
  }
}

export function finite(x: number) {
  if (!Number.isFinite(x)) throw new ModelError("NON_FINITE");
  return x;
}

export function mean(x: number[]) {
  return finite(x.reduce((sum, value) => sum + value, 0) / x.length);
}

function dot(x: number[], y: number[]) {
  return finite(x.reduce((sum, value, i) => sum + value * y[i]!, 0));
}

export function centered(y: number[]) {
  const average = mean(y);
  if (y.every(value => value === y[0])) throw new ModelError("CONSTANT_TARGET");
  const values = y.map(value => value - average);
  const sst = dot(values, values);
  if (!sst) throw new ModelError("CONSTANT_TARGET");
  return { average, values, sst };
}

// Centering factors out the intercept. Normalize each column before testing rank,
// so changing units alone does not make a predictor look numerically singular.
function column(x: number[]) {
  if (x.every(value => value === x[0])) throw new ModelError("CONSTANT_FEATURE");
  const average = mean(x);
  const values = x.map(value => value - average);
  const norm = finite(Math.hypot(...values));
  if (!norm) throw new ModelError("CONSTANT_FEATURE");
  return { average, norm, q: values.map(value => value / norm) };
}

// Thin QR of [area, age] by twice-orthogonalized modified Gram-Schmidt.
// Each call, including each held-out fold, estimates its own centers and scales.
export function fit(rows: Observation[], withAge: boolean) {
  const area = column(rows.map(r => r.area));
  const target = centered(rows.map(r => r.production));
  const areaProjection = dot(area.q, target.values);
  let areaSlope = areaProjection / area.norm;
  let ageSlope = 0;
  let ageCenter = 0;
  const leverage = area.q.map(q => 1 / rows.length + q * q);
  if (withAge) {
    const age = column(rows.map(r => r.age));
    ageCenter = age.average;
    let projection = dot(area.q, age.q);
    const u = age.q.map((v, i) => v - projection * area.q[i]!);
    const correction = dot(area.q, u);
    projection += correction;
    const orthogonal = u.map((v, i) => v - correction * area.q[i]!);
    const diagonal = finite(Math.hypot(...orthogonal));
    if (diagonal <= Number.EPSILON * rows.length * 4) throw new ModelError("RANK_DEFICIENT");
    const q = orthogonal.map(v => v / diagonal);
    const scaledAge = dot(q, target.values) / diagonal;
    ageSlope = scaledAge / age.norm;
    areaSlope = (areaProjection - projection * scaledAge) / area.norm;
    q.forEach((v, i) => { leverage[i] = finite(leverage[i]! + v * v); });
  }
  const intercept = target.average - ageSlope * ageCenter - areaSlope * area.average;
  const coefficients = { intercept: finite(intercept), age: finite(ageSlope), area: finite(areaSlope) };
  const fitted = (row: Observation) =>
    finite(target.average + ageSlope * (row.age - ageCenter) + areaSlope * (row.area - area.average));
  return { coefficients, fitted, leverage, sst: target.sst };
}
