import "server-only";
import { unstable_rethrow } from "next/navigation";
import { AuthError } from "../http/errors";
import { isAdminUserId } from "./admin-ids";
import { createSupabaseServerClient } from "./supabase";

export type Viewer =
  | { kind: "guest" }
  | { kind: "user"; id: string; isAdmin: boolean };

export type AdminActor = { id: string };

/**
 * Who is looking at the page. Uses getClaims(): the JWT signature is verified, but a
 * revoked session stays valid until the token expires. Good enough to decide what to
 * SHOW; never used to authorize a mutation (see requireAdmin).
 */
export async function getViewer(): Promise<Viewer> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    if (error || !sub) return { kind: "guest" };
    return { kind: "user", id: sub, isAdmin: isAdminUserId(sub) };
  } catch (e) {
    unstable_rethrow(e); // keep Next.js control-flow errors (dynamic rendering) intact
    return { kind: "guest" };
  }
}

/**
 * Authorization for every mutating service. Asks the Supabase Auth server (getUser) so
 * a revoked or deleted session is rejected, then matches the id against ADMIN_USER_IDS.
 * Call this as the FIRST statement of any service that changes data or models.
 * 401 = no valid session, 403 = valid session but not an admin.
 */
export async function requireAdmin(): Promise<AdminActor> {
  let userId: string | undefined;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (!error) userId = data.user?.id;
  } catch (e) {
    unstable_rethrow(e);
    userId = undefined;
  }
  if (!userId) throw new AuthError(401, "UNAUTHENTICATED", "Login diperlukan.");
  if (!isAdminUserId(userId)) throw new AuthError(403, "FORBIDDEN", "Akses admin diperlukan.");
  return { id: userId };
}
