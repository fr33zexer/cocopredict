import Link from "next/link";

const PAGES: Array<[string, string]> = [
  ["/", "Beranda"],
  ["/prediksi", "Prediksi"],
  ["/data", "Data"],
  ["/model", "Model"],
  ["/metodologi", "Metodologi"],
];

const link = "inline-block py-1.5 underline-offset-4 hover:underline";

export function Footer({ guest }: { guest: boolean }) {
  return (
    <footer className="on-dark bg-forest text-ivory">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1.4fr]">
        <div>
          <p className="font-display text-4xl font-semibold">CocoPredict</p>
          <p className="mt-2 max-w-xs font-display text-xl italic text-ivory/85">Perkiraan hasil kelapa dari data kebun.</p>
        </div>
        <nav aria-label="Tautan halaman">
          <p className="eyebrow text-ochre-lite">Halaman</p>
          <ul className="mt-3 text-sm">
            {PAGES.map(([href, label]) => (
              <li key={href}><Link href={href} className={link}>{label}</Link></li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 text-sm leading-relaxed">
          <p className="eyebrow text-ochre-lite">Sumber data</p>
          <p className="mt-3">
            Alghifari (2026), Lampiran 2.{" "}
            <a className="underline underline-offset-4" href="https://repository.unmuha.ac.id/id/eprint/3340/"
              target="_blank" rel="noopener noreferrer">
              Repository Universitas Muhammadiyah Aceh
            </a>
          </p>
          <p className="mt-4">
            Foto:{" "}
            <a className="underline underline-offset-4" href="https://www.pexels.com/" target="_blank" rel="noopener noreferrer">
              Pexels
            </a>
          </p>
        </div>
      </div>
      <div className="border-t border-ivory/20">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-xs sm:px-8">
          <p>Proyek Rekayasa Perangkat Lunak · Mohammad Haykhal Nasution · NIM 230170166</p>
          <p className="text-ivory/75">Perkiraan berbasis data penelitian; bukan dasar keputusan panen.</p>
          {guest && <Link href="/masuk" className={link}>Masuk admin</Link>}
        </div>
      </div>
    </footer>
  );
}
