import { formatNumber } from "@/lib/format";

export type ScatterPoint = { code: string; x: number; y: number; flagged: boolean };

/** Round-number axis ticks from 0 up to just past `max`. Pure layout, no data is altered. */
export function niceTicks(max: number, target = 5): number[] {
  if (!(max > 0) || !Number.isFinite(max)) return [0];
  const rough = max / target;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.999; v += step) ticks.push(Number(v.toFixed(12)));
  return ticks;
}

/** Fewest decimals that show the tick step exactly (0.025 -> 3). */
function decimalsFor(step: number): number {
  for (let d = 0; d <= 6; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9) return d;
  }
  return 6;
}

const W = 520;
const H = 340;
const M = { top: 16, right: 24, bottom: 56, left: 78 };

/**
 * Server-rendered SVG scatter plot. Flagged points (outside the IQR fence on any variable) are
 * drawn as hollow diamonds with their ID, so the flag does not rely on colour. Nothing is hidden.
 */
export function ScatterPlot({
  title,
  xLabel,
  yLabel,
  points,
  describedBy,
}: {
  title: string;
  xLabel: string;
  yLabel: string;
  points: ScatterPoint[];
  describedBy?: string;
}) {
  const xTicks = niceTicks(Math.max(...points.map((p) => p.x)));
  const yTicks = niceTicks(Math.max(...points.map((p) => p.y)));
  const xMax = xTicks.at(-1)!;
  const yMax = yTicks.at(-1)!;
  const sx = (v: number) => M.left + (v / xMax) * (W - M.left - M.right);
  const sy = (v: number) => H - M.bottom - (v / yMax) * (H - M.top - M.bottom);
  const xd = decimalsFor(xTicks[1] ?? 1);
  const yd = decimalsFor(yTicks[1] ?? 1);
  const flagged = points.filter((p) => p.flagged);

  return (
    <figure className="min-w-0 border border-forest/20 bg-paper p-3">
      <figcaption className="px-1 pb-2 text-sm font-semibold text-forest">{title}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${title}. ${points.length} titik data, ${flagged.length} ditandai sebagai nilai ekstrem.`}
        aria-describedby={describedBy}
        className="h-auto w-full max-sm:[&_text]:text-[16px]"
      >
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={M.left} x2={W - M.right} y1={sy(t)} y2={sy(t)} stroke="#90a888" strokeOpacity={0.35} />
            <text x={M.left - 8} y={sy(t) + 4} textAnchor="end" fontSize={11} fill="#5b655f">
              {formatNumber(t, yd)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <g key={`x${t}`}>
            <line x1={sx(t)} x2={sx(t)} y1={H - M.bottom} y2={H - M.bottom + 4} stroke="#5b655f" />
            <text x={sx(t)} y={H - M.bottom + 17} textAnchor="middle" fontSize={11} fill="#5b655f">
              {formatNumber(t, xd)}
            </text>
          </g>
        ))}
        <line x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} stroke="#5b655f" />
        <line x1={M.left} x2={M.left} y1={M.top} y2={H - M.bottom} stroke="#5b655f" />
        <text x={(M.left + W - M.right) / 2} y={H - 8} textAnchor="middle" fontSize={12} fill="#252b28">
          {xLabel}
        </text>
        <text transform={`translate(13 ${(M.top + H - M.bottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill="#252b28">
          {yLabel}
        </text>
        {points.map((p) =>
          p.flagged ? (
            <g key={p.code}>
              <path
                d={`M ${sx(p.x)} ${sy(p.y) - 6} L ${sx(p.x) + 6} ${sy(p.y)} L ${sx(p.x)} ${sy(p.y) + 6} L ${sx(p.x) - 6} ${sy(p.y)} Z`}
                fill="#ffffff"
                stroke="#7a4f1b"
                strokeWidth={2}
              >
                <title>{`${p.code}: ${formatNumber(p.x, 6)}, ${formatNumber(p.y, 2)} (nilai ekstrem)`}</title>
              </path>
              {/* near the right edge the label goes to the left of the marker so it is not clipped */}
              <text
                x={sx(p.x) > W - M.right - 90 ? sx(p.x) - 9 : sx(p.x) + 9}
                y={sy(p.y) + 4}
                textAnchor={sx(p.x) > W - M.right - 90 ? "end" : "start"}
                fontSize={10}
                fill="#7a4f1b"
              >
                {p.code}
              </text>
            </g>
          ) : (
            <circle key={p.code} cx={sx(p.x)} cy={sy(p.y)} r={4} fill="#173d32" fillOpacity={0.8}>
              <title>{`${p.code}: ${formatNumber(p.x, 6)}, ${formatNumber(p.y, 2)}`}</title>
            </circle>
          ),
        )}
      </svg>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="4" fill="#173d32" />
          </svg>
          satu kebun
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true">
            <path d="M7 1 L13 7 L7 13 L1 7 Z" fill="#fff" stroke="#7a4f1b" strokeWidth="2" />
          </svg>
          nilai ekstrem (tetap dipakai)
        </span>
      </p>
    </figure>
  );
}
