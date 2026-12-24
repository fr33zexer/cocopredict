import { createHash } from "node:crypto";

export type SnapshotRow = {
  id: string;
  code: string;
  age: string;
  area: string;
  production: string;
  origin: string;
  source: string | null;
};

export type Snapshot = {
  datasetId: string;
  revision: number;
  period: string;
  productionUnit: string;
  areaUnit: string;
  observationLevel: string | null;
  ageDefinition: string | null;
  periodDefinition: string | null;
  sourceTitle: string | null;
  sourceLocator: string | null;
  sourceSha256: string | null;
  rows: SnapshotRow[];
};

// JSONB may reorder keys. Sort recursively so the digest can be verified after a DB round trip.
// Numeric source columns remain decimal strings. Only the solver sees doubles.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

export function snapshotHash(snapshot: Snapshot) {
  const rows = snapshot.rows.toSorted((a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  return createHash("sha256").update(canonical({ ...snapshot, rows })).digest("hex");
}
