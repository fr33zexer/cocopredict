import { NextResponse } from "next/server";
import { previewImport } from "@/server/datasets/import";
import { readCsvBody } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Admin only. Body is the raw CSV (text/csv, max 2 MB). Writes nothing. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const bytes = await readCsvBody(request);
    return NextResponse.json(await previewImport(id, bytes));
  } catch (e) {
    return errorResponse(e);
  }
}
