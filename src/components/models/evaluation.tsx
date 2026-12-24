import { formatNumber as num } from "@/lib/format";
import type { Evaluation } from "@/server/modeling/evaluate";
import { Diagnostics } from "./diagnostics";

export function EvaluationPanel({ result, unit, areaUnit }: { result: Evaluation; unit: string; areaUnit: string }) {
  const { coefficients, ranges, metrics } = result;
  const comparisons = [
    ["Umur + luas", metrics.main], ["Luas saja", metrics.area], ["Rata-rata", metrics.average],
  ] as const;
  const winner = comparisons.toSorted((a, b) => a[1].rmse - b[1].rmse)[0]!;
  const best = comparisons.filter(([, m]) => m.rmse === winner[1].rmse).map(([label]) => label);
  return (
    <>
      <section aria-labelledby="validation" className="mt-5 overflow-hidden rounded-lg border border-sage/60 bg-white">
        <div className="p-4 sm:p-6">
          <h2 id="validation" className="font-display text-2xl text-forest">Validasi silang</h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">
            Setiap putaran LOOCV menyisihkan satu observasi. Ketiga model memakai pembagian yang sama.
            MAE dan RMSE dalam {unit}. R² dihitung dari seluruh hasil validasi yang digabung.
          </p>
        </div>
        <table className="tnum w-full table-fixed text-right text-xs sm:text-base">
          <thead className="border-y border-sage/50 bg-ivory text-muted">
            <tr>{["Model", "MAE", "RMSE", "R²"].map((h, i) =>
              <th key={h} scope="col" className={i ? "py-3 pr-2 sm:pr-6" : "w-[31%] py-3 pl-3 text-left sm:pl-6"}>{h}</th>)}</tr>
          </thead>
          <tbody>{comparisons.map(([name, metric], i) => (
            <tr key={name} className={i === 0 ? "bg-forest text-ivory" : "border-b border-sage/40"}>
              <th scope="row" className="py-4 pl-3 text-left font-semibold sm:pl-6">{name}</th>
              {[metric.mae, metric.rmse, metric.r2].map((v, j) => (
                <td key={j} className="break-words py-3 pr-2 sm:pr-6">{num(v, j === 2 ? 4 : 2)}</td>
              ))}
            </tr>
          ))}</tbody>
        </table>
        <p className="px-4 py-4 text-sm leading-relaxed sm:px-6">
          <strong className="text-forest">{best.join(" dan ")}</strong> memiliki RMSE terendah pada sampel ini.
          Model utama tetap memakai umur dan luas. Belum ada pengujian dengan sampel independen.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-2xl text-forest">Koefisien model lengkap</h2>
        <p className="mt-2 text-sm text-muted">OLS dengan intersep pada seluruh observasi. R² pelatihan {num(metrics.trainR2, 6)}.</p>
        <dl className="mt-4 grid divide-y divide-sage/60 rounded-lg border border-sage/60 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {([
            ["Intersep", coefficients.intercept, unit],
            ["Umur", coefficients.age, unit + " per tahun umur"],
            ["Luas", coefficients.area, unit + " per " + areaUnit],
          ] as const).map(([label, value, description]) => (
            <div key={label} className="p-4 sm:p-5">
              <dt className="text-sm font-semibold text-forest">{label}</dt>
              <dd className="tnum mt-1 break-words font-display text-2xl text-forest">{num(value, 6)}</dd>
              <dd className="mt-1 text-xs text-muted">{description}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm leading-relaxed">
          Rentang pelatihan {num(ranges.age.min)}–{num(ranges.age.max)} tahun dan {num(ranges.area.min, 6)}–{num(ranges.area.max, 6)} {areaUnit}.
          {" "}{coefficients.age < 0 ? "Koefisien umur negatif menggambarkan hubungan pada luas yang sama. Tanda ini tidak membuktikan umur menyebabkan penurunan produksi."
            : "Koefisien menunjukkan hubungan statistik dalam sampel dan tidak membuktikan sebab-akibat."}
        </p>
      </section>
      <Diagnostics result={result} unit={unit} />
    </>
  );
}
