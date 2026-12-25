/**
 * Deadline and single retry for idempotent READ queries. Mutations never go through here:
 * after a lost connection their outcome is unknown, so repeating one could apply it twice.
 */
export const READ_TIMEOUT_MS = 12_000;

/** postgres.js, Node socket and SQLSTATE codes that mean the connection failed, not the query. */
const CONNECTION_CODES = new Set([
  "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED",
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN",
  "08000", "08003", "08006", "57P01",
  "READ_TIMEOUT",
]);

export function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_CODES.has(code);
}

async function withDeadline<T>(work: PromiseLike<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("Database read timed out."), { code: "READ_TIMEOUT" })), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runRead<T>(query: () => PromiseLike<T>, reconnect: () => void, ms = READ_TIMEOUT_MS): Promise<T> {
  try {
    return await withDeadline(query(), ms);
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    reconnect();
    return withDeadline(query(), ms);
  }
}
