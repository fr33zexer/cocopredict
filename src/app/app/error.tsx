"use client";

import { Button } from "@/components/ui/button";

export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="rounded-lg border border-clay/40 bg-clay-wash p-6">
      <h2 className="font-display text-xl text-clay">Halaman tidak dapat dimuat</h2>
      <p className="mt-2 max-w-prose text-sm text-charcoal">
        Terjadi kesalahan saat memuat halaman ini. Data Anda tidak berubah. Coba lagi, dan jika masalah berlanjut
        periksa koneksi database.
      </p>
      <Button variant="secondary" className="mt-4" onClick={reset}>
        Coba lagi
      </Button>
    </section>
  );
}
