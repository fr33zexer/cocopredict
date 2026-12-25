import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { isConnectionError } from "../db/retry";
import { HttpError, RateLimitError } from "./errors";

/** Maps any thrown value to a safe JSON response. Never leaks stack traces or driver messages. */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) {
    return NextResponse.json(
      { error: { code: e.code, message: e.message, ...(e.details !== undefined ? { details: e.details } : {}) } },
      {
        status: e.status,
        ...(e instanceof RateLimitError ? { headers: { "Retry-After": String(e.retryAfterSeconds) } } : {}),
      },
    );
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_FAILED",
          message: "Input tidak valid.",
          issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 422 },
    );
  }
  const name = e instanceof Error ? e.name : "UnknownError";
  const code = (e as { code?: string } | null)?.code;
  console.error(`[api] unhandled ${name}${code ? ` (${code})` : ""}`);
  if (isConnectionError(e)) {
    return NextResponse.json(
      { error: { code: "DB_UNAVAILABLE", message: "Database sedang tidak terjangkau. Muat ulang halaman sebentar lagi dan periksa datanya sebelum mengulang." } },
      { status: 503 },
    );
  }
  return NextResponse.json({ error: { code: "INTERNAL", message: "Terjadi kesalahan pada server." } }, { status: 500 });
}
