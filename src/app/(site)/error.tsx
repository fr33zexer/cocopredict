"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function SiteError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-14 sm:px-8">
      <section role="alert" className="border border-clay/40 bg-clay-wash p-6 sm:p-8">
        <h1 className="font-display text-4xl text-clay">Halaman tidak bisa dimuat.</h1>
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-charcoal">
          Ada gangguan saat mengambil data. Tidak ada yang berubah. Coba lagi sebentar lagi.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Button variant="secondary" onClick={() => retry()}>Coba lagi</Button>
          <Link href="/" className="link-line text-forest">Ke beranda</Link>
        </div>
      </section>
    </div>
  );
}
