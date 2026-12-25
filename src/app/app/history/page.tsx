import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusChip } from "@/components/ui/status-chip";
import { PageHeader } from "@/components/workspace/page-header";
import { formatNumber, formatWib } from "@/lib/format";
import { unitLabel, type Warning } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { listPredictions } from "@/server/prediction/service";

export const metadata: Metadata = { title: "Riwayat" };
export const dynamic = "force-dynamic";

function warningText(w: Warning): string {
  switch (w.code) {
    case "OUTSIDE_TRAINING_RANGE": return (w.feature === "treeAgeYears" ? "Umur" : "Luas") + " di luar rentang latih";
    case "NEGATIVE_ESTIMATE": return "Hasil negatif, tidak mungkin secara fisik";
    case "STALE_MODEL": return `Model lama (data sudah revisi ${w.datasetRevision})`;
    case "PROVISIONAL_DATA": return "Data provisional";
  }
}

/** Admin only. The proxy redirect is a convenience; this check and the service are what count. */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const viewer = await getViewer();
  if (viewer.kind === "guest") redirect("/login?next=%2Fapp%2Fhistory");
  if (!viewer.isAdmin) {
    return (
      <>
        <PageHeader title="Riwayat" />
        <EmptyState title="Akses ditolak" body="Riwayat prediksi hanya tersedia untuk admin." />
      </>
    );
  }
  const { items, page, pageSize, total } = await listPredictions((await searchParams).page);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const pageLink = "rounded-md bg-white px-3 py-2 font-semibold text-forest ring-1 ring-forest/30";

  return (
    <>
      <PageHeader title="Riwayat" lead="Prediksi yang sudah disimpan. Angkanya tidak berubah walau model dilatih ulang." />
      {total === 0 ? (
        <EmptyState title="Belum ada riwayat" body="Hitung perkiraan lalu tekan Simpan ke riwayat."
          action={{ href: "/app/predict", label: "Buka Prediksi" }} />
      ) : items.length === 0 ? (
        <EmptyState title="Halaman kosong" body="Halaman ini tidak berisi data." action={{ href: "/app/history", label: "Ke halaman pertama" }} />
      ) : (
        <>
          <ul className="divide-y divide-sage/40 rounded-lg border border-sage bg-white">
            {items.map(item => (
              <li key={item.id} className="grid gap-2 p-4 text-sm sm:grid-cols-[1fr_auto] sm:gap-6">
                <div className="min-w-0">
                  <p className="text-muted">{formatWib(item.createdAt)}</p>
                  <p className="wrap-anywhere font-semibold text-forest">{item.datasetName}</p>
                  <p className="tnum">
                    Umur {formatNumber(item.treeAgeYears, 6)} tahun, luas {formatNumber(item.areaHa, 6)} ha
                  </p>
                  <p className="text-muted">Model v{item.runVersion}, revisi data {item.datasetRevision}</p>
                </div>
                <div className="sm:text-right">
                  <p className={"font-display text-2xl tnum " + (item.predictedProduction < 0 ? "text-clay" : "text-forest")}>
                    {formatNumber(item.predictedProduction, 2)}{" "}
                    <span className="font-sans text-sm">{unitLabel(item.productionUnit)}</span>
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-1 sm:justify-end" aria-label="Peringatan">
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
          <nav aria-label="Halaman riwayat" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            {page > 1 && <Link className={pageLink} href={"/app/history?page=" + (page - 1)}>Sebelumnya</Link>}
            <span className="text-muted">Halaman {page} dari {pages} ({total} prediksi)</span>
            {page < pages && <Link className={pageLink} href={"/app/history?page=" + (page + 1)}>Berikutnya</Link>}
          </nav>
        </>
      )}
    </>
  );
}
