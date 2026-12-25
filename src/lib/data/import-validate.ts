import { parseCsv } from "./csv";

/**
 * Pure validation of an observation CSV against a dataset definition. Used twice with the same
 * code: by the preview (no write) and again inside the commit transaction (authoritative).
 * It never rewrites, rounds, converts or imputes a value.
 */

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_ACTIVE_OBSERVATIONS = 500;
export const MAX_FILE_ROWS = 1000;

export const IMPORT_REQUIRED_COLUMNS = [
  "observation_code",
  "period_key",
  "tree_age_years",
  "area_ha",
  "production",
  "production_unit",
  "area_unit",
] as const;
export const IMPORT_OPTIONAL_COLUMNS = ["source_locator", "notes"] as const;
export const IMPORT_HEADER = [...IMPORT_REQUIRED_COLUMNS, ...IMPORT_OPTIONAL_COLUMNS] as const;

export type DatasetDefinition = { productionUnit: string; areaUnit: string; periodKey: string };

export type ExistingObservation = {
  observationCode: string;
  periodKey: string;
  treeAgeYears: string;
  areaHa: string;
  production: string;
  rowStatus: "included" | "excluded" | "archived";
};

export type IssueCode =
  | "EMPTY_FILE"
  | "NO_DATA_ROWS"
  | "BAD_CSV"
  | "WRONG_SEPARATOR"
  | "MISSING_COLUMN"
  | "UNKNOWN_COLUMN"
  | "DUPLICATE_COLUMN"
  | "TOO_MANY_ROWS"
  | "CAP_EXCEEDED"
  | "COLUMN_COUNT"
  | "MISSING_VALUE"
  | "BAD_CODE"
  | "DECIMAL_COMMA"
  | "NOT_NUMERIC"
  | "NOT_FINITE"
  | "NOT_POSITIVE"
  | "NEGATIVE"
  | "UNIT_MISMATCH"
  | "PERIOD_MISMATCH"
  | "DUPLICATE_ID"
  | "TOO_LONG"
  | "ZERO_PRODUCTION"
  | "IDENTICAL_VALUES";

export type Issue = { code: IssueCode; message: string; column?: string };

export type ParsedRow = {
  line: number;
  observationCode: string;
  periodKey: string;
  treeAgeYears: string;
  areaHa: string;
  production: string;
  sourceLocator: string | null;
  notes: string | null;
};

export type RowReport = {
  line: number;
  observationCode: string;
  valid: boolean;
  errors: Issue[];
  warnings: Issue[];
  values: { treeAgeYears: string; areaHa: string; production: string };
  /** Present only for valid rows: exactly what a commit would insert. */
  row?: ParsedRow;
};

export type ImportReport = {
  fileErrors: Issue[];
  columns: string[];
  rows: RowReport[];
  totalRows: number;
  validRows: number;
  invalidRows: number;
  warningRows: number;
  activeBefore: number;
  canCommit: boolean;
};

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;

const err = (code: IssueCode, message: string, column?: string): Issue => ({ code, message, column });

/** Canonical numeric text used only to compare values (never stored). */
function canon(s: string): string {
  const n = Number(s);
  return Number.isFinite(n) ? String(n) : s;
}

function parseNumber(raw: string, column: string, rule: "positive" | "nonnegative"): { value?: string; error?: Issue } {
  const s = raw.trim();
  if (s === "") return { error: err("MISSING_VALUE", `${column}: nilai kosong.`, column) };
  if (s.includes(",")) {
    return { error: err("DECIMAL_COMMA", `${column}: "${s}" memakai koma. Gunakan titik sebagai pemisah desimal (contoh 0.0125) tanpa pemisah ribuan.`, column) };
  }
  if (!NUMBER_RE.test(s) || s.length > 24) {
    return { error: err("NOT_NUMERIC", `${column}: "${s.slice(0, 30)}" bukan angka desimal biasa (tanpa eksponen, spasi, atau teks).`, column) };
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return { error: err("NOT_FINITE", `${column}: angkanya terlalu besar.`, column) };
  if (rule === "positive" && n <= 0) {
    return { error: err("NOT_POSITIVE", `${column}: harus lebih besar dari 0 (nilai: ${s}).`, column) };
  }
  if (rule === "nonnegative" && n < 0) {
    return { error: err("NEGATIVE", `${column}: tidak boleh negatif (nilai: ${s}).`, column) };
  }
  return { value: s };
}

export type ValidateInput = {
  csv: string;
  dataset: DatasetDefinition;
  existing: readonly ExistingObservation[];
};

export function validateImport({ csv, dataset, existing }: ValidateInput): ImportReport {
  const base: ImportReport = {
    fileErrors: [],
    columns: [],
    rows: [],
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    warningRows: 0,
    activeBefore: existing.filter((e) => e.rowStatus === "included").length,
    canCommit: false,
  };
  const fail = (...issues: Issue[]): ImportReport => ({ ...base, fileErrors: issues });

  let text = csv;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // UTF-8 BOM written by Excel
  if (text.trim() === "") return fail(err("EMPTY_FILE", "Berkas kosong."));

  const firstLine = text.split(/\r?\n/, 1)[0]!;
  if (!firstLine.includes(",") && (firstLine.includes(";") || firstLine.includes("\t"))) {
    return fail(err("WRONG_SEPARATOR", "Pemisah kolom harus koma (,). Berkas ini tampak memakai titik koma atau tab."));
  }

  const parsed = parseCsv(text);
  if (!parsed.ok) return fail(err("BAD_CSV", `Baris ${parsed.line}: ${parsed.message}`));
  const [headerRow, ...dataRows] = parsed.rows;
  if (!headerRow) return fail(err("EMPTY_FILE", "Berkas kosong."));

  // Header names are echoed in messages and in the report: cap their length (an upload can be 2 MB of one cell).
  const header = headerRow.cells.map((h) => h.trim().slice(0, 64));
  if (headerRow.cells.length > 64) return fail(err("BAD_CSV", `Header berisi ${headerRow.cells.length} kolom. Maksimal 64.`));
  const headerIssues: Issue[] = [];
  const seen = new Set<string>();
  for (const h of header) {
    if (seen.has(h)) headerIssues.push(err("DUPLICATE_COLUMN", `Kolom "${h}" muncul lebih dari sekali.`, h));
    seen.add(h);
    if (!(IMPORT_HEADER as readonly string[]).includes(h)) {
      headerIssues.push(err("UNKNOWN_COLUMN", `Kolom "${h}" tidak dikenal. Kolom yang diterima: ${IMPORT_HEADER.join(", ")}.`, h));
    }
  }
  for (const c of IMPORT_REQUIRED_COLUMNS) {
    if (!seen.has(c)) headerIssues.push(err("MISSING_COLUMN", `Kolom wajib "${c}" tidak ada.`, c));
  }
  if (headerIssues.length > 0) return { ...fail(...headerIssues), columns: header };
  base.columns = header;

  if (dataRows.length === 0) return fail(err("NO_DATA_ROWS", "Berkas hanya berisi header, tanpa baris data."));
  if (dataRows.length > MAX_FILE_ROWS) {
    return fail(err("TOO_MANY_ROWS", `Berkas berisi ${dataRows.length} baris data. Batas per berkas ${MAX_FILE_ROWS}.`));
  }

  const idx = (c: string) => header.indexOf(c);
  const iCode = idx("observation_code");
  const iPeriod = idx("period_key");
  const iAge = idx("tree_age_years");
  const iArea = idx("area_ha");
  const iProd = idx("production");
  const iPU = idx("production_unit");
  const iAU = idx("area_unit");
  const iLoc = idx("source_locator");
  const iNotes = idx("notes");

  const existingByKey = new Map(existing.map((e) => [`${e.observationCode}\u0000${e.periodKey}`, e]));
  const existingByValues = new Map<string, string>();
  for (const e of existing) {
    if (e.rowStatus === "archived") continue;
    const k = `${canon(e.treeAgeYears)}|${canon(e.areaHa)}|${canon(e.production)}`;
    if (!existingByValues.has(k)) existingByValues.set(k, e.observationCode);
  }
  const fileKeys = new Map<string, number>();
  const fileValues = new Map<string, string>();

  const rows: RowReport[] = dataRows.map(({ line, cells }) => {
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const cell = (i: number) => (i >= 0 ? (cells[i] ?? "") : "");
    const code = cell(iCode).trim();
    const values = { treeAgeYears: cell(iAge).trim(), areaHa: cell(iArea).trim(), production: cell(iProd).trim() };

    if (cells.length !== header.length) {
      errors.push(err("COLUMN_COUNT", `Jumlah kolom ${cells.length}, seharusnya ${header.length}.`));
      return { line, observationCode: code, valid: false, errors, warnings, values };
    }

    if (code === "") errors.push(err("MISSING_VALUE", "observation_code: nilai kosong.", "observation_code"));
    else if (!CODE_RE.test(code)) {
      errors.push(err("BAD_CODE", `observation_code "${code.slice(0, 40)}": hanya huruf, angka, titik, garis bawah dan tanda hubung (maks 64, diawali huruf atau angka).`, "observation_code"));
    }

    const period = cell(iPeriod).trim();
    if (period === "") errors.push(err("MISSING_VALUE", "period_key: nilai kosong.", "period_key"));
    else if (period !== dataset.periodKey) {
      errors.push(err("PERIOD_MISMATCH", `period_key "${period.slice(0, 40)}" tidak sama dengan periode dataset "${dataset.periodKey}".`, "period_key"));
    }

    const pu = cell(iPU).trim();
    if (pu === "") errors.push(err("MISSING_VALUE", "production_unit: nilai kosong.", "production_unit"));
    else if (pu !== dataset.productionUnit) {
      errors.push(err("UNIT_MISMATCH", `production_unit "${pu.slice(0, 40)}" tidak sama dengan satuan produksi dataset "${dataset.productionUnit}". Tidak ada konversi otomatis.`, "production_unit"));
    }
    const au = cell(iAU).trim();
    if (au === "") errors.push(err("MISSING_VALUE", "area_unit: nilai kosong.", "area_unit"));
    else if (au !== dataset.areaUnit) {
      errors.push(err("UNIT_MISMATCH", `area_unit "${au.slice(0, 40)}" tidak sama dengan satuan luas dataset "${dataset.areaUnit}". Tidak ada konversi otomatis.`, "area_unit"));
    }

    const age = parseNumber(cell(iAge), "tree_age_years", "positive");
    const area = parseNumber(cell(iArea), "area_ha", "positive");
    const prod = parseNumber(cell(iProd), "production", "nonnegative");
    for (const r of [age, area, prod]) if (r.error) errors.push(r.error);

    const locator = iLoc >= 0 ? cell(iLoc).trim() : "";
    const notes = iNotes >= 0 ? cell(iNotes).trim() : "";
    if (locator.length > 240) errors.push(err("TOO_LONG", "source_locator: maksimal 240 karakter.", "source_locator"));
    if (notes.length > 500) errors.push(err("TOO_LONG", "notes: maksimal 500 karakter.", "notes"));

    // Identity checks only make sense for a well-formed key.
    if (code !== "" && CODE_RE.test(code) && period !== "") {
      const key = `${code}\u0000${period}`;
      const prior = existingByKey.get(key);
      if (prior) {
        errors.push(err("DUPLICATE_ID", `ID "${code}" pada periode "${period}" sudah ada di dataset (status ${prior.rowStatus}).`, "observation_code"));
      }
      const firstSeen = fileKeys.get(key);
      if (firstSeen !== undefined) {
        errors.push(err("DUPLICATE_ID", `ID "${code}" pada periode "${period}" muncul lagi (pertama di baris ${firstSeen}).`, "observation_code"));
      } else {
        fileKeys.set(key, line);
      }
    }

    if (errors.length === 0) {
      if (Number(prod.value) === 0) {
        warnings.push(err("ZERO_PRODUCTION", "production bernilai 0. Pastikan ini produksi nol yang sebenarnya, bukan data hilang.", "production"));
      }
      const vk = `${canon(age.value!)}|${canon(area.value!)}|${canon(prod.value!)}`;
      const other = fileValues.get(vk) ?? existingByValues.get(vk);
      if (other && other !== code) {
        warnings.push(err("IDENTICAL_VALUES", `Angka umur, luas dan produksi identik dengan baris "${other}" (ID berbeda). Ditandai untuk ditinjau, bukan dianggap duplikat.`));
      }
      fileValues.set(vk, fileValues.get(vk) ?? code);
      return {
        line,
        observationCode: code,
        valid: true,
        errors,
        warnings,
        values,
        row: {
          line,
          observationCode: code,
          periodKey: period,
          treeAgeYears: age.value!,
          areaHa: area.value!,
          production: prod.value!,
          sourceLocator: locator === "" ? null : locator,
          notes: notes === "" ? null : notes,
        },
      };
    }
    return { line, observationCode: code, valid: false, errors, warnings, values };
  });

  const validRows = rows.filter((r) => r.valid).length;
  const fileErrors: Issue[] = [];
  if (base.activeBefore + validRows > MAX_ACTIVE_OBSERVATIONS) {
    fileErrors.push(
      err(
        "CAP_EXCEEDED",
        `Dataset akan berisi ${base.activeBefore + validRows} baris data aktif. Batas ${MAX_ACTIVE_OBSERVATIONS} (saat ini ${base.activeBefore} aktif).`,
      ),
    );
  }
  const invalidRows = rows.length - validRows;
  return {
    ...base,
    fileErrors,
    rows,
    totalRows: rows.length,
    validRows,
    invalidRows,
    warningRows: rows.filter((r) => r.valid && r.warnings.length > 0).length,
    canCommit: fileErrors.length === 0 && invalidRows === 0 && validRows > 0,
  };
}

export function importTemplateCsv(): string {
  return IMPORT_HEADER.join(",") + "\n";
}
