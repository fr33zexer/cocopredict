import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { readMutationJson, searchParamsObject } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { addObservation, listObservations } from "@/server/datasets/observations";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Paginated and filterable. Private datasets are invisible to everyone but an admin (404). */
export async function GET(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    await enforceRateLimit(request.headers, "read");
    const viewer = await getViewer();
    const page = await listObservations(viewer, id, searchParamsObject(request));
    if (!page) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return NextResponse.json(page);
  } catch (e) {
    return errorResponse(e);
  }
}

/** Admin only: add one manual observation to a user dataset. */
export async function POST(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const body = await readMutationJson(request);
    const result = await addObservation(id, body as Parameters<typeof addObservation>[1]);
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
