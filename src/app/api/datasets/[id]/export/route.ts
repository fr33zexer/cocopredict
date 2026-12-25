import { z } from "zod";
import { getViewer } from "@/server/auth/viewer";
import { exportDataset } from "@/server/datasets/insights";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { csvResponse, searchParamsObject } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

const querySchema = z.object({ scope: z.enum(["active", "all"]).default("active") });

/** `?scope=active` (default) or `?scope=all`. A private dataset is a 404 for everyone but an admin. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await enforceRateLimit(request.headers, "export");
    const { id } = await ctx.params;
    const { scope } = querySchema.parse(searchParamsObject(request));
    const out = await exportDataset(await getViewer(), id, scope);
    if (!out) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return csvResponse(out.csv, out.filename);
  } catch (e) {
    return errorResponse(e);
  }
}
