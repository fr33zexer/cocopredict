import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <p className="text-sm font-semibold text-muted">404</p>
      <h1 className="mt-2 font-display text-3xl text-forest">Halaman tidak ditemukan</h1>
      <p className="mt-3 text-sm text-charcoal">Alamat yang Anda buka tidak ada atau tidak tersedia untuk Anda.</p>
      <Link href="/" className="mt-6 text-sm font-semibold text-forest underline underline-offset-4">
        Kembali ke beranda
      </Link>
    </main>
  );
}
