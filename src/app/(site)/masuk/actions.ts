"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdminUserId } from "@/server/auth/admin-ids";
import { safeNextPath } from "@/server/auth/redirect";
import { createSupabaseServerClient } from "@/server/auth/supabase";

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

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    // Same message for unknown email and wrong password: do not reveal which accounts exist.
    return { error: "Email atau kata sandi salah.", email };
  }
  if (!isAdminUserId(data.user.id)) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "Akun ini tidak memiliki akses admin.", email };
  }
  redirect(safeNextPath(formData.get("next")));
}

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
