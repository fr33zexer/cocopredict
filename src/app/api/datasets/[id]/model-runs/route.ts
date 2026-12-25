import { getViewer } from "@/server/auth/viewer";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { readMutationJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { requestTraining, studio } from "@/server/modeling/service";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Context) {
  try {
    const { id } = await ctx.params;
    await enforceRateLimit(request.headers, "read");
    const run = new URL(request.url).searchParams.get("run") ?? undefined;
    return Response.json(await studio(await getViewer(), id, run), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, ctx: Context) {
  try {
    const { id } = await ctx.params;
    await enforceRateLimit(request.headers, "train");
    const run = await requestTraining(id, await readMutationJson(request));
    return Response.json({ run }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
