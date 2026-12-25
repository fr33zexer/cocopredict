import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { formatInteger, formatNumber } from "@/lib/format";
import type { Variable } from "@/lib/data/stats";
import type { ObservationDTO, ObservationPage, RowStatus } from "@/server/datasets/observations";
import { RowActions } from "./admin/row-actions";

export const STATUS_LABEL: Record<RowStatus, string> = {
  included: "Dipakai",
  excluded: "Dikecualikan",
  archived: "Diarsipkan",
};

const VAR_LABEL: Record<Variable, string> = { age: "umur", area: "luas", production: "hasil" };

export type TableQuery = { dataset: string; status: string; q: string; sort: string; dir: string; page: number };

export function tableHref(q: TableQuery, patch: Partial<TableQuery>): string {
  const m = { ...q, ...patch };
  const p = new URLSearchParams({ dataset: m.dataset });
  if (m.status !== "all") p.set("status", m.status);
  if (m.q) p.set("q", m.q);
  if (m.sort !== "code") p.set("sort", m.sort);
  if (m.dir !== "asc") p.set("dir", m.dir);
  if (m.page > 1) p.set("page", String(m.page));
  return `/data?${p.toString()}`;
}

const SORTABLE: Array<[string, string, "left" | "right"]> = [
  ["code", "ID", "left"],
  ["age", "Umur", "right"],
  ["area", "Luas", "right"],
  ["production", "Hasil", "right"],
];

export function ObservationTable({
  page,
  query,
  flags,
  admin,
  isDemo,
  datasetId,
  revision,
  readOnly,
  units,
}: {
  page: ObservationPage;
  query: TableQuery;
  flags: Map<string, Variable[]>;
  admin: boolean;
  isDemo: boolean;
  datasetId: string;
  revision: number;
  readOnly: boolean;
  units: { area: string; production: string };
}) {
  const pageSize = page.limit;
  const pages = Math.max(1, Math.ceil(page.total / pageSize));
  const current = Math.min(query.page, pages);
  const showActions = admin && !readOnly;
  // An empty notes column only makes the table wider on a phone.
  const showNotes = page.items.some((o) => o.exclusionReason || o.notes);
  const unitFor: Record<string, string> = { age: "tahun", area: units.area, production: units.production };

  const field = "mt-1 block min-h-11 w-full border border-forest/30 bg-paper px-3 py-2 text-base";
  return (
    <section aria-labelledby="obs-title" className="space-y-4">
      <h2 id="obs-title" className="font-display text-3xl text-forest">Semua baris data</h2>

      <form method="get" action="/data" className="grid grid-cols-2 items-end gap-3 border-y border-forest/15 py-4 sm:flex sm:flex-wrap">
        <input type="hidden" name="dataset" value={query.dataset} />
        <div>
          <label htmlFor="f-status" className="block text-xs font-semibold text-forest">Status</label>
          <select id="f-status" name="status" defaultValue={query.status} className={field}>
            <option value="all">Semua</option>
            <option value="included">Dipakai</option>
            <option value="excluded">Dikecualikan</option>
            <option value="archived">Diarsipkan</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-q" className="block text-xs font-semibold text-forest">Cari ID</label>
          <input id="f-q" name="q" defaultValue={query.q} maxLength={64} className={field} />
        </div>
        <div>
          <label htmlFor="f-sort" className="block text-xs font-semibold text-forest">Urutkan</label>
          <select id="f-sort" name="sort" defaultValue={query.sort} className={field}>
            {SORTABLE.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="f-dir" className="block text-xs font-semibold text-forest">Arah</label>
          <select id="f-dir" name="dir" defaultValue={query.dir} className={field}>
            <option value="asc">Kecil ke besar</option>
            <option value="desc">Besar ke kecil</option>
          </select>
        </div>
        <Button type="submit">Terapkan</Button>
        <Link href={`/data?dataset=${encodeURIComponent(query.dataset)}`} className="link-line justify-center text-forest">
          Atur ulang
        </Link>
      </form>

      <p className="tnum text-sm text-muted" aria-live="polite">
        {formatInteger(page.total)} baris data cocok. Halaman {current} dari {pages}.
      </p>
      <p className="text-xs text-muted sm:hidden">Geser tabel ke samping untuk melihat kolom lainnya.</p>

      {page.items.length === 0 ? (
        <p className="border border-dashed border-sage bg-paper/60 p-4 text-sm">Tidak ada baris data yang cocok dengan pilihan ini.</p>
      ) : (
        <div className="overflow-x-auto border border-forest/20 bg-paper" role="region" aria-label="Tabel data" tabIndex={0}>
          <table className={"w-full text-left text-sm " + (showActions ? "min-w-[46rem]" : "min-w-[34rem]")}>
            <caption className="sr-only">Baris data, nilai sesuai sumber</caption>
            <thead className="border-b border-forest/15 text-xs text-muted">
              <tr>
                {SORTABLE.map(([k, label, align]) => {
                  const active = query.sort === k;
                  const nextDir = active && query.dir === "asc" ? "desc" : "asc";
                  return (
                    <th key={k} scope="col" aria-sort={active ? (query.dir === "asc" ? "ascending" : "descending") : undefined}
                      className={`px-3 py-3 ${align === "right" ? "text-right" : ""}`}>
                      <Link href={tableHref(query, { sort: k, dir: nextDir, page: 1 })} className="font-semibold underline-offset-4 hover:underline">
                        {label}
                        {unitFor[k] ? ` (${unitFor[k]})` : ""}
                        {active ? (query.dir === "asc" ? " ↑" : " ↓") : ""}
                      </Link>
                    </th>
                  );
                })}
                <th scope="col" className="px-3 py-3">Status</th>
                <th scope="col" className="px-3 py-3">Nilai ekstrem</th>
                {showNotes && <th scope="col" className="px-3 py-3">Alasan / catatan</th>}
                {showActions && <th scope="col" className="px-3 py-3">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-forest/15 align-top">
              {page.items.map((o) => (
                <Row key={o.id} o={o} flags={flags.get(o.observationCode) ?? []} showNotes={showNotes}
                  actions={showActions ? { datasetId, revision, isDemo } : null} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Halaman data" className="flex items-center gap-4 text-sm">
          {current > 1 ? (
            <Link href={tableHref(query, { page: current - 1 })} className="link-line text-forest">Sebelumnya</Link>
          ) : (
            <span className="text-muted">Sebelumnya</span>
          )}
          {current < pages ? (
            <Link href={tableHref(query, { page: current + 1 })} className="link-line text-forest">Berikutnya</Link>
          ) : (
            <span className="text-muted">Berikutnya</span>
          )}
        </nav>
      )}
    </section>
  );
}

function Row({
  o,
  flags,
  showNotes,
  actions,
}: {
  o: ObservationDTO;
  flags: Variable[];
  showNotes: boolean;
  actions: { datasetId: string; revision: number; isDemo: boolean } | null;
}) {
  const muted = o.rowStatus !== "included" ? "text-muted" : "";
  return (
    <tr className={muted}>
      <th scope="row" className="whitespace-nowrap px-3 py-2.5 font-semibold">{o.observationCode}</th>
      <td className="tnum px-3 py-2.5 text-right">{formatNumber(Number(o.treeAgeYears), 4)}</td>
      <td className="tnum px-3 py-2.5 text-right">{formatNumber(Number(o.areaHa), 6)}</td>
      <td className="tnum px-3 py-2.5 text-right">{formatNumber(Number(o.production), 2)}</td>
      <td className="whitespace-nowrap px-3 py-2">
        {o.rowStatus === "included" ? <span className="text-xs">{STATUS_LABEL.included}</span>
          : <StatusChip tone={o.rowStatus === "excluded" ? "provisional" : "neutral"} label={STATUS_LABEL[o.rowStatus]} />}
      </td>
      <td className="px-3 py-2.5 text-xs">
        {flags.length > 0 ? <span className="font-semibold text-ochre-ink">{flags.map((f) => VAR_LABEL[f]).join(", ")}</span> : <span className="text-muted">-</span>}
      </td>
      {showNotes && (
        <td className="max-w-[16rem] px-3 py-2.5 text-xs wrap-anywhere">
          {o.exclusionReason && <p>Dikecualikan: {o.exclusionReason}</p>}
          {o.notes && <p>{o.notes}</p>}
        </td>
      )}
      {actions && (
        <td className="px-3 py-2">
          <RowActions
            datasetId={actions.datasetId}
            revision={actions.revision}
            isDemo={actions.isDemo}
            row={{ id: o.id, code: o.observationCode, status: o.rowStatus, age: o.treeAgeYears, area: o.areaHa, production: o.production, notes: o.notes }}
          />
        </td>
      )}
    </tr>
  );
}
