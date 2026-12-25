import { getViewer } from "@/server/auth/viewer";
import { getAccessibleDataset } from "@/server/datasets/service";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { HttpError } from "@/server/http/errors";
import { csvResponse } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";
import { importTemplateCsv } from "@/lib/data/import-validate";

export const dynamic = "force-dynamic";

/** Header-only template (no example rows, so no sample value can be imported by mistake). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await enforceRateLimit(request.headers, "read");
    const { id } = await ctx.params;
    const dataset = await getAccessibleDataset(await getViewer(), id);
    if (!dataset) throw new HttpError(404, "NOT_FOUND", "Dataset tidak ditemukan.");
    return csvResponse(importTemplateCsv(), `${dataset.slug}-template-impor.csv`);
  } catch (e) {
    return errorResponse(e);
  }
}
