"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdminUserId } from "@/server/auth/admin-ids";
import { safeNextPath } from "@/server/auth/redirect";
import { createSupabaseServerClient } from "@/server/auth/supabase";
import { RateLimitError } from "@/server/http/errors";
import { enforceRateLimit, refundRateLimit } from "@/server/http/rate-limit";

const UNAVAILABLE = "Layanan login sedang terganggu. Coba lagi sebentar lagi.";

export type LoginState = {
  error?: string;
  fieldErrors?: { email?: string; password?: string };
  email?: string;
};

const loginSchema = z.object({
  email: z.string().trim().pipe(z.email("Format email tidak valid.")),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

/** Admin login. There is no sign-up path anywhere in the app. */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = typeof formData.get("email") === "string" ? (formData.get("email") as string) : "";
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) {
    const fieldErrors: NonNullable<LoginState["fieldErrors"]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if ((key === "email" || key === "password") && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { fieldErrors, email };
  }

  const requestHeaders = await headers();
  try {
    await enforceRateLimit(requestHeaders, "login");
  } catch (e) {
    if (e instanceof RateLimitError) return { error: e.message, email };
    console.error("[login] rate limit check failed");
    return { error: UNAVAILABLE, email };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    // A network failure or a server error is not a wrong password.
    if (error && (!error.status || error.status >= 500)) return { error: UNAVAILABLE, email };
    if (error?.status === 429) return { error: "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.", email };
    // Same message for unknown email and wrong password: do not reveal which accounts exist.
    return { error: "Email atau kata sandi salah.", email };
  }
  if (!isAdminUserId(data.user.id)) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "Akun ini tidak memiliki akses admin.", email };
  }
  // Only failed attempts should count. Losing this write must not block a valid login.
  await refundRateLimit(requestHeaders, "login").catch(() => {});
  redirect(safeNextPath(formData.get("next")));
}

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
