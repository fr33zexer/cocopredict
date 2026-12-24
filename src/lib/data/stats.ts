/**
 * Descriptive statistics only. Nothing here removes or alters an observation: IQR flags are
 * labels for the reader. Quantiles use linear interpolation between order statistics
 * (the "type 7" definition, the default of R and NumPy).
 */

export type Describe = {
  n: number;
  mean: number;
  /** Sample standard deviation (n - 1). null when n < 2. */
  sd: number | null;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
};

export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

export function describe(values: readonly number[]): Describe | null {
  const n = values.length;
  if (n === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const sd = n < 2 ? null : Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  return {
    n,
    mean,
    sd,
    min: sorted[0]!,
    q1: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    q3: quantile(sorted, 0.75),
    max: sorted[n - 1]!,
  };
}

export type IqrFence = { lower: number; upper: number };

/** Tukey fences (1.5 x IQR). Needs at least 4 values to mean anything. */
export function iqrFence(values: readonly number[]): IqrFence | null {
  if (values.length < 4) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  return { lower: q1 - 1.5 * iqr, upper: q3 + 1.5 * iqr };
}

export type Variable = "age" | "area" | "production";

export type AnalyticsInput = {
  id: string;
  code: string;
  age: number;
  area: number;
  production: number;
};

export type AnalyticsResult = {
  n: number;
  variables: Record<Variable, { stats: Describe | null; fence: IqrFence | null }>;
  points: Array<AnalyticsInput & { flags: Variable[]; impliedYield: number }>;
  /** Production divided by area, in (production unit) per (area unit). Derived, not an observed value. */
  impliedYield: Describe | null;
};

export function analyze(rows: readonly AnalyticsInput[]): AnalyticsResult {
  const col = (k: Variable) => rows.map((r) => r[k]);
  const fences: Record<Variable, IqrFence | null> = {
    age: iqrFence(col("age")),
    area: iqrFence(col("area")),
    production: iqrFence(col("production")),
  };
  const points = rows.map((r) => {
    const flags: Variable[] = [];
    for (const v of ["age", "area", "production"] as const) {
      const f = fences[v];
      const x = r[v];
      if (f && (x < f.lower || x > f.upper)) flags.push(v);
    }
    return { ...r, flags, impliedYield: r.production / r.area };
  });
  return {
    n: rows.length,
    variables: {
      age: { stats: describe(col("age")), fence: fences.age },
      area: { stats: describe(col("area")), fence: fences.area },
      production: { stats: describe(col("production")), fence: fences.production },
    },
    points,
    impliedYield: describe(points.map((p) => p.impliedYield)),
  };
}
