import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusChip } from "@/components/ui/status-chip";
import { StaleBanner } from "@/components/ui/stale-banner";
import { ModelActions } from "@/components/models/actions";
import { EvaluationPanel } from "@/components/models/evaluation";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets } from "@/server/datasets/service";
import { studio } from "@/server/modeling/service";
import { HttpError } from "@/server/http/errors";
import type { ModelError } from "@/server/modeling/ols";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Studio Model" };

const causes: Record<ModelError["code"], string> = {
  INSUFFICIENT_DATA: "Diperlukan minimal 10 observasi yang disertakan.",
  NON_FINITE: "Ada angka di luar batas komputasi. Periksa nilai dan skala observasi.",
  CONSTANT_FEATURE: "Umur atau luas konstan pada data latih atau salah satu lipatan.",
  CONSTANT_TARGET: "Produksi konstan pada data latih atau salah satu lipatan.",
  RANK_DEFICIENT: "Kolom umur dan luas saling bergantung pada data latih atau salah satu lipatan.",
};

type Query = { dataset?: string; run?: string };

export default async function ModelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const viewer = await getViewer();
  const datasets = await listAccessibleDatasets(viewer);
  const wanted = query.dataset ?? datasets.find(d => d.mode === "demo")?.slug ?? datasets[0]?.id;
  if (!wanted && query.run) notFound();
  if (!wanted) return <EmptyState title="Belum ada dataset" body="Tambahkan data observasi untuk memulai." action={{ href: "/app/data", label: "Buka Data" }} />;
  if (typeof wanted !== "string" || (query.run !== undefined && typeof query.run !== "string")) notFound();
  const { dataset: d, runs, selected, result } = await studio(viewer, wanted, query.run).catch(error => {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  });
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const active = runs.find(r => r.active);
  const base = "/app/models?dataset=" + encodeURIComponent(d.slug);
  const unit = d.mode === "demo" ? "kg/tahun sesuai laporan" : d.productionUnit;

  return (
    <>
      <PageHeader title="Studio Model" lead="Bandingkan hasil validasi regresi umur dan luas lahan dengan dua model pembanding." />
      {datasets.length > 1 && (
        <nav aria-label="Pilih dataset" className="mb-4 flex flex-wrap gap-2 text-sm">
          {datasets.map(option => <Link key={option.id} href={"/app/models?dataset=" + option.slug}
            aria-current={d.id === option.id ? "page" : undefined}
            className="max-w-full rounded-md border border-sage bg-white px-3 py-2 wrap-anywhere text-forest aria-current:bg-forest aria-current:text-ivory">
            {option.name}{option.visibility === "private" && " (privat)"}
          </Link>)}
        </nav>
      )}
      {active?.stale && <StaleBanner datasetSlug={d.slug} runRevision={active.revision} datasetRevision={d.revision} isAdmin={admin} />}
      <div className="flex flex-wrap items-center justify-between gap-4 border-y border-sage/60 py-4">
        <div className="min-w-0">
          <h2 className="wrap-anywhere text-lg font-semibold text-forest">{d.name}</h2>
          <p className="mt-1 text-sm text-muted">Revisi data {d.revision} · {active ? "Versi aktif v" + active.version : "Belum ada model aktif"}</p>
        </div>
        {d.archived ? <StatusChip tone="neutral" label="Diarsipkan" /> : admin && (
          <ModelActions key={d.id + ":" + d.revision + ":" + selected?.id} datasetId={d.id} revision={d.revision}
            runId={selected && !selected.active && !selected.stale && result ? selected.id : undefined} />
        )}
      </div>

      {!selected ? (
        <div className="mt-5"><EmptyState title="Belum ada model"
          body="Admin dapat melatih model setelah tersedia sedikitnya 10 observasi aktif dengan variasi umur, luas dan produksi."
          action={{ href: "/app/data?dataset=" + d.slug, label: "Periksa observasi" }} /></div>
      ) : (
        <>
          <nav aria-label="Versi model" className="mt-4 flex max-h-44 flex-wrap gap-2 overflow-y-auto p-1">
            {runs.map(r => (
              <Link key={r.id} href={base + "&run=" + r.id} scroll={false} aria-current={r.id === selected.id ? "page" : undefined}
                className="rounded-md border border-sage bg-white px-3 py-2 text-sm text-forest aria-current:border-forest aria-current:bg-forest aria-current:text-ivory">
                v{r.version} · {r.active ? "Aktif" : r.failure ? "Gagal" : "Berhasil"}{r.stale && " · Revisi lama"}
              </Link>
            ))}
          </nav>
          <section className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl text-forest">Versi {selected.version} · {selected.count} observasi</h2>
              <p className="mt-1 text-sm text-muted">
                Revisi latih {selected.revision} · {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(selected.created)} WIB
              </p>
            </div>
            {selected.stale && <StatusChip tone="stale" label="Versi dari revisi lama" />}
            <details className="min-w-0 text-sm text-muted">
              <summary className="cursor-pointer">SHA-256 snapshot</summary>
              <code className="mt-2 block break-all">{selected.hash}</code>
            </details>
          </section>
          {d.qualityState === "provisional" && (
            <p className="mt-4 rounded-md border-l-4 border-ochre bg-ochre-wash px-4 py-3 text-sm leading-relaxed text-ochre-ink">
              <strong>Data provisional.</strong> Sumber belum mengonfirmasi skala luas dan definisi produksi. Hasil hanya untuk demonstrasi metode.
            </p>
          )}
          {selected.failure && <section role="alert" className="mt-5 rounded-lg bg-clay-wash p-5 text-clay">
            <h2 className="font-semibold">Pelatihan gagal</h2>
            <p className="my-2">{causes[selected.failure]} ({selected.failure})</p>
            <Link className="underline" href={"/app/data?dataset=" + d.slug}>Periksa data</Link>
          </section>}
          {result && <EvaluationPanel result={result} unit={unit} areaUnit={d.mode === "demo" ? "ha sesuai laporan" : d.areaUnit} />}
        </>
      )}
    </>
  );
}
