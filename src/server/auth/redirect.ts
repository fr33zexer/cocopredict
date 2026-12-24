/**
 * Accepts only same-site relative paths for post-login redirects, so the login page cannot
 * be used as an open redirect (`//evil.example`, `/\evil.example`, `https://...`).
 */
export function safeNextPath(raw: FormDataEntryValue | string | null | undefined, fallback = "/app"): string {
  if (typeof raw !== "string") return fallback;
  if (!raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f]/.test(raw)) return fallback;
  return raw;
}
