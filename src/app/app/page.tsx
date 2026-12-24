import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusChip } from "@/components/ui/status-chip";
import { PageHeader } from "@/components/workspace/page-header";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";

export const metadata: Metadata = { title: "Ringkasan" };
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const viewer = await getViewer();
  let datasets: DatasetSummary[] | null = null;
  try {
    datasets = await listAccessibleDatasets(viewer);
  } catch (e) {
    unstable_rethrow(e);
    datasets = null;
  }

  return (
    <>
      <PageHeader
        title="Ringkasan"
        lead="Status dataset dan model yang sebenarnya tersimpan di database. Tidak ada angka contoh di halaman ini."
      />
      {datasets === null ? (
        <EmptyState
          title="Database tidak terjangkau"
          body="Daftar dataset tidak dapat dimuat saat ini. Periksa koneksi database, lalu muat ulang halaman."
        />
      ) : datasets.length === 0 ? (
        <EmptyState
          title="Belum ada dataset"
          body="Database sudah siap, tetapi belum berisi dataset. Dataset demo Aceh (26 observasi, provisional) dimuat pada tahap pengembangan berikutnya. Sampai saat itu tidak ada angka yang bisa ditampilkan atau diprediksi."
          action={{ href: "/app/methodology", label: "Baca asal data dan batasannya" }}
        />
      ) : (
        <ul className="divide-y divide-sage/50 rounded-lg border border-sage bg-white">
          {datasets.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold text-forest">{d.name}</p>
                <p className="text-sm text-muted">
                  {d.mode === "demo" ? "Demo publik" : "Dataset pengguna"} · {d.productionUnit} ·{" "}
                  <span className="tnum">revisi {d.revision}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {d.qualityState === "provisional" && <StatusChip tone="provisional" />}
                {d.visibility === "private" && <StatusChip tone="neutral" label="Privat (hanya admin)" />}
                {d.stale ? <StatusChip tone="stale" /> : d.hasActiveModel ? <StatusChip tone="active" /> : <StatusChip tone="neutral" label="Belum ada model aktif" />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
