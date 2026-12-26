/**
 * Display formatting only (Indonesian locale: decimal comma, dot for thousands).
 * Values passed in are raw numbers; nothing here is used for calculation or storage.
 */
const idNumber = (maximumFractionDigits: number, minimumFractionDigits = 0) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits, minimumFractionDigits });

export function formatNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "tidak terdefinisi";
  // Intl uses U+2212 only for some locales; keep a plain hyphen-minus so copied values parse.
  return idNumber(digits).format(value).replace("\u2212", "-");
}

export function formatWib(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(date) + " WIB";
}

/** The demo dataset is stored with a "(demo, provisional)" suffix; pages state that status separately. */
export function displayName(name: string): string {
  return name.replace(/\s*\(demo, provisional\)$/, "");
}

export function formatInteger(value: number): string {
  return formatNumber(value, 0);
}

/** One sentence on the LOOCV R² of the model in use; empty when R² is not a meaningful positive share. */
export function explainedVariation(r2: number): string {
  if (!Number.isFinite(r2) || r2 <= 0) return "";
  return `Model menjelaskan sekitar ${formatNumber(r2 * 100, 0)}% variasi produksi pada validasi silang (R² ${idNumber(3, 3).format(r2)}). `;
}
