import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { AddObservationForm, CreateDatasetForm, DatasetActions } from "@/components/data/admin/dataset-admin";
import { ImportPanel } from "@/components/data/admin/import-panel";
import { AuditTrail } from "@/components/data/audit-trail";
import { DatasetMeta } from "@/components/data/dataset-meta";
import { ObservationTable, type TableQuery } from "@/components/data/observation-table";
import { DatasetPlots, StatsDetails, StatsSummary, UnitNotes } from "@/components/data/stats-section";
import { DatasetPicker } from "@/components/site/dataset-picker";
import { PageBody, PageHeader } from "@/components/site/page-header";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { displayName, formatInteger, formatNumber } from "@/lib/format";
import { areaLabel, unitLabel } from "@/lib/prediction";
import type { Variable } from "@/lib/data/stats";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { getAnalytics, listDataEvents, type DatasetAnalytics } from "@/server/datasets/insights";
import { listObservations } from "@/server/datasets/observations";
import { getDatasetDetail, listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";

export const metadata: Metadata = { title: "Data" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const title = <>Catatan <em>kebun.</em></>;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Loaded =
  | { kind: "error" }
  | { kind: "none" }
  | {
      kind: "ok";
      datasets: DatasetSummary[];
      query: TableQuery;
      detail: NonNullable<Awaited<ReturnType<typeof getDatasetDetail>>>;
      analytics: NonNullable<Awaited<ReturnType<typeof getAnalytics>>>;
      page: NonNullable<Awaited<ReturnType<typeof listObservations>>>;
      events: NonNullable<Awaited<ReturnType<typeof listDataEvents>>>;
    };

async function load(viewer: Viewer, sp: SP): Promise<Loaded> {
  try {
    const datasets = await listAccessibleDatasets(viewer);
    const wanted = one(sp.dataset);
    const selected =
      (wanted && datasets.find((d) => d.slug === wanted || d.id === wanted)) || datasets.find((d) => d.mode === "demo") || datasets[0];
    if (!selected) return { kind: "none" };

    const status = ["included", "excluded", "archived"].includes(one(sp.status) ?? "") ? one(sp.status)! : "all";
    const sort = ["code", "age", "area", "production"].includes(one(sp.sort) ?? "") ? one(sp.sort)! : "code";
    const dir = one(sp.dir) === "desc" ? "desc" : "asc";
    const q = (one(sp.q) ?? "").slice(0, 64);
    const pageNo = Math.max(1, Math.min(10_000, Number.parseInt(one(sp.page) ?? "1", 10) || 1));

    const [detail, analytics, page, events] = await Promise.all([
      getDatasetDetail(viewer, selected),
      getAnalytics(viewer, selected),
      listObservations(viewer, selected, {
        status: status as "all",
        q: q || undefined,
        sort: sort as "code",
        dir: dir as "asc",
        limit: PAGE_SIZE,
        offset: (pageNo - 1) * PAGE_SIZE,
      }),
      listDataEvents(viewer, selected, { limit: 10 }),
    ]);
    if (!detail || !analytics || !page || !events) return { kind: "error" };
    return { kind: "ok", datasets, query: { dataset: selected.slug, status, q, sort, dir, page: pageNo }, detail, analytics, page, events };
  } catch (e) {
    unstable_rethrow(e);
    return { kind: "error" };
  }
}

/** One sentence that says what is in the data, computed from the rows in use. */
function summarise({ result, dataset }: DatasetAnalytics): string {
  const { age, area, production } = result.variables;
  if (!age.stats || !area.stats || !production.stats) return "Belum ada baris data yang dipakai.";
  return `${formatInteger(result.n)} catatan kebun kelapa, dengan umur pohon ${formatNumber(age.stats.min)} sampai ${formatNumber(age.stats.max)} tahun, `
    + `luas ${formatNumber(area.stats.min, 4)} sampai ${formatNumber(area.stats.max, 4)} ${areaLabel(dataset.areaUnit)}, `
    + `dan hasil ${formatNumber(production.stats.min, 0)} sampai ${formatNumber(production.stats.max, 0)} ${unitLabel(dataset.productionUnit)}.`;
}

export default async function DataPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const data = await load(viewer, sp);

  if (data.kind === "error") {
    return (
      <PageBody>
        <PageHeader label="Data" title={title} />
        <section role="alert" className="border border-clay/40 bg-clay-wash p-6">
          <h2 className="font-display text-2xl text-clay">Data tidak bisa dimuat</h2>
          <p className="mt-2 max-w-prose text-sm text-charcoal">
            Database sedang tidak terjangkau. Tidak ada data yang berubah. Muat ulang halaman sebentar lagi.
          </p>
        </section>
      </PageBody>
    );
  }

  if (data.kind === "none") {
    return (
      <PageBody>
        <PageHeader label="Data" title={title} />
        <EmptyState title="Belum ada data" body="Data contoh belum dimuat."
          action={{ href: "/metodologi", label: "Baca asal data dan batasannya" }} />
        {admin && <div className="mt-6"><CreateDatasetForm /></div>}
      </PageBody>
    );
  }

  const { datasets, query, detail, analytics, page, events } = data;
  const flags = new Map<string, Variable[]>(analytics.result.points.map((p) => [p.code, p.flags]));
  const isDemo = detail.mode === "demo";
  const base = `/api/datasets/${detail.id}/export`;
  const hasRows = analytics.result.n > 0;

  return (
    <PageBody>
      <PageHeader label="Data" title={title} summary={summarise(analytics)}
        status={[
          isDemo ? "Data contoh, terbuka untuk umum" : "Data pribadi, hanya admin",
          `${formatInteger(detail.counts.included)} baris dipakai`,
          detail.stale && "Data berubah sejak model dilatih",
          detail.archived && "Diarsipkan, hanya bisa dibaca",
        ]}>
        {isDemo && (
          <p className="mt-3 text-sm">
            <Link href="/metodologi#tentang-data" className="font-semibold text-forest underline underline-offset-4">Tentang data ini</Link>
          </p>
        )}
      </PageHeader>

      <DatasetPicker label="Pilih data" options={datasets} current={detail.id} base="/data" />

      <div className="space-y-12">
        <section aria-labelledby="dataset-name">
          <h2 id="dataset-name" className="font-display text-4xl text-forest wrap-anywhere">{displayName(detail.name)}</h2>
          {!isDemo && detail.description && <p className="mt-2 max-w-prose text-sm">{detail.description}</p>}
          {!isDemo && detail.qualityNotes && <p className="mt-2 max-w-prose bg-ochre-wash p-3 text-sm">{detail.qualityNotes}</p>}
          <div className="mt-6">
            {hasRows ? <DatasetPlots a={analytics} /> : (
              <EmptyState
                title="Belum ada baris data yang dipakai"
                body={
                  detail.counts.total === 0
                    ? "Dataset ini masih kosong. Grafik muncul setelah ada baris data."
                    : "Semua baris data dikecualikan atau diarsipkan, jadi belum ada yang bisa digambar."
                }
              />
            )}
          </div>
        </section>

        {hasRows && <StatsSummary a={analytics} />}
        <UnitNotes a={analytics} />

        {admin && (
          <section aria-labelledby="admin-title" className="space-y-3 border border-forest/30 p-4 sm:p-5">
            <h2 id="admin-title" className="font-display text-3xl text-forest">Kelola data (admin)</h2>
            {isDemo ? (
              <p className="max-w-prose text-sm">
                Di data contoh, baris hanya bisa dikecualikan atau dipulihkan dengan alasan tertulis, lewat kolom Aksi pada tabel.
                Nilai aslinya tidak bisa diubah. Untuk memasukkan data sendiri, buat dataset pribadi.
              </p>
            ) : detail.archived ? (
              <p className="text-sm">Dataset ini diarsipkan dan hanya bisa dibaca.</p>
            ) : (
              <>
                <ImportPanel
                  datasetId={detail.id}
                  definition={{ productionUnit: detail.productionUnit, areaUnit: detail.areaUnit, periodKey: detail.periodKey }}
                />
                <AddObservationForm datasetId={detail.id} revision={detail.revision} periodKey={detail.periodKey} />
                <DatasetActions
                  datasetId={detail.id}
                  revision={detail.revision}
                  initial={{
                    name: detail.name,
                    description: detail.description,
                    sourceTitle: detail.sourceTitle,
                    sourceUrl: detail.sourceUrl,
                    qualityNotes: detail.qualityNotes,
                  }}
                />
              </>
            )}
            <CreateDatasetForm />
          </section>
        )}

        <ObservationTable
          page={page}
          query={query}
          flags={flags}
          admin={admin}
          isDemo={isDemo}
          datasetId={detail.id}
          revision={detail.revision}
          readOnly={detail.archived}
          units={{ area: areaLabel(detail.areaUnit), production: unitLabel(detail.productionUnit) }}
        />

        <div className="flex flex-wrap items-center gap-3">
          <a href={`${base}?scope=active`} className={buttonClass("secondary")}>Unduh data dipakai (CSV)</a>
          <a href={`${base}?scope=all`} className={buttonClass("secondary")}>Unduh semua data dan keterangan (CSV)</a>
        </div>

        <div>
          <Disclosure title="Detail teknis" className="border-b-0">
            <div className="space-y-8">
              {hasRows && <StatsDetails a={analytics} />}
              <DatasetMeta d={detail} />
            </div>
          </Disclosure>
          <Disclosure title="Jejak perubahan">
            <AuditTrail events={events.items} total={events.total} />
          </Disclosure>
        </div>
      </div>
    </PageBody>
  );
}
