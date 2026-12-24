import { formatInteger } from "@/lib/format";
import type { DataEventDTO } from "@/server/datasets/insights";

const LABEL: Record<string, string> = {
  seed: "Seed dataset",
  dataset_create: "Dataset dibuat",
  import: "Impor CSV",
  manual_create: "Observasi ditambah",
  edit: "Observasi diedit",
  exclude: "Observasi dieksklusi",
  restore: "Observasi dipulihkan",
  archive: "Diarsipkan",
  metadata_change: "Metadata diubah",
};

const dateFmt = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function detail(e: DataEventDTO): string {
  const s = e.summary as Record<string, unknown>;
  const str = (k: string) => (typeof s[k] === "string" ? (s[k] as string) : null);
  const num = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : null);
  switch (e.eventType) {
    case "seed":
      return `${num("rows_inserted") ?? "?"} baris. Sumber: ${str("citation") ?? "-"}. SHA-256 ${str("seed_file_sha256")?.slice(0, 12) ?? "-"}...`;
    case "import":
      return `${num("rows_imported") ?? "?"} baris, ${num("rows_with_warnings") ?? 0} dengan peringatan. SHA-256 berkas ${str("file_sha256")?.slice(0, 12) ?? "-"}...`;
    case "manual_create":
    case "edit":
    case "exclude":
    case "restore":
      return str("observation_code") ?? "";
    case "archive":
      return str("observation_code") ?? (s.scope === "dataset" ? "seluruh dataset" : "");
    case "metadata_change": {
      const ch = Array.isArray(s.changed) ? (s.changed as Array<{ field?: string }>) : [];
      return ch.map((c) => c.field).filter(Boolean).join(", ");
    }
    default:
      return "";
  }
}

export function AuditTrail({ events, total }: { events: DataEventDTO[]; total: number }) {
  return (
    <section aria-labelledby="audit-title" className="space-y-2">
      <h2 id="audit-title" className="font-display text-xl text-forest">
        Jejak perubahan
      </h2>
      <p className="text-sm text-muted">
        <span className="tnum">{formatInteger(total)}</span> peristiwa tercatat, terbaru di atas. Catatan ini hanya bisa ditambah, tidak diubah.
      </p>
      {events.length === 0 ? (
        <p className="rounded-lg border border-dashed border-sage bg-white/60 p-4 text-sm text-charcoal">Belum ada peristiwa.</p>
      ) : (
        <ol className="divide-y divide-sage/40 rounded-lg border border-sage bg-white">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <span className="tnum w-24 shrink-0 font-semibold text-forest">Revisi {e.revision}</span>
              <span className="min-w-[10rem] font-semibold">{LABEL[e.eventType] ?? e.eventType}</span>
              <span className="min-w-0 flex-1 text-charcoal">
                {detail(e)}
                {e.reason && <span className="block text-muted">Alasan: {e.reason}</span>}
              </span>
              <time dateTime={e.createdAt} className="tnum text-xs text-muted">
                {dateFmt.format(new Date(e.createdAt))} UTC
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
