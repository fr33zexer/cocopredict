import { getViewer } from "@/server/auth/viewer";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { readSmallJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { predict } from "@/server/prediction/service";

/** Public for the demo dataset. Changes nothing, but still requires a same-origin JSON request. */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request.headers, "predict");
    const body = await readSmallJson(request);
    return Response.json(await predict(await getViewer(), body), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
