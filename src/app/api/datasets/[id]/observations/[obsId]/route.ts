import { NextResponse } from "next/server";
import { z } from "zod";
import {
  archiveObservation,
  editObservation,
  excludeObservation,
  restoreObservation,
} from "@/server/datasets/observations";
import { guardMutation, readMutationJson, searchParamsObject } from "@/server/http/request";
import { errorResponse } from "@/server/http/respond";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; obsId: string }> };

const actionSchema = z.object({ action: z.enum(["edit", "exclude", "restore"]) }).passthrough();

/**
 * Admin only. Body `{ action: "exclude" | "restore" | "edit", expectedRevision, ... }`.
 * exclude/restore need a reason and work on demo datasets; edit is for user datasets only.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id, obsId } = await ctx.params;
    const body = await readMutationJson(request);
    // Authorization is enforced inside each service (first statement), before any validation of the payload.
    const { action, ...rest } = actionSchema.catch({ action: "edit" }).parse(body);
    const result =
      action === "exclude"
        ? await excludeObservation(id, obsId, rest as Parameters<typeof excludeObservation>[2])
        : action === "restore"
          ? await restoreObservation(id, obsId, rest as Parameters<typeof restoreObservation>[2])
          : await editObservation(id, obsId, rest as Parameters<typeof editObservation>[2]);
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}

/** Admin only: soft archive. `?expectedRevision=N&reason=...` (a DELETE carries no body). */
export async function DELETE(request: Request, ctx: Ctx) {
  try {
    const { id, obsId } = await ctx.params;
    guardMutation(request);
    const q = searchParamsObject(request);
    const result = await archiveObservation(id, obsId, {
      expectedRevision: q.expectedRevision === undefined ? (undefined as never) : Number(q.expectedRevision),
      reason: q.reason,
    });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
