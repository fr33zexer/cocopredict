import { HttpError } from "../http/errors";

export type OriginCheckInput = {
  origin: string | null;
  host: string | null;
  forwardedHost?: string | null;
  secFetchSite?: string | null;
  siteUrl?: string | null;
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-authenticated Route Handlers that change state.
 * Server Actions already get a same-origin check from Next.js; this helper covers
 * `route.ts` handlers. A mutating request must carry an Origin header whose host
 * equals the request host (or the configured site URL), and must not be flagged
 * `Sec-Fetch-Site: cross-site`.
 */
export function checkOrigin(input: OriginCheckInput): { ok: true } | { ok: false; reason: string } {
  if (!input.origin) return { ok: false, reason: "Origin header is missing" };
  let originHost: string;
  try {
    originHost = new URL(input.origin).host.toLowerCase();
  } catch {
    return { ok: false, reason: "Origin header is malformed" };
  }
  if (input.secFetchSite === "cross-site") return { ok: false, reason: "Cross-site request" };

  const allowed = new Set<string>();
  if (input.host) allowed.add(input.host.toLowerCase());
  if (input.forwardedHost) allowed.add(input.forwardedHost.split(",")[0]!.trim().toLowerCase());
  if (input.siteUrl) {
    try {
      allowed.add(new URL(input.siteUrl).host.toLowerCase());
    } catch {
      // ignore a malformed site URL
    }
  }
  return allowed.has(originHost) ? { ok: true } : { ok: false, reason: "Origin does not match host" };
}

/** Throws 403 unless a mutating request is same-origin. Safe methods pass. */
export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  const r = checkOrigin({
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
  });
  if (!r.ok) throw new HttpError(403, "BAD_ORIGIN", "Permintaan ditolak: asal permintaan tidak valid.");
}

/** Throws 415 unless the body is declared as JSON. */
export function assertJsonContentType(request: Request): void {
  const ct = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(ct)) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type harus application/json.");
  }
}
