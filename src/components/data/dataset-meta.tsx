import { formatInteger } from "@/lib/format";
import type { DatasetDetail } from "@/server/datasets/service";

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-charcoal">{children}</dd>
    </div>
  );
}

/** Definition and source of the selected dataset. Everything comes from the database row. */
export function DatasetMeta({ d }: { d: DatasetDetail }) {
  return (
    <section aria-labelledby="meta-title">
      <h3 id="meta-title" className="font-display text-2xl text-forest">Keterangan data</h3>
      {d.mode === "demo" && d.description && <p className="mt-2 max-w-prose text-sm">{d.description}</p>}

      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <Item label="Satuan produksi">{d.productionUnit}</Item>
        <Item label="Satuan luas">{d.areaUnit}</Item>
        <Item label="Periode">
          <code>{d.periodKey}</code>
          {d.periodDefinition && <span className="block text-muted">{d.periodDefinition}</span>}
        </Item>
        <Item label="Tingkat observasi">{d.observationLevel ?? "Belum dicatat"}</Item>
        <Item label="Definisi umur">{d.ageDefinition ?? "Belum dicatat"}</Item>
        <Item label="Revisi data">
          <span className="tnum">{d.revision}</span>
        </Item>
        <Item label="Baris data">
          <span className="tnum">
            {formatInteger(d.counts.included)} dipakai, {formatInteger(d.counts.excluded)} dikecualikan, {formatInteger(d.counts.archived)} diarsipkan
          </span>
        </Item>
        <Item label="Sumber">
          {d.sourceTitle ?? "Belum dicatat"}
          {d.sourceLocator && <span className="block text-muted">{d.sourceLocator}</span>}
          {d.sourceUrl && /^https?:\/\//i.test(d.sourceUrl) && (
            <a href={d.sourceUrl} rel="noopener noreferrer" target="_blank" className="block break-all font-semibold text-forest underline underline-offset-4">
              {d.sourceUrl}
            </a>
          )}
        </Item>
        <Item label="Checksum SHA-256 berkas sumber">
          {d.sourceSha256 ? <code className="break-all text-xs">{d.sourceSha256}</code> : "Tidak ada"}
        </Item>
      </dl>
    </section>
  );
}
