import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PredictForm } from "@/components/predict/predict-form";
import { EmptyState } from "@/components/ui/empty-state";
import { StaleBanner } from "@/components/ui/stale-banner";
import { PageHeader } from "@/components/workspace/page-header";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets } from "@/server/datasets/service";
import { HttpError } from "@/server/http/errors";
import { predictionContext } from "@/server/prediction/service";

export const metadata: Metadata = { title: "Prediksi" };
export const dynamic = "force-dynamic";

export default async function PredictPage({ searchParams }: { searchParams: Promise<{ dataset?: string | string[] }> }) {
  const query = await searchParams;
  const viewer = await getViewer();
  const datasets = await listAccessibleDatasets(viewer);
  const wanted = query.dataset ?? datasets.find(d => d.mode === "demo")?.slug ?? datasets[0]?.id;
  const header = <PageHeader title="Prediksi" lead="Perkirakan produksi kelapa per tahun dari umur pohon dan luas lahan." />;
  if (!wanted) return <>{header}<EmptyState title="Belum ada dataset" body="Belum ada data yang bisa dipakai untuk prediksi." /></>;
  if (typeof wanted !== "string") notFound();
  const { dataset: d, model } = await predictionContext(viewer, wanted).catch(error => {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  });
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const options = datasets.filter(option => !option.archived);

  return (
    <>
      {header}
      {options.length > 1 && (
        <nav aria-label="Pilih dataset" className="mb-4 flex flex-wrap gap-2 text-sm">
          {options.map(option => (
            <Link key={option.id} href={"/app/predict?dataset=" + option.slug} aria-current={d.id === option.id ? "page" : undefined}
              className="max-w-full rounded-md border border-sage bg-white px-3 py-2 wrap-anywhere text-forest aria-current:bg-forest aria-current:text-ivory">
              {option.name}{option.visibility === "private" && " (privat)"}
            </Link>
          ))}
        </nav>
      )}
      {d.qualityState === "provisional" && (
        <p className="mb-4 text-sm text-ochre-ink">Data masih provisional, jadi hasil di sini hanya untuk demonstrasi.</p>
      )}
      {!model ? (
        <EmptyState title="Belum ada model aktif"
          body={admin ? "Latih dan aktifkan model dulu di Studio Model." : "Prediksi tersedia setelah admin mengaktifkan model."}
          action={admin ? { href: "/app/models?dataset=" + d.slug, label: "Buka Studio Model" } : undefined} />
      ) : (
        <>
          <StaleBanner datasetSlug={d.slug} runRevision={model.revision} datasetRevision={model.currentRevision} isAdmin={admin} />
          <div className="mt-4">
            <PredictForm key={d.id + ":" + model.id} datasetId={d.id} datasetName={d.name} datasetSlug={d.slug}
              ranges={model.ranges} areaUnit={model.areaUnit} isAdmin={admin} />
          </div>
        </>
      )}
    </>
  );
}
