import { NextResponse } from "next/server";
import { assertJsonContentType, assertSameOrigin } from "@/server/auth/origin";
import { getViewer } from "@/server/auth/viewer";
import { createPrivateDataset, listAccessibleDatasets } from "@/server/datasets/service";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Guests see public datasets only; an admin also sees private ones. */
export async function GET() {
  try {
    const viewer = await getViewer();
    return NextResponse.json({ datasets: await listAccessibleDatasets(viewer) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Admin only. Same-origin + JSON enforced here; authorization is enforced in the service. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertJsonContentType(request);
    const body: unknown = await request.json().catch(() => null);
    const dataset = await createPrivateDataset((body ?? {}) as Parameters<typeof createPrivateDataset>[0]);
    return NextResponse.json({ dataset }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
