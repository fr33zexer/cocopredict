import { formatNumber as number } from "@/lib/format";
import type { Evaluation } from "@/server/modeling/evaluate";

const axis = new Intl.NumberFormat("id-ID", { maximumSignificantDigits: 3, notation: "compact" });

function Plot({ data, residual, highlight }: { data: Evaluation["oof"]; residual: boolean; highlight?: string }) {
  const values = data.flatMap(p => [p.actual, residual ? p.residual : p.main]);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const low = residual ? Math.min(0, ...data.map(p => p.residual)) : min;
  const high = residual ? Math.max(0, ...data.map(p => p.residual)) : max;
  const x = (v: number) => 56 + 300 * (v - min) / (max - min || 1);
  const y = (v: number) => 203 - 182 * (v - low) / (high - low || 1);
  const title = residual ? "Residual OOF" : "Produksi aktual dan OOF";
  return (
    <figure className="min-w-0 rounded-lg border border-sage/60 bg-white p-4">
      <figcaption className="font-semibold text-forest">{title}</figcaption>
      <p className="mt-1 text-xs text-muted">{residual ? "Sumbu Y menunjukkan selisih aktual dan OOF." : "Sumbu Y menunjukkan hasil validasi di luar lipatan (OOF)."}</p>
      <svg viewBox="0 0 378 248" role="img" aria-label={title + " terhadap produksi aktual"} className="mt-2 w-full text-muted">
        {[0, 0.25, 0.5, 0.75, 1].map(step => {
          const a = min + step * (max - min);
          const b = low + step * (high - low);
          return (
            <g key={step} fontSize="12" fill="currentColor">
              <path d={`M56 ${y(b)}H356 M${x(a)} 21V203`} stroke="#e3e9df" />
              <text x={49} y={y(b) + 4} textAnchor="end">{axis.format(b)}</text>
              <text x={x(a)} y={223} textAnchor="middle">{axis.format(a)}</text>
            </g>
          );
        })}
        <path d={`M56 ${y(residual ? 0 : min)}L356 ${y(residual ? 0 : max)}`} stroke="#4f6b4a" strokeDasharray="5 4" />
        {data.map(p => {
          const value = residual ? p.residual : p.main;
          return (
            <circle key={p.code} cx={x(p.actual)} cy={y(value)} r={p.code === highlight ? 6 : 4.5}
              fill={p.code === highlight ? "#9a3b2b" : "#173d32"} stroke="white" strokeWidth="1" opacity="0.87">
              <title>{p.code} · {number(p.actual)} / {number(value)}</title>
            </circle>
          );
        })}
        <text x="206" y="245" textAnchor="middle" fontSize="13" fill="currentColor">Produksi aktual</text>
      </svg>
      <p className="mt-2 text-sm text-muted">
        {residual ? "Aktual dikurangi OOF. Garis putus-putus menunjukkan galat nol." : "Garis diagonal menunjukkan nilai OOF yang sama dengan aktual."}
      </p>
    </figure>
  );
}

export function Diagnostics({ result, unit }: { result: Evaluation; unit: string }) {
  const ordered = result.diagnostics.toSorted((a, b) => (b.cook ?? 0) - (a.cook ?? 0));
  const top = ordered[0]!;
  const folds = new Map(result.oof.map(p => [p.code, p]));
  return (
    <section className="mt-8">
      <h2 className="font-display text-2xl text-forest">Galat dan pengaruh observasi</h2>
      <p className="mt-2 text-sm text-muted">Kedua sumbu dalam {unit}. Tiap titik mewakili satu observasi yang disisihkan saat validasi.</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Plot data={result.oof} residual={false} highlight={top.cook === null ? undefined : top.code} />
        <Plot data={result.oof} residual highlight={top.cook === null ? undefined : top.code} />
      </div>
      <div className="mt-4 rounded-lg border border-sage/60 bg-white p-5">
        <h3 className="text-lg font-semibold text-forest">Jarak Cook</h3>
        <p className="mt-2 max-w-prose text-sm leading-relaxed">
          {top.cook === null ? "Nilainya tidak terdefinisi karena galat pelatihan mendekati nol." : (
            <><strong className="text-clay">{top.code}</strong> (titik merah) paling berpengaruh pada koefisien model data lengkap.
              Observasi ini tetap disertakan. Jarak Cook membantu meninjau pengaruh tiap baris, tanpa menghapusnya.</>
          )}
        </p>
        {top.cook !== null && <ol className="mt-4 space-y-2 text-sm">
          {ordered.slice(0, 4).map(p => (
            <li key={p.code} className="tnum grid grid-cols-[minmax(0,1fr)_2fr_4rem] items-center gap-3">
              <span className="break-all">{p.code}</span>
              <div className="h-2 rounded bg-ivory">
                <div className={p.code === top.code ? "h-2 rounded bg-clay" : "h-2 rounded bg-sage-ink"}
                  style={{ width: (top.cook ? 100 * p.cook! / top.cook : 0) + "%" }} />
              </div>
              <span className="text-right">{number(p.cook!, 4)}</span>
            </li>
          ))}
        </ol>}
        <details className="mt-5 border-t border-sage/50 pt-3">
          <summary className="cursor-pointer text-sm font-semibold text-forest">Lihat semua observasi ({ordered.length})</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="tnum w-full whitespace-nowrap text-right text-sm">
              <thead><tr>
                {["Kode", "Aktual", "OOF", "Residual OOF", "Residual latih", "Leverage", "Cook"].map(col =>
                  <th key={col} className="px-2 py-2 first:text-left">{col}</th>)}
              </tr></thead>
              <tbody>{ordered.map(p => {
                const fold = folds.get(p.code)!;
                return <tr key={p.code} className="border-t border-sage/40">
                  <th scope="row" className="px-2 py-2 text-left">{p.code}</th>
                  {[fold.actual, fold.main, fold.residual, p.residual, p.leverage, p.cook].map((v, i) =>
                    <td key={i} className="px-2">{v === null ? "—" : number(v, 4)}</td>)}
                </tr>;
              })}</tbody>
            </table>
          </div>
        </details>
      </div>
    </section>
  );
}
