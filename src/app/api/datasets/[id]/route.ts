import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { getDatasetDetail, updateDatasetMetadata } from "@/server/datasets/service";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { readMutationJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  try {
    await enforceRateLimit(request.headers, "read");
    const { id } = await ctx.params;
    const viewer = await getViewer();
    const dataset = await getDatasetDetail(viewer, id);
    // A private dataset and a missing one are indistinguishable on purpose.
    if (!dataset) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return NextResponse.json({ dataset });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Admin only: edit metadata of a user dataset. */
export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await readMutationJson(request);
    const dataset = await updateDatasetMetadata(id, body as Parameters<typeof updateDatasetMetadata>[1]);
    return NextResponse.json({ dataset });
  } catch (e) {
    return errorResponse(e);
  }
}
