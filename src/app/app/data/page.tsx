import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { AddObservationForm, CreateDatasetForm, DatasetActions } from "@/components/data/admin/dataset-admin";
import { ImportPanel } from "@/components/data/admin/import-panel";
import { AuditTrail } from "@/components/data/audit-trail";
import { DatasetMeta } from "@/components/data/dataset-meta";
import { ObservationTable, type TableQuery } from "@/components/data/observation-table";
import { StatsSection, UnitNotes } from "@/components/data/stats-section";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { getAnalytics, listDataEvents } from "@/server/datasets/insights";
import { listObservations } from "@/server/datasets/observations";
import { getDatasetDetail, listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";
import type { Variable } from "@/lib/data/stats";

export const metadata: Metadata = { title: "Data" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const downloadLink =
  "inline-flex items-center justify-center rounded-md bg-white px-4 py-2.5 text-sm font-semibold text-forest ring-1 ring-forest/30 hover:bg-ivory";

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

export default async function DataPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const data = await load(viewer, sp);

  if (data.kind === "error") {
    return (
      <>
        <PageHeader title="Data" lead="Tabel observasi, statistik, dan jejak perubahan dataset." />
        <section role="alert" className="rounded-lg border border-clay/40 bg-clay-wash p-6">
          <h2 className="font-display text-xl text-clay">Data tidak dapat dimuat</h2>
          <p className="mt-2 max-w-prose text-sm text-charcoal">
            Database tidak terjangkau atau mengembalikan galat. Tidak ada data yang diubah. Muat ulang halaman, dan jika masalah berlanjut periksa
            koneksi database.
          </p>
        </section>
      </>
    );
  }

  if (data.kind === "none") {
    return (
      <>
        <PageHeader title="Data" lead="Tabel observasi, statistik, dan jejak perubahan dataset." />
        <EmptyState
          title="Belum ada dataset"
          body="Database belum berisi dataset. Jalankan seed dataset demo Aceh (npm run db:seed), yang memeriksa checksum berkas sumber lebih dulu."
          action={{ href: "/app/methodology", label: "Baca asal data dan batasannya" }}
        />
        {admin && (
          <div className="mt-6">
            <CreateDatasetForm />
          </div>
        )}
      </>
    );
  }

  const { datasets, query, detail, analytics, page, events } = data;
  const flags = new Map<string, Variable[]>(analytics.result.points.map((p) => [p.code, p.flags]));
  const isDemo = detail.mode === "demo";
  const base = `/api/datasets/${detail.id}/export`;

  return (
    <>
      <PageHeader
        title="Data"
        lead="Tabel observasi, statistik deskriptif, dan jejak perubahan. Semua angka di halaman ini dibaca dari database, tanpa nilai contoh."
      />

      {datasets.length > 1 && (
        <nav aria-label="Pilih dataset" className="mb-5 flex flex-wrap gap-2">
          {datasets.map((d) => (
            <Link
              key={d.id}
              href={`/app/data?dataset=${encodeURIComponent(d.slug)}`}
              aria-current={d.id === detail.id ? "page" : undefined}
              className={
                d.id === detail.id
                  ? "rounded-full bg-forest px-3 py-1.5 text-sm font-semibold text-ivory"
                  : "rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-forest ring-1 ring-sage hover:bg-ivory"
              }
            >
              {d.name}
              {d.visibility === "private" ? " (privat)" : ""}
            </Link>
          ))}
        </nav>
      )}

      <div className="space-y-8">
        <DatasetMeta d={detail} />

        <div className="flex flex-wrap items-center gap-3">
          <a href={`${base}?scope=active`} className={downloadLink}>
            Unduh data aktif (CSV)
          </a>
          <a href={`${base}?scope=all`} className={downloadLink}>
            Unduh semua data dan metadata (CSV)
          </a>
          <Link href="/app/methodology" className="text-sm font-semibold text-forest underline underline-offset-4">
            Metodologi dan keterbatasan
          </Link>
        </div>

        {admin && (
          <section aria-labelledby="admin-title" className="space-y-3 rounded-lg border border-forest/30 bg-ivory p-4">
            <h2 id="admin-title" className="font-display text-xl text-forest">
              Kelola data (admin)
            </h2>
            {isDemo ? (
              <p className="max-w-prose text-sm text-charcoal">
                Dataset demo hanya mengizinkan eksklusi dan pemulihan observasi dengan alasan tertulis (tombol di kolom Aksi). Nilai sumber seed
                tidak dapat diubah. Untuk memasukkan data sendiri, buat dataset pribadi.
              </p>
            ) : detail.archived ? (
              <p className="text-sm text-charcoal">Dataset ini diarsipkan dan hanya dapat dibaca.</p>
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

        {analytics.result.n === 0 ? (
          <EmptyState
            title="Belum ada observasi aktif"
            body={
              detail.counts.total === 0
                ? "Dataset ini masih kosong. Statistik dan grafik muncul setelah ada observasi yang dipakai."
                : "Semua observasi dieksklusi atau diarsipkan, jadi tidak ada data aktif untuk dihitung."
            }
          />
        ) : (
          <>
            <StatsSection a={analytics} />
            <UnitNotes a={analytics} />
          </>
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
          units={{ area: detail.areaUnit, production: detail.productionUnit }}
        />

        <AuditTrail events={events.items} total={events.total} />
      </div>
    </>
  );
}
