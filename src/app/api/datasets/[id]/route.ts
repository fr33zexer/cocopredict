import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { getAccessibleDataset } from "@/server/datasets/service";
import { HttpError } from "@/server/http/errors";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const viewer = await getViewer();
    const dataset = await getAccessibleDataset(viewer, id);
    // A private dataset and a missing one are indistinguishable on purpose.
    if (!dataset) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return NextResponse.json({ dataset });
  } catch (e) {
    return errorResponse(e);
  }
}
