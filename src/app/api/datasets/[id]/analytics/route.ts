import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { getAnalytics } from "@/server/datasets/insights";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await enforceRateLimit(request.headers, "read");
    const { id } = await ctx.params;
    const analytics = await getAnalytics(await getViewer(), id);
    if (!analytics) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return NextResponse.json(analytics);
  } catch (e) {
    return errorResponse(e);
  }
}
