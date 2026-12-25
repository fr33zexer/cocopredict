import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageBody, PageHeader } from "@/components/site/page-header";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProvisionalNote } from "@/components/ui/provisional-note";
import { StatusChip } from "@/components/ui/status-chip";
import { displayName, formatNumber, formatWib } from "@/lib/format";
import { unitLabel, type Warning } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { listPredictions } from "@/server/prediction/service";

export const metadata: Metadata = { title: "Riwayat" };
export const dynamic = "force-dynamic";

const title = <>Riwayat <em>perkiraan.</em></>;

function warningText(w: Warning): string {
  switch (w.code) {
    case "OUTSIDE_TRAINING_RANGE": return (w.feature === "treeAgeYears" ? "Umur" : "Luas") + " di luar rentang latih";
    case "NEGATIVE_ESTIMATE": return "Hasil negatif, tidak mungkin secara fisik";
    case "STALE_MODEL": return "Dihitung dengan data lama";
    case "PROVISIONAL_DATA": return "Data provisional";
  }
}

/** Admin only. The proxy redirect is a convenience; this check and the service are what count. */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const viewer = await getViewer();
  if (viewer.kind === "guest") redirect("/masuk?next=%2Friwayat");
  if (!viewer.isAdmin) {
    return (
      <PageBody narrow>
        <PageHeader label="Admin" title={title} />
        <EmptyState title="Akses ditolak" body="Riwayat perkiraan hanya untuk admin." action={{ href: "/", label: "Ke beranda" }} />
      </PageBody>
    );
  }
  const { items, page, pageSize, total } = await listPredictions((await searchParams).page);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <PageBody narrow>
      <PageHeader label="Admin" title={title}
        summary="Perkiraan yang sudah disimpan. Angkanya tidak berubah walau model dilatih ulang."
        status={[`${total} perkiraan tersimpan`]} />
      {total === 0 ? (
        <EmptyState title="Belum ada riwayat" body="Hitung perkiraan lalu tekan Simpan ke riwayat."
          action={{ href: "/prediksi", label: "Buka halaman Prediksi" }} />
      ) : items.length === 0 ? (
        <EmptyState title="Halaman kosong" body="Halaman ini tidak berisi data." action={{ href: "/riwayat", label: "Ke halaman pertama" }} />
      ) : (
        <>
          <ul className="-mt-10 divide-y divide-forest/15 border-b border-forest/15">
            {items.map(item => (
              <li key={item.id} className="grid gap-3 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
                <div className="min-w-0">
                  <p className="text-muted">{formatWib(item.createdAt)}</p>
                  <p className="mt-1 font-display text-2xl text-forest wrap-anywhere">{displayName(item.datasetName)}</p>
                  <p className="tnum">
                    Umur {formatNumber(item.treeAgeYears, 6)} tahun, luas {formatNumber(item.areaHa, 6)} ha
                  </p>
                  <p className="text-muted">Model versi {item.runVersion}</p>
                  <details className="mt-1 text-xs text-muted">
                    <summary className="cursor-pointer">Detail teknis</summary>
                    <p className="mt-1 wrap-anywhere">Revisi data {item.datasetRevision}. ID model {item.modelRunId}.</p>
                  </details>
                </div>
                <div className="sm:max-w-80 sm:text-right">
                  <p className={"font-display text-4xl " + (item.predictedProduction < 0 ? "text-clay" : "text-forest")}>
                    {formatNumber(item.predictedProduction, 2)}{" "}
                    <span className="font-sans text-sm">{unitLabel(item.productionUnit)}</span>
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1 sm:justify-end" aria-label="Peringatan">
                    {item.warnings.map((w, i) => (
                      <li key={i}>
                        <StatusChip tone={w.code === "NEGATIVE_ESTIMATE" ? "negative" : w.code === "STALE_MODEL" ? "stale"
                          : w.code === "OUTSIDE_TRAINING_RANGE" ? "extrapolation" : "provisional"} label={warningText(w)} />
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ul>
          {items.some(item => item.warnings.some(w => w.code === "PROVISIONAL_DATA")) && <ProvisionalNote className="mt-4" />}
          <nav aria-label="Halaman riwayat" className="mt-6 flex flex-wrap items-center gap-4 text-sm">
            {page > 1 && <Link className={buttonClass("secondary")} href={"/riwayat?page=" + (page - 1)}>Sebelumnya</Link>}
            <span className="text-muted">Halaman {page} dari {pages}</span>
            {page < pages && <Link className={buttonClass("secondary")} href={"/riwayat?page=" + (page + 1)}>Berikutnya</Link>}
          </nav>
        </>
      )}
    </PageBody>
  );
}
