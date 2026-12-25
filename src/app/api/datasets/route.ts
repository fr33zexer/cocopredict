import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { createPrivateDataset, listAccessibleDatasets } from "@/server/datasets/service";
import { enforceRateLimit } from "@/server/http/rate-limit";
import { readMutationJson } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Guests see public datasets only; an admin also sees private ones. */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request.headers, "read");
    const viewer = await getViewer();
    return NextResponse.json({ datasets: await listAccessibleDatasets(viewer) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Admin only. Same-origin + JSON enforced here; authorization is enforced in the service. */
export async function POST(request: Request) {
  try {
    const body = await readMutationJson(request);
    const dataset = await createPrivateDataset(body as Parameters<typeof createPrivateDataset>[0]);
    return NextResponse.json({ dataset }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
