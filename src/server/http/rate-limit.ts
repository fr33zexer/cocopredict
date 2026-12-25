import "server-only";
import { createHmac } from "node:crypto";
import { getSql } from "../db/client";
import { RateLimitError } from "./errors";

/** Requests allowed per client address in one fixed window. */
export const RATE_LIMITS = {
  predict: { limit: 30, windowSeconds: 60 },
  login: { limit: 10, windowSeconds: 900 }, // failed attempts: a successful login is given back
  read: { limit: 240, windowSeconds: 60 },
  export: { limit: 20, windowSeconds: 60 },
  train: { limit: 20, windowSeconds: 60 },
} as const;

export type Bucket = keyof typeof RATE_LIMITS;

/**
 * Vercel overwrites x-real-ip and x-forwarded-for with the real client address. Without such a
 * proxy in front (local `next start`) a client can choose these values.
 */
export function clientAddress(headers: Headers): string {
  return headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** HMAC keyed with a server-only secret: a plain hash of an IPv4 address can be brute forced. */
export function addressHash(address: string, secret = process.env.DATABASE_URL ?? ""): string {
  return createHmac("sha256", "cocopredict-rate-limit:" + secret).update(address).digest("hex");
}

/** Counts one request and throws 429 once the window is full. Atomic across server instances. */
export async function enforceRateLimit(headers: Headers, bucket: Bucket): Promise<void> {
  const { limit, windowSeconds } = RATE_LIMITS[bucket];
  const sql = getSql();
  const expired = sql`r.window_start <= now() - make_interval(secs => ${windowSeconds})`;
  const [row] = await sql<{ hits: number; retryAfter: number }[]>`
    insert into app.rate_limits as r (bucket, key_hash, hits)
    values (${bucket}, ${addressHash(clientAddress(headers))}, 1)
    on conflict (bucket, key_hash) do update set
      window_start = case when ${expired} then now() else r.window_start end,
      hits = case when ${expired} then 1 else least(r.hits, ${limit}) + 1 end
    returning hits,
      greatest(1, ceil(extract(epoch from r.window_start + make_interval(secs => ${windowSeconds}) - now())))::int as "retryAfter"`;
  // Occasional housekeeping so old windows do not pile up.
  if (Math.random() < 0.01) await sql`delete from app.rate_limits where window_start < now() - interval '1 day'`;
  if (row!.hits > limit) throw new RateLimitError(row!.retryAfter);
}

/** Returns one unit, used so that successful logins do not count as attempts. */
export async function refundRateLimit(headers: Headers, bucket: Bucket): Promise<void> {
  await getSql()`
    update app.rate_limits set hits = greatest(hits - 1, 0)
    where bucket = ${bucket} and key_hash = ${addressHash(clientAddress(headers))}`;
}
