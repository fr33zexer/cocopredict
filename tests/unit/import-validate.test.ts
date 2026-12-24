import { describe, expect, it } from "vitest";
import {
  IMPORT_HEADER,
  MAX_ACTIVE_OBSERVATIONS,
  importTemplateCsv,
  validateImport,
  type ExistingObservation,
} from "@/lib/data/import-validate";

const dataset = { productionUnit: "kg/year as reported", areaUnit: "ha as reported", periodKey: "annual-as-reported" };
const H = IMPORT_HEADER.join(",");
const line = (code: string, age: string, area: string, prod: string, extra: Partial<Record<string, string>> = {}) =>
  [
    code,
    extra.period ?? dataset.periodKey,
    age,
    area,
    prod,
    extra.pu ?? dataset.productionUnit,
    extra.au ?? dataset.areaUnit,
    extra.loc ?? "",
    extra.notes ?? "",
  ].join(",");
const run = (rows: string[], existing: ExistingObservation[] = [], header = H) =>
  validateImport({ csv: [header, ...rows].join("\n") + "\n", dataset, existing });
const codes = (r: ReturnType<typeof run>, i: number) => r.rows[i]!.errors.map((e) => e.code);

describe("import validation", () => {
  it("template is header only", () => {
    expect(importTemplateCsv()).toBe(H + "\n");
  });

  it("accepts a valid file and keeps the original number text", () => {
    const r = run([line("T-1", "18", "0.0060", "260"), line("T-2", "25", "0.0115", "600")]);
    expect(r.canCommit).toBe(true);
    expect(r.rows[0]!.row).toMatchObject({ treeAgeYears: "18", areaHa: "0.0060", production: "260" });
  });

  it("rejects the wrong separator, an unknown, a missing and a duplicate column", () => {
    expect(run([], [], H.replaceAll(",", ";")).fileErrors[0]!.code).toBe("WRONG_SEPARATOR");
    expect(run([line("T-1", "1", "1", "1")], [], H + ",extra").fileErrors.map((e) => e.code)).toContain("UNKNOWN_COLUMN");
    expect(run([], [], H.replace("area_ha,", "")).fileErrors.map((e) => e.code)).toContain("MISSING_COLUMN");
    expect(run([], [], H + ",notes").fileErrors.map((e) => e.code)).toContain("DUPLICATE_COLUMN");
  });

  it("reports a header-only file and an empty file", () => {
    expect(run([]).fileErrors[0]!.code).toBe("NO_DATA_ROWS");
    expect(validateImport({ csv: "", dataset, existing: [] }).fileErrors[0]!.code).toBe("EMPTY_FILE");
  });

  it("explicit decimal handling: comma decimals are rejected, not guessed", () => {
    const r = run([line("T-1", "18", '"0,006"', "260")]);
    expect(codes(r, 0)).toEqual(["DECIMAL_COMMA"]);
    expect(r.canCommit).toBe(false);
  });

  it.each([
    ["abc", "NOT_NUMERIC"],
    ["NaN", "NOT_NUMERIC"],
    ["Infinity", "NOT_NUMERIC"],
    ["1e3", "NOT_NUMERIC"],
    ["1.000.000", "NOT_NUMERIC"],
    ["", "MISSING_VALUE"],
    ["0", "NOT_POSITIVE"],
    ["-5", "NOT_POSITIVE"],
  ])("age %j is rejected as %s", (v, code) => {
    expect(codes(run([line("T-1", v, "0.01", "10")]), 0)).toEqual([code]);
  });

  it("area must be > 0 and production >= 0, zero production is a warning", () => {
    expect(codes(run([line("T-1", "5", "0", "10")]), 0)).toEqual(["NOT_POSITIVE"]);
    expect(codes(run([line("T-1", "5", "0.01", "-1")]), 0)).toEqual(["NEGATIVE"]);
    const r = run([line("T-1", "5", "0.01", "0")]);
    expect(r.canCommit).toBe(true);
    expect(r.rows[0]!.warnings.map((w) => w.code)).toEqual(["ZERO_PRODUCTION"]);
    expect(r.warningRows).toBe(1);
  });

  it("rejects unit and period conflicts with the dataset", () => {
    expect(codes(run([line("T-1", "5", "0.01", "10", { pu: "nuts/year" })]), 0)).toEqual(["UNIT_MISMATCH"]);
    expect(codes(run([line("T-1", "5", "0.01", "10", { au: "m2" })]), 0)).toEqual(["UNIT_MISMATCH"]);
    expect(codes(run([line("T-1", "5", "0.01", "10", { period: "2023" })]), 0)).toEqual(["PERIOD_MISMATCH"]);
  });

  it("rejects duplicate id+period inside the file and against existing rows (any status)", () => {
    const r = run([line("T-1", "5", "0.01", "10"), line("T-1", "6", "0.02", "11")]);
    expect(r.rows[0]!.valid).toBe(true);
    expect(codes(r, 1)).toEqual(["DUPLICATE_ID"]);
    expect(r.canCommit).toBe(false);

    const existing: ExistingObservation[] = [
      { observationCode: "T-9", periodKey: dataset.periodKey, treeAgeYears: "5", areaHa: "1", production: "1", rowStatus: "archived" },
    ];
    expect(codes(run([line("T-9", "7", "0.5", "3")], existing), 0)).toEqual(["DUPLICATE_ID"]);
  });

  it("identical numbers under a different id are flagged, not rejected", () => {
    const existing: ExistingObservation[] = [
      { observationCode: "T-1", periodKey: dataset.periodKey, treeAgeYears: "18", areaHa: "0.006", production: "260", rowStatus: "included" },
    ];
    const r = run([line("T-2", "18", "0.0060", "260"), line("T-3", "18", "0.006", "260.0")], existing);
    expect(r.canCommit).toBe(true);
    expect(r.rows[0]!.warnings.map((w) => w.code)).toEqual(["IDENTICAL_VALUES"]);
    expect(r.rows[1]!.warnings.map((w) => w.code)).toEqual(["IDENTICAL_VALUES"]);
  });

  it("one invalid row blocks the whole batch", () => {
    const r = run([line("T-1", "5", "0.01", "10"), line("T-2", "x", "0.01", "10")]);
    expect(r.validRows).toBe(1);
    expect(r.invalidRows).toBe(1);
    expect(r.canCommit).toBe(false);
  });

  it("enforces the active observation cap", () => {
    const existing: ExistingObservation[] = Array.from({ length: MAX_ACTIVE_OBSERVATIONS - 1 }, (_, i) => ({
      observationCode: `E-${i}`,
      periodKey: dataset.periodKey,
      treeAgeYears: String(i + 1),
      areaHa: "1",
      production: "1",
      rowStatus: "included" as const,
    }));
    const r = run([line("N-1", "5", "0.01", "10"), line("N-2", "6", "0.02", "11")], existing);
    expect(r.fileErrors.map((e) => e.code)).toEqual(["CAP_EXCEEDED"]);
    expect(r.canCommit).toBe(false);
    expect(run([line("N-1", "5", "0.01", "10")], existing).canCommit).toBe(true);
  });

  it("accepts a BOM and CRLF, rejects a bad code and a wrong column count", () => {
    const r = validateImport({ csv: "\ufeff" + H + "\r\n" + line("T-1", "5", "0.01", "10") + "\r\n", dataset, existing: [] });
    expect(r.canCommit).toBe(true);
    expect(codes(run([line("=cmd", "5", "0.01", "10")]), 0)).toEqual(["BAD_CODE"]);
    expect(codes(run(["T-1,annual-as-reported,5"]), 0)).toEqual(["COLUMN_COUNT"]);
  });
});
