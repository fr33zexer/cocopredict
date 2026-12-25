import "server-only";
import { assertJsonContentType, assertSameOrigin } from "../auth/origin";
import { HttpError } from "./errors";
import { MAX_IMPORT_BYTES } from "@/lib/data/import-validate";

export const MAX_JSON_BYTES = 4096;
/** Admin forms carry a few long text fields. */
export const MAX_ADMIN_JSON_BYTES = 32 * 1024;

/**
 * Same-origin and JSON checks for a mutating Route Handler, then the parsed body ({} if malformed).
 * The body is size capped before it is parsed, because this runs before authorization.
 */
export async function readMutationJson(request: Request, max = MAX_ADMIN_JSON_BYTES): Promise<unknown> {
  assertSameOrigin(request);
  assertJsonContentType(request);
  const bytes = await readCapped(request, max,
    () => new HttpError(413, "BODY_TOO_LARGE", "Isi permintaan terlalu besar."));
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) ?? {};
  } catch {
    return {};
  }
}

/** readMutationJson for the small prediction bodies. */
export function readSmallJson(request: Request): Promise<unknown> {
  return readMutationJson(request, MAX_JSON_BYTES);
}

/** Same-origin check only, for bodiless mutations (DELETE). */
export function guardMutation(request: Request): void {
  assertSameOrigin(request);
}

/**
 * Reads a CSV upload body with a hard size cap. The Content-Length header is checked first and the
 * stream is cut as soon as it exceeds the cap, so an oversized file is never fully buffered or parsed.
 */
export async function readCsvBody(request: Request): Promise<Uint8Array> {
  assertSameOrigin(request);
  const ct = request.headers.get("content-type") ?? "";
  if (!/^text\/(csv|plain)(\s*;|$)/i.test(ct)) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type harus text/csv.");
  }
  return readCapped(request, MAX_IMPORT_BYTES,
    () => new HttpError(413, "FILE_TOO_LARGE", `Berkas melebihi batas ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`));
}

async function readCapped(request: Request, max: number, tooLarge: () => HttpError): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw tooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export function searchParamsObject(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams);
}

export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
