import { readMutationJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { activateModel } from "@/server/modeling/service";

type Context = { params: Promise<{ id: string; runId: string }> };

export async function POST(request: Request, ctx: Context) {
  try {
    const { id, runId } = await ctx.params;
    return Response.json(await activateModel(id, runId, await readMutationJson(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
