import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { listDataEvents } from "@/server/datasets/insights";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { searchParamsObject } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Audit trail (newest first). The actor id is never included. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await enforceRateLimit(request.headers, "read");
    const { id } = await ctx.params;
    const page = await listDataEvents(await getViewer(), id, searchParamsObject(request));
    if (!page) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return NextResponse.json(page);
  } catch (e) {
    return errorResponse(e);
  }
}
