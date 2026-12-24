import { createServerClient } from "@supabase/ssr";
import { requireEnv } from "./db";

export type Jar = Map<string, string>;

/** Signs in against the REAL DEV Supabase Auth and returns the session cookies as set by @supabase/ssr. */
export async function signInForCookies(email: string, password: string): Promise<Jar> {
  const jar: Jar = new Map();
  const supabase = createServerClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) jar.set(name, value);
      },
    },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`Test admin sign-in failed: ${error?.message ?? "no user"}`);
  if (jar.size === 0) throw new Error("Sign-in produced no session cookies.");
  return jar;
}

export function cookieHeader(jar: Jar): string {
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Same cookies with the access token tampered with (invalid signature). */
export function tamper(jar: Jar): Jar {
  const out: Jar = new Map();
  for (const [k, v] of jar) {
    out.set(k, v.length > 40 ? v.slice(0, -6) + (v.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA") : v);
  }
  return out;
}
