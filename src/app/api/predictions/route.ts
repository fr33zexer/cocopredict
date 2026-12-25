import { enforceRateLimit } from "@/server/http/rate-limit";
import { readSmallJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { listPredictions, savePredictions } from "@/server/prediction/service";

export async function GET(request: Request) {
  try {
    await enforceRateLimit(request.headers, "read");
    const page = new URL(request.url).searchParams.get("page") ?? undefined;
    return Response.json(await listPredictions(page), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    return Response.json(await savePredictions(await readSmallJson(request)), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
