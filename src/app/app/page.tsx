import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusChip } from "@/components/ui/status-chip";
import { PageHeader } from "@/components/workspace/page-header";
import { formatInteger, formatNumber, formatWib } from "@/lib/format";
import { unitLabel } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { getDatasetDetail, listAccessibleDatasets } from "@/server/datasets/service";
import { studio } from "@/server/modeling/service";

export const metadata: Metadata = { title: "Ringkasan" };
export const dynamic = "force-dynamic";

async function load() {
  const viewer = await getViewer();
  const demo = (await listAccessibleDatasets(viewer)).find(d => d.mode === "demo");
  if (!demo) return null;
  const [detail, models] = await Promise.all([getDatasetDetail(viewer, demo), studio(viewer, demo.id)]);
  const active = models.selected?.active ? models.selected : null;
  return { demo, detail: detail!, active, mae: active ? models.result?.metrics.main.mae ?? null : null };
}

export default async function OverviewPage() {
  let data: Awaited<ReturnType<typeof load>> | undefined;
  try {
    data = await load();
  } catch (e) {
    unstable_rethrow(e);
    data = undefined;
  }
  const header = <PageHeader title="Ringkasan" lead="Kondisi data dan model saat ini." />;

  if (data === undefined) {
    return <>{header}<EmptyState title="Database tidak terjangkau" body="Ringkasan tidak bisa dimuat. Coba muat ulang halaman." /></>;
  }
  if (data === null) {
    return <>{header}<EmptyState title="Belum ada dataset demo" body="Dataset demo belum dimuat ke database." /></>;
  }
  const { demo, detail, active, mae } = data;

  return (
    <>
      {header}
      {demo.qualityState === "provisional" && (
        <p className="mb-4 text-sm text-ochre-ink">Data masih provisional dan hanya untuk demonstrasi.</p>
      )}
      <section className="rounded-lg border border-sage bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl text-forest wrap-anywhere">{demo.name}</h2>
          {demo.stale ? <StatusChip tone="stale" /> : active ? <StatusChip tone="active" label="Model terbaru" />
            : <StatusChip tone="neutral" label="Belum ada model aktif" />}
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted">Observasi dipakai</dt>
            <dd className="font-display text-3xl text-forest tnum">{formatInteger(detail.counts.included)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Model aktif</dt>
            <dd className="font-display text-3xl text-forest">{active ? "v" + active.version : "-"}</dd>
            {active && <dd className="text-sm text-muted">Dilatih {formatWib(active.created)}</dd>}
          </div>
          <div>
            <dt className="text-sm text-muted">Status</dt>
            <dd className="text-sm">
              {!active ? "Belum bisa memprediksi." : demo.stale
                ? "Data sudah berubah. Model belum dilatih ulang."
                : "Model sesuai dengan data sekarang."}
            </dd>
          </div>
        </dl>
        {mae !== null && (
          <p className="mt-4 border-t border-sage/60 pt-4 text-sm leading-relaxed">
            Saat diuji pada data yang tidak ikut dilatih, perkiraan model rata-rata meleset sekitar{" "}
            <strong className="tnum">{formatNumber(mae, 0)} {unitLabel(demo.productionUnit)}</strong>.
          </p>
        )}
        {mae !== null && (
          <details className="mt-2 text-sm text-muted">
            <summary className="cursor-pointer">Detail teknis</summary>
            <p className="mt-1 tnum">MAE LOOCV {formatNumber(mae, 3)}. Revisi data {demo.revision}, revisi latih {active!.revision}.</p>
          </details>
        )}
      </section>
      <nav aria-label="Pintasan" className="mt-6 flex flex-wrap gap-2">
        <LinkButton href="/app/predict">Coba prediksi</LinkButton>
        <LinkButton href="/app/data" variant="secondary">Lihat data</LinkButton>
        <LinkButton href="/app/models" variant="secondary">Lihat model</LinkButton>
      </nav>
    </>
  );
}
