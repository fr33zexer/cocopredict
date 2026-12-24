import { NextResponse } from "next/server";
import { archiveDataset } from "@/server/datasets/service";
import { readMutationJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Admin only: soft-archive a user dataset. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const body = await readMutationJson(request);
    const dataset = await archiveDataset(id, body as Parameters<typeof archiveDataset>[1]);
    return NextResponse.json({ dataset });
  } catch (e) {
    return errorResponse(e);
  }
}
