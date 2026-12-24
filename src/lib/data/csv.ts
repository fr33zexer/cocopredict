/**
 * Pure CSV helpers (no I/O, no server-only import): RFC 4180 style parsing for imports and
 * serialization with spreadsheet formula-injection protection for exports.
 */

export type CsvParseResult =
  | { ok: true; rows: Array<{ line: number; cells: string[] }> }
  | { ok: false; line: number; message: string };

/**
 * Parses comma separated text. Quoted fields may contain commas, doubled quotes and line breaks.
 * Fully empty lines are skipped (their line numbers are still counted). The delimiter is always a
 * comma: choosing another one is a validation concern handled by the caller, not guessed here.
 */
export function parseCsv(text: string): CsvParseResult {
  const rows: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;
  let line = 1;
  let rowLine = 1;
  let quoteLine = 1;

  const endField = () => {
    cells.push(field);
    field = "";
    fieldWasQuoted = false;
  };
  const endRow = () => {
    endField();
    const empty = cells.length === 1 && cells[0] === "";
    if (!empty) rows.push({ line: rowLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (field !== "" || fieldWasQuoted) {
        return { ok: false, line, message: "Tanda kutip muncul di tengah nilai. Bungkus seluruh nilai dengan kutip ganda." };
      }
      inQuotes = true;
      fieldWasQuoted = true;
      quoteLine = line;
    } else if (ch === ",") {
      endField();
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else if (ch === "\n") {
      endRow();
      line++;
      rowLine = line;
    } else {
      if (fieldWasQuoted) {
        return { ok: false, line, message: "Ada karakter setelah kutip penutup. Pisahkan kolom dengan koma." };
      }
      field += ch;
    }
  }
  if (inQuotes) return { ok: false, line: quoteLine, message: "Tanda kutip pembuka tidak pernah ditutup." };
  if (field !== "" || fieldWasQuoted || cells.length > 0) endRow();
  return { ok: true, rows };
}

const FORMULA_LEAD = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * Neutralizes spreadsheet formula injection: a cell whose first character is one of
 * = + - @ TAB CR is prefixed with an apostrophe so Excel and Sheets treat it as text.
 */
export function neutralizeFormula(value: string): string {
  return value.length > 0 && FORMULA_LEAD.has(value[0]!) ? `'${value}` : value;
}

/** One CSV cell: formula-neutralized, then quoted when it contains a delimiter, quote or line break. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const safe = neutralizeFormula(String(value));
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>): string {
  const lines = [header.map(csvCell).join(",")];
  for (const r of rows) lines.push(r.map(csvCell).join(","));
  return lines.join("\n") + "\n";
}
