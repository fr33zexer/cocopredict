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
  /** LOOCV MAE of the model that produced this value, in the same unit. */
  typicalError?: number;
  stale: boolean;
  extrapolated: boolean;
  breakdown?: { intercept: number; ageTerm: number; areaTerm: number };
  /** Readable equation, shown with the technical details. */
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
    return <EmptyState title={emptyTitle} body={emptyBody ?? "Hasil perkiraan akan tampil di sini."} />;
  }
  const negative = result.value < 0;
  return (
    <article
      aria-label="Hasil prediksi"
      data-negative={negative}
      className={cn(
        "min-w-0 border p-5 sm:p-6",
        negative ? "border-clay/50 bg-clay-wash" : "border-forest/20 bg-paper",
        result.extrapolated && "border-dashed border-ochre",
      )}
    >
      <div className="mb-4 flex flex-wrap gap-2 empty:hidden">
        {result.stale && <StatusChip tone="stale" />}
        {result.extrapolated && <StatusChip tone="extrapolation" />}
        {negative && <StatusChip tone="negative" />}
      </div>

      <p className="eyebrow text-muted">Perkiraan hasil setahun</p>
      <p className={cn("mt-1 break-words font-display text-6xl leading-none", negative ? "text-clay" : "text-forest")}>
        {formatNumber(result.value, 2)} <span className="font-sans text-base font-medium">{result.unit}</span>
      </p>
      {result.typicalError !== undefined && Number.isFinite(result.typicalError) && (
        <p className="mt-2 text-xs text-muted">
          {`Rata-rata meleset sekitar ${formatNumber(result.typicalError, 0)} ${result.unit}`}
        </p>
      )}

      {negative && (
        <p className="mt-3 text-sm text-clay">
          Estimasi matematis, tidak mungkin secara fisik. Jangan dipakai sebagai dasar keputusan panen.
        </p>
      )}

      <p className="mt-4 text-xs text-muted">
        {result.datasetLabel} · {result.modelLabel}
      </p>

      {result.breakdown && (
        <details className="mt-3 border-t border-charcoal/15 pt-3 text-sm">
          <summary className="cursor-pointer text-muted">Detail teknis</summary>
          {result.equation && <p className="mt-2 leading-relaxed tnum wrap-anywhere">{result.equation}</p>}
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 tnum">
            <dt className="text-muted">Intersep</dt>
            <dd className="text-right">{formatNumber(result.breakdown.intercept, 3)}</dd>
            <dt className="text-muted">Kontribusi umur</dt>
            <dd className="text-right">{formatNumber(result.breakdown.ageTerm, 3)}</dd>
            <dt className="text-muted">Kontribusi luas</dt>
            <dd className="text-right">{formatNumber(result.breakdown.areaTerm, 3)}</dd>
            <dt className="text-muted">Jumlah</dt>
            <dd className="text-right">{formatNumber(result.value, 3)}</dd>
          </dl>
        </details>
      )}
    </article>
  );
}
