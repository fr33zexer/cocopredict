import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ModelActions } from "@/components/models/actions";
import { AccuracySummary, EvaluationDetails } from "@/components/models/evaluation";
import { DatasetPicker } from "@/components/site/dataset-picker";
import { PageBody, PageHeader } from "@/components/site/page-header";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { ProvisionalNote } from "@/components/ui/provisional-note";
import { StaleBanner } from "@/components/ui/stale-banner";
import { StatusChip } from "@/components/ui/status-chip";
import { displayName, formatWib } from "@/lib/format";
import { areaLabel, unitLabel } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets } from "@/server/datasets/service";
import { HttpError } from "@/server/http/errors";
import type { ModelError } from "@/server/modeling/ols";
import { studio, type Run } from "@/server/modeling/service";

export const metadata: Metadata = { title: "Model" };
export const dynamic = "force-dynamic";

const causes: Record<ModelError["code"], string> = {
  INSUFFICIENT_DATA: "Diperlukan minimal 10 baris data yang dipakai.",
  NON_FINITE: "Ada angka di luar batas komputasi. Periksa nilai dan skalanya.",
  CONSTANT_FEATURE: "Umur atau luas sama semua pada data latih atau salah satu lipatan.",
  CONSTANT_TARGET: "Hasil panen sama semua pada data latih atau salah satu lipatan.",
  RANK_DEFICIENT: "Kolom umur dan luas saling bergantung pada data latih atau salah satu lipatan.",
};

type Query = { dataset?: string | string[]; run?: string | string[] };

const title = <>Model <em>perkiraan.</em></>;
const versionRule = "Setiap pelatihan menyimpan versi baru, dan hanya satu versi yang dipakai.";

function VersionList({ heading, runs, selected, base }: { heading: string; runs: Run[]; selected: string; base: string }) {
  if (runs.length === 0) return null;
  return (
    <section aria-label={heading} className="mt-8">
      <h2 className="eyebrow text-muted">{heading}</h2>
      <ul className="mt-3 max-h-72 divide-y divide-forest/15 overflow-y-auto border-y border-forest/15">
        {runs.map(r => (
          <li key={r.id}>
            <Link href={`${base}&run=${r.id}`} scroll={false} aria-current={r.id === selected ? "true" : undefined}
              className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-paper aria-[current=true]:bg-paper aria-[current=true]:shadow-[inset_3px_0_0_var(--color-forest)]">
              <span>
                <span className="font-display text-2xl text-forest">Versi {r.version}</span>
                <span className="ml-3 text-xs text-muted">{formatWib(r.created)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {r.active && <StatusChip tone="active" />}
                {r.failure && <StatusChip tone="error" label="Gagal" />}
                {r.stale && <StatusChip tone="stale" />}
                <span className="text-xs font-semibold text-forest">{r.id === selected ? "Sedang dilihat" : "Lihat"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function ModelPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const viewer = await getViewer();
  const datasets = await listAccessibleDatasets(viewer);
  const wanted = query.dataset ?? datasets.find(d => d.mode === "demo")?.slug ?? datasets[0]?.id;
  if (!wanted && query.run) notFound();
  if (!wanted) {
    return (
      <PageBody narrow>
        <PageHeader label="Model" title={title} summary={versionRule} />
        <EmptyState title="Belum ada data" body="Tambahkan data kebun untuk memulai." action={{ href: "/data", label: "Buka halaman Data" }} />
      </PageBody>
    );
  }
  if (typeof wanted !== "string" || (query.run !== undefined && typeof query.run !== "string")) notFound();
  const { dataset: d, runs, selected, result } = await studio(viewer, wanted, query.run as string | undefined).catch(error => {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  });
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const active = runs.find(r => r.active);
  const base = "/model?dataset=" + encodeURIComponent(d.slug);
  const unit = unitLabel(d.productionUnit);
  // The summary always describes the version in use, even while another one is being viewed.
  const inUse = !active ? null : selected?.id === active.id ? result : (await studio(viewer, d.id, active.id)).result;
  const summary = (inUse ? `Rata-rata perkiraan meleset sekitar ${Math.round(inUse.metrics.main.mae).toLocaleString("id-ID")} ${unit}. ` : "") + versionRule;
  const others = runs.filter(r => !r.active);

  return (
    <PageBody narrow>
      <PageHeader label="Model" title={title} summary={summary}
        status={[`Data: ${displayName(d.name)}`, active ? `Versi ${active.version} dipakai` : "Belum ada versi yang dipakai", d.archived && "Diarsipkan"]}>
        {d.qualityState === "provisional" && <ProvisionalNote className="mt-3" />}
      </PageHeader>
      <DatasetPicker label="Pilih data" options={datasets} current={d.id} base="/model" />
      <div className="space-y-4">
        {active?.stale && <StaleBanner datasetSlug={d.slug} runRevision={active.revision} datasetRevision={d.revision} isAdmin={admin} />}
        {admin && !d.archived && (
          <ModelActions key={d.id + ":" + d.revision + ":" + selected?.id} datasetId={d.id} revision={d.revision}
            runId={selected && !selected.active && !selected.stale && result ? selected.id : undefined} />
        )}
      </div>

      {!selected ? (
        <div className="mt-6">
          <EmptyState title="Belum ada model"
            body="Model bisa dilatih admin setelah ada minimal 10 baris data dengan umur, luas, dan hasil yang bervariasi."
            action={{ href: "/data?dataset=" + d.slug, label: "Lihat datanya" }} />
        </div>
      ) : (
        <>
          <VersionList heading="Versi yang dipakai" runs={active ? [active] : []} selected={selected.id} base={base} />
          <VersionList heading="Versi baru, belum dipakai" runs={others.filter(r => !active || r.version > active.version)} selected={selected.id} base={base} />
          <VersionList heading="Versi sebelumnya" runs={others.filter(r => active && r.version < active.version)} selected={selected.id} base={base} />

          <section aria-labelledby="hasil" className="mt-12">
            <h2 id="hasil" className="font-display text-4xl text-forest">Versi {selected.version} · {selected.count} baris data</h2>
            <p className="mt-1 text-sm text-muted">Dilatih {formatWib(selected.created)}</p>
            {selected.failure && (
              <div role="alert" className="mt-5 bg-clay-wash p-5 text-clay">
                <p className="font-semibold">Pelatihan gagal</p>
                <p className="my-2 text-sm">{causes[selected.failure]} ({selected.failure})</p>
                <Link className="underline underline-offset-4" href={"/data?dataset=" + d.slug}>Periksa data</Link>
              </div>
            )}
            {result && <AccuracySummary result={result} unit={unit} />}
          </section>

          <Disclosure title="Detail teknis" className="mt-10">
            {result && <EvaluationDetails result={result} unit={unit} areaUnit={areaLabel(d.areaUnit)} />}
            <dl className="mt-8 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-forest">Revisi data</dt>
                <dd>Dilatih pada revisi {selected.revision}. Data sekarang revisi {d.revision}.</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-semibold text-forest">SHA-256 snapshot data latih</dt>
                <dd><code className="break-all text-xs">{selected.hash}</code></dd>
              </div>
            </dl>
          </Disclosure>
        </>
      )}
    </PageBody>
  );
}
