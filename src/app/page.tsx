import { unstable_rethrow } from "next/navigation";
import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";

export const dynamic = "force-dynamic";

async function loadDatasets(): Promise<DatasetSummary[] | null> {
  try {
    return await listAccessibleDatasets(await getViewer());
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

export default async function LandingPage() {
  const datasets = await loadDatasets();
  const demo = datasets?.find((d) => d.mode === "demo");

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-display text-2xl text-forest">
          CocoPredict
        </Link>
        <nav aria-label="Utama" className="flex items-center gap-5 text-sm font-semibold text-forest">
          <Link href="/app/methodology" className="hover:underline underline-offset-4">
            Metodologi
          </Link>
          <Link href="/login" className="hover:underline underline-offset-4">
            Masuk admin
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-10 sm:pt-16">
          <p className="text-sm font-semibold uppercase tracking-wide text-sage-ink">Proyek RPL · regresi linear berganda</p>
          <h1 className="mt-4 max-w-3xl font-display text-4xl leading-tight text-forest sm:text-6xl">
            Dua masukan, satu perkiraan produksi kelapa.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-charcoal">
            CocoPredict menghitung hubungan antara umur pohon, luas lahan, dan produksi dari data lapangan yang dapat
            ditelusuri sumbernya. Hasilnya adalah alat belajar yang menunjukkan proses dan batasannya, bukan layanan
            peramalan agronomis.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href="/app">Buka workspace</LinkButton>
            <LinkButton href="/app/methodology" variant="secondary">
              Baca metodologi
            </LinkButton>
          </div>
        </section>

        <section aria-labelledby="status-heading" className="border-y border-sage/60 bg-white/60">
          <div className="mx-auto max-w-6xl px-6 py-10">
            <h2 id="status-heading" className="font-display text-2xl text-forest">
              Keadaan saat ini
            </h2>
            {datasets === null ? (
              <p className="mt-3 max-w-prose text-charcoal">
                <StatusChip tone="error" label="Database tidak terjangkau" /> Status dataset tidak dapat dimuat sekarang.
              </p>
            ) : demo ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-charcoal">
                <p>
                  Dataset demo: <strong>{demo.name}</strong>
                </p>
                {demo.qualityState === "provisional" && <StatusChip tone="provisional" />}
                {demo.stale ? <StatusChip tone="stale" /> : demo.hasActiveModel ? (
                  <StatusChip tone="active" />
                ) : (
                  <StatusChip tone="neutral" label="Belum ada model aktif" />
                )}
              </div>
            ) : (
              <p className="mt-3 max-w-prose text-charcoal">
                Aplikasi masih tahap fondasi. Dataset demo belum dimuat ke database dan belum ada model yang dilatih,
                jadi belum ada angka prediksi yang ditampilkan di mana pun.
              </p>
            )}
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-2">
          <div>
            <h2 className="font-display text-2xl text-forest">Bagaimana model bekerja</h2>
            <p className="mt-3 max-w-prose leading-relaxed text-charcoal">
              Model memakai ordinary least squares dengan intersep. Setiap koefisien dihitung dari observasi yang
              tersimpan, lalu dievaluasi dengan leave-one-out cross-validation dan dibandingkan dengan baseline.
            </p>
          </div>
          <figure className="rounded-lg border border-sage bg-white p-6">
            <figcaption className="text-sm font-semibold text-muted">Persamaan</figcaption>
            <p className="mt-3 font-display text-2xl text-forest">Ŷ = b₀ + b₁ · umur + b₂ · luas</p>
            <dl className="mt-4 space-y-1 text-sm text-charcoal">
              <div className="flex gap-2">
                <dt className="font-semibold">umur</dt>
                <dd>tahun</dd>
              </div>
              <div className="flex gap-2">
                <dt className="font-semibold">luas</dt>
                <dd>ha, sebagaimana dilaporkan sumber</dd>
              </div>
              <div className="flex gap-2">
                <dt className="font-semibold">Ŷ</dt>
                <dd>kg/tahun, sebagaimana dilaporkan sumber</dd>
              </div>
            </dl>
          </figure>
        </section>

        <section className="bg-forest text-ivory on-dark">
          <div className="mx-auto max-w-6xl px-6 py-14">
            <h2 className="font-display text-2xl">Data yang jujur</h2>
            <p className="mt-3 max-w-prose leading-relaxed">
              Dataset demo berisi 26 observasi sekunder dengan ID pseudonim, dipakai apa adanya. Skala satuan luas dan
              definisi produksi belum terverifikasi, sehingga status datanya provisional dan ditampilkan di setiap
              hasil.
            </p>
            <Link
              href="/app/methodology"
              className="mt-5 inline-block text-sm font-semibold text-ochre-lite underline underline-offset-4"
            >
              Asal data dan batasannya
            </Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-6 py-8 text-sm text-muted">
        Mini project Rekayasa Perangkat Lunak · Mohammad Haykhal Nasution · 230170166
      </footer>
    </div>
  );
}
