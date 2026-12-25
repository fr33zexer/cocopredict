import type { Metadata } from "next";
import Image from "next/image";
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
    <div className="grid lg:min-h-[calc(100svh-4.5rem)] lg:grid-cols-2">
      <div className="relative h-52 lg:h-auto">
        <Image src="/images/pohon-kelapa-dan-langit.webp" alt="Pohon kelapa dilihat dari bawah dengan latar langit biru"
          fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover object-center" />
      </div>
      <div className="flex items-center justify-center px-5 py-14 sm:px-8">
        <div className="w-full max-w-sm">
          <p className="eyebrow text-sage-ink">Khusus pengelola</p>
          <h1 className="mt-3 font-display text-5xl text-forest">Masuk admin</h1>
          <p className="mt-3 text-sm leading-relaxed">
            Admin mengelola data dan model. Kalau hanya ingin melihat atau menghitung, kamu tidak perlu akun.
          </p>
          <div className="mt-8">
            <LoginForm next={target} />
          </div>
          <Link href="/" className="link-line mt-6 text-forest">
            Kembali ke beranda <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
