import { NextResponse } from "next/server";
import { commitImport } from "@/server/datasets/import";
import { readCsvBody, searchParamsObject } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Admin only. Raw CSV body plus `?expectedRevision=N`. Re-validated on the server; all rows or nothing. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const bytes = await readCsvBody(request);
    const raw = searchParamsObject(request).expectedRevision;
    const result = await commitImport(id, bytes, { expectedRevision: raw === undefined ? (undefined as never) : Number(raw) });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
