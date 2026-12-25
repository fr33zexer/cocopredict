import "server-only";
import { assertJsonContentType, assertSameOrigin } from "../auth/origin";
import { HttpError } from "./errors";
import { MAX_IMPORT_BYTES } from "@/lib/data/import-validate";

/** Same-origin and JSON checks for a mutating Route Handler, then the parsed body (null if malformed). */
export async function readMutationJson(request: Request): Promise<unknown> {
  assertSameOrigin(request);
  assertJsonContentType(request);
  return (await request.json().catch(() => null)) ?? {};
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

export const MAX_JSON_BYTES = 4096;

/** readMutationJson for small request bodies: anything over MAX_JSON_BYTES is refused with 413. */
export async function readSmallJson(request: Request): Promise<unknown> {
  assertSameOrigin(request);
  assertJsonContentType(request);
  const bytes = await readCapped(request, MAX_JSON_BYTES,
    () => new HttpError(413, "BODY_TOO_LARGE", "Isi permintaan terlalu besar."));
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) ?? {};
  } catch {
    return {};
  }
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
