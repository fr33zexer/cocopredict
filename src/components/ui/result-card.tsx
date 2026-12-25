import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";
import { EmptyState } from "./empty-state";
import { StatusChip } from "./status-chip";

export type PredictionDisplay = {
  /** Raw model output. Shown as computed: never clamped, never rounded before display. */
  value: number;
  unit: string;
  modelLabel: string;
  datasetLabel: string;
  provisional: boolean;
  stale: boolean;
  extrapolated: boolean;
  breakdown?: { intercept: number; ageTerm: number; areaTerm: number };
  /** Readable equation shown under the number. */
  equation?: string;
};

/**
 * Result of one prediction. Without a result it renders an honest empty state instead of
 * a number. A negative value is displayed as-is and labelled as a mathematical estimate
 * that is physically impossible.
 */
export function ResultCard({
  result,
  emptyTitle = "Belum ada hasil",
  emptyBody,
}: {
  result: PredictionDisplay | null;
  emptyTitle?: string;
  emptyBody?: string;
}) {
  if (!result) {
    return <EmptyState title={emptyTitle} body={emptyBody ?? "Hasil prediksi akan tampil di sini."} />;
  }
  const negative = result.value < 0;
  return (
    <article
      aria-label="Hasil prediksi"
      data-negative={negative}
      className={cn(
        "rounded-lg border p-5",
        negative ? "border-clay/40 bg-clay-wash" : "border-sage bg-white",
        result.extrapolated && "border-dashed border-ochre",
      )}
    >
      <div className="flex flex-wrap gap-2">
        {result.provisional && <StatusChip tone="provisional" />}
        {result.stale && <StatusChip tone="stale" />}
        {result.extrapolated && <StatusChip tone="extrapolation" />}
        {negative && <StatusChip tone="negative" />}
      </div>

      <p className={cn("mt-4 font-display text-4xl tnum", negative ? "text-clay" : "text-forest")}>
        {formatNumber(result.value, 2)} <span className="font-sans text-base font-medium">{result.unit}</span>
      </p>

      {negative && (
        <p className="mt-2 text-sm text-clay">
          Estimasi matematis, tidak mungkin secara fisik. Jangan dipakai sebagai dasar keputusan panen.
        </p>
      )}

      {result.equation && <p className="mt-3 text-sm leading-relaxed tnum wrap-anywhere">{result.equation}</p>}

      <p className="mt-4 text-xs text-muted">
        {result.datasetLabel} · {result.modelLabel}
      </p>

      {result.breakdown && (
        <details className="mt-3 border-t border-charcoal/10 pt-3 text-sm">
          <summary className="cursor-pointer text-muted">Detail teknis</summary>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 tnum">
            <dt className="text-muted">Intersep</dt>
            <dd>{formatNumber(result.breakdown.intercept, 3)}</dd>
            <dt className="text-muted">Kontribusi umur</dt>
            <dd>{formatNumber(result.breakdown.ageTerm, 3)}</dd>
            <dt className="text-muted">Kontribusi luas</dt>
            <dd>{formatNumber(result.breakdown.areaTerm, 3)}</dd>
            <dt className="text-muted">Jumlah</dt>
            <dd>{formatNumber(result.value, 3)}</dd>
          </dl>
        </details>
      )}
    </article>
  );
}
