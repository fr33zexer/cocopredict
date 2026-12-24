import { StatusChip } from "@/components/ui/status-chip";
import { formatInteger } from "@/lib/format";
import type { DatasetDetail } from "@/server/datasets/service";

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-charcoal">{children}</dd>
    </div>
  );
}

/** Definition, source and quality status of the selected dataset. Everything comes from the database row. */
export function DatasetMeta({ d }: { d: DatasetDetail }) {
  return (
    <section aria-labelledby="meta-title" className="rounded-lg border border-sage bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="meta-title" className="font-display text-xl text-forest">
          {d.name}
        </h2>
        {d.qualityState === "provisional" && <StatusChip tone="provisional" />}
        <StatusChip tone="neutral" label={d.mode === "demo" ? "Demo publik" : "Dataset pribadi (hanya admin)"} />
        {d.stale && <StatusChip tone="stale" />}
        {d.archived && <StatusChip tone="stale" label="Diarsipkan (hanya baca)" />}
      </div>
      {d.description && <p className="mt-2 max-w-prose text-sm text-charcoal">{d.description}</p>}
      {d.qualityNotes && <p className="mt-2 max-w-prose rounded-md bg-ochre-wash p-3 text-sm text-charcoal">{d.qualityNotes}</p>}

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
        <Item label="Observasi">
          <span className="tnum">
            {formatInteger(d.counts.included)} dipakai, {formatInteger(d.counts.excluded)} dieksklusi, {formatInteger(d.counts.archived)} diarsipkan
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
