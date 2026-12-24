import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/server/auth/redirect";
import { getViewer } from "@/server/auth/viewer";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk admin" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const target = safeNextPath(next);
  const viewer = await getViewer();
  if (viewer.kind === "user" && viewer.isAdmin) redirect(target);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="font-display text-2xl text-forest">
        CocoPredict
      </Link>
      <h1 className="mt-8 font-display text-3xl text-forest">Masuk admin</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Hanya admin yang dapat mengubah data dan model. Pengunjung tetap dapat membuka workspace dan membaca data demo
        tanpa akun. Tidak ada pendaftaran publik.
      </p>
      <div className="mt-6 rounded-lg border border-sage bg-white p-6">
        <LoginForm next={target} />
      </div>
      <Link href="/app" className="mt-6 text-sm font-semibold text-forest underline underline-offset-4">
        Lanjut sebagai pengunjung
      </Link>
    </main>
  );
}
