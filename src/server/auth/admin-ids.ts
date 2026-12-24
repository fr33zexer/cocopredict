const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Parses the ADMIN_USER_IDS allowlist (comma separated UUIDs).
 * Fails closed: empty or missing input means nobody is admin, and malformed
 * entries are ignored rather than matched loosely.
 */
export function parseAdminIds(raw: string | undefined): ReadonlySet<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => UUID.test(s)),
  );
}

/** Reads the allowlist at call time so tests and runtime changes are honoured. */
export function isAdminUserId(userId: string | null | undefined, raw = process.env.ADMIN_USER_IDS): boolean {
  if (!userId) return false;
  return parseAdminIds(raw).has(userId.trim().toLowerCase());
}
