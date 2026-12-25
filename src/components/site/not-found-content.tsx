import Link from "next/link";

export function NotFoundContent() {
  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-20 sm:px-8">
      <p className="eyebrow text-sage-ink">404</p>
      <h1 className="mt-3 font-display text-5xl text-forest sm:text-6xl">Halaman tidak <em>ditemukan.</em></h1>
      <p className="mt-4 max-w-prose">Alamat ini tidak ada, atau isinya tidak tersedia untukmu.</p>
      <Link href="/" className="link-line mt-6 text-forest">
        Kembali ke beranda <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}
