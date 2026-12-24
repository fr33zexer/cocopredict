import Link from "next/link";
import { StatusChip } from "@/components/ui/status-chip";
import { formatInteger, formatNumber } from "@/lib/format";
import type { Variable } from "@/lib/data/stats";
import type { ObservationDTO, ObservationPage, RowStatus } from "@/server/datasets/observations";
import { RowActions } from "./admin/row-actions";

export const STATUS_LABEL: Record<RowStatus, string> = {
  included: "Dipakai",
  excluded: "Dieksklusi",
  archived: "Diarsipkan",
};

const VAR_LABEL: Record<Variable, string> = { age: "umur", area: "luas", production: "produksi" };

export type TableQuery = { dataset: string; status: string; q: string; sort: string; dir: string; page: number };

export function tableHref(q: TableQuery, patch: Partial<TableQuery>): string {
  const m = { ...q, ...patch };
  const p = new URLSearchParams({ dataset: m.dataset });
  if (m.status !== "all") p.set("status", m.status);
  if (m.q) p.set("q", m.q);
  if (m.sort !== "code") p.set("sort", m.sort);
  if (m.dir !== "asc") p.set("dir", m.dir);
  if (m.page > 1) p.set("page", String(m.page));
  return `/app/data?${p.toString()}`;
}

const SORTABLE: Array<[string, string, "left" | "right"]> = [
  ["code", "ID", "left"],
  ["age", "Umur (tahun)", "right"],
  ["area", "Luas", "right"],
  ["production", "Produksi", "right"],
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

  const field = "mt-1 block rounded-md border border-sage bg-white px-3 py-2 text-sm";
  return (
    <section aria-labelledby="obs-title" className="space-y-3">
      <h2 id="obs-title" className="font-display text-xl text-forest">
        Observasi
      </h2>

      <form method="get" action="/app/data" className="flex flex-wrap items-end gap-3 rounded-lg border border-sage bg-white p-3">
        <input type="hidden" name="dataset" value={query.dataset} />
        <div>
          <label htmlFor="f-status" className="block text-xs font-semibold text-forest">
            Status
          </label>
          <select id="f-status" name="status" defaultValue={query.status} className={field}>
            <option value="all">Semua</option>
            <option value="included">Dipakai</option>
            <option value="excluded">Dieksklusi</option>
            <option value="archived">Diarsipkan</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-q" className="block text-xs font-semibold text-forest">
            Cari ID
          </label>
          <input id="f-q" name="q" defaultValue={query.q} maxLength={64} className={field} />
        </div>
        <div>
          <label htmlFor="f-sort" className="block text-xs font-semibold text-forest">
            Urutkan
          </label>
          <select id="f-sort" name="sort" defaultValue={query.sort} className={field}>
            {SORTABLE.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-dir" className="block text-xs font-semibold text-forest">
            Arah
          </label>
          <select id="f-dir" name="dir" defaultValue={query.dir} className={field}>
            <option value="asc">Naik</option>
            <option value="desc">Turun</option>
          </select>
        </div>
        <button type="submit" className="rounded-md bg-forest px-4 py-2 text-sm font-semibold text-ivory hover:bg-forest/90">
          Terapkan
        </button>
        <Link href={`/app/data?dataset=${encodeURIComponent(query.dataset)}`} className="px-2 py-2 text-sm font-semibold text-forest underline underline-offset-4">
          Atur ulang
        </Link>
      </form>

      <p className="tnum text-sm text-muted" aria-live="polite">
        {formatInteger(page.total)} observasi cocok dengan filter. Halaman {current} dari {pages}.
      </p>

      {page.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-sage bg-white/60 p-4 text-sm text-charcoal">
          Tidak ada observasi yang cocok dengan filter ini.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-sage bg-white">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <caption className="sr-only">Observasi dataset, nilai sesuai sumber</caption>
            <thead className="bg-ivory text-xs text-muted">
              <tr>
                {SORTABLE.map(([k, label, align]) => {
                  const active = query.sort === k;
                  const nextDir = active && query.dir === "asc" ? "desc" : "asc";
                  return (
                    <th
                      key={k}
                      scope="col"
                      aria-sort={active ? (query.dir === "asc" ? "ascending" : "descending") : undefined}
                      className={`px-3 py-2 ${align === "right" ? "text-right" : ""}`}
                    >
                      <Link href={tableHref(query, { sort: k, dir: nextDir, page: 1 })} className="font-semibold underline-offset-4 hover:underline">
                        {label}
                        {k === "area" ? ` (${units.area})` : k === "production" ? ` (${units.production})` : ""}
                        {active ? (query.dir === "asc" ? " ↑" : " ↓") : ""}
                      </Link>
                    </th>
                  );
                })}
                <th scope="col" className="px-3 py-2">Status</th>
                <th scope="col" className="px-3 py-2">Flag IQR</th>
                <th scope="col" className="px-3 py-2">Alasan / catatan</th>
                {showActions && <th scope="col" className="px-3 py-2">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-sage/40 align-top">
              {page.items.map((o) => (
                <Row key={o.id} o={o} flags={flags.get(o.observationCode) ?? []} actions={showActions ? { datasetId, revision, isDemo } : null} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Halaman observasi" className="flex items-center gap-3 text-sm">
          {current > 1 ? (
            <Link href={tableHref(query, { page: current - 1 })} className="font-semibold text-forest underline underline-offset-4">
              Sebelumnya
            </Link>
          ) : (
            <span className="text-muted">Sebelumnya</span>
          )}
          {current < pages ? (
            <Link href={tableHref(query, { page: current + 1 })} className="font-semibold text-forest underline underline-offset-4">
              Berikutnya
            </Link>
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
  actions,
}: {
  o: ObservationDTO;
  flags: Variable[];
  actions: { datasetId: string; revision: number; isDemo: boolean } | null;
}) {
  const muted = o.rowStatus !== "included" ? "text-muted" : "";
  return (
    <tr className={muted}>
      <th scope="row" className="px-3 py-2 font-semibold">
        {o.observationCode}
      </th>
      <td className="tnum px-3 py-2 text-right">{formatNumber(Number(o.treeAgeYears), 4)}</td>
      <td className="tnum px-3 py-2 text-right">{formatNumber(Number(o.areaHa), 6)}</td>
      <td className="tnum px-3 py-2 text-right">{formatNumber(Number(o.production), 2)}</td>
      <td className="px-3 py-2">
        {o.rowStatus === "included" ? (
          <StatusChip tone="neutral" label={STATUS_LABEL.included} className="text-forest" />
        ) : o.rowStatus === "excluded" ? (
          <StatusChip tone="provisional" label={STATUS_LABEL.excluded} />
        ) : (
          <StatusChip tone="neutral" label={STATUS_LABEL.archived} />
        )}
      </td>
      <td className="px-3 py-2 text-xs">
        {flags.length > 0 ? <span className="font-semibold text-ochre-ink">{flags.map((f) => VAR_LABEL[f]).join(", ")}</span> : <span className="text-muted">-</span>}
      </td>
      <td className="max-w-[16rem] px-3 py-2 text-xs">
        {o.exclusionReason && <p>Eksklusi: {o.exclusionReason}</p>}
        {o.notes && <p>{o.notes}</p>}
        {o.origin === "seed_actual" ? <p className="text-muted">Seed sumber, nilai tidak dapat diubah</p> : null}
      </td>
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
