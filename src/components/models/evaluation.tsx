import { formatNumber as num } from "@/lib/format";
import type { Evaluation } from "@/server/modeling/evaluate";
import { Diagnostics } from "./diagnostics";

const comparisons = ({ metrics }: Evaluation) =>
  [["Umur + luas", metrics.main], ["Luas saja", metrics.area], ["Rata-rata", metrics.average]] as const;

/** Plain-language view: how far off each way of guessing is. */
export function AccuracySummary({ result, unit }: { result: Evaluation; unit: string }) {
  const rows = comparisons(result);
  const lowest = Math.min(...rows.map(([, m]) => m.mae));
  const best = rows.filter(([, m]) => m.mae === lowest).map(([label]) => label);
  return (
    <div className="mt-6">
      <table className="tnum w-full border border-forest/20 bg-paper text-sm">
        <caption className="sr-only">Selisih rata-rata tiap cara menebak</caption>
        <thead className="border-b border-forest/15 text-xs text-muted">
          <tr>
            <th scope="col" className="px-4 py-3 text-left">Cara menebak</th>
            <th scope="col" className="px-4 py-3 text-right">Meleset rata-rata ({unit})</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-forest/15">
          {rows.map(([label, metric], i) => (
            <tr key={label} className={i === 0 ? "bg-forest text-ivory" : undefined}>
              <th scope="row" className="px-4 py-3 text-left font-semibold">
                {label}{i === 0 && <span className="block text-xs font-normal">model aplikasi ini</span>}
                {label === "Luas saja" && <span className="block text-xs font-normal text-muted">regresi linear sederhana</span>}
              </th>
              <td className="px-4 py-3 text-right font-display text-3xl">{num(metric.mae, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 max-w-prose text-sm leading-relaxed">
        Makin kecil makin baik. Pada data ini yang paling tepat adalah <strong>{best.join(" dan ")}</strong>.
        {" "}Model belum diuji pada data dari kebun atau daerah lain.
      </p>
    </div>
  );
}

/** Everything behind the summary, for readers who want the statistics. */
export function EvaluationDetails({ result, unit, areaUnit }: { result: Evaluation; unit: string; areaUnit: string }) {
  const { coefficients, ranges, metrics } = result;
  const rows = comparisons(result);
  const lowest = Math.min(...rows.map(([, m]) => m.rmse));
  const best = rows.filter(([, m]) => m.rmse === lowest).map(([label]) => label);
  return (
    <>
      <section aria-labelledby="validation">
        <h3 id="validation" className="font-display text-2xl text-forest">Validasi silang</h3>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">
          Setiap putaran LOOCV menyisihkan satu baris data. Ketiga model memakai pembagian yang sama.
          MAE dan RMSE dalam {unit}. R² dihitung dari seluruh hasil validasi yang digabung.
        </p>
        <table className="tnum mt-4 w-full table-fixed border border-forest/20 bg-paper text-right text-xs sm:text-sm">
          <thead className="border-b border-forest/15 text-muted">
            <tr>{["Model", "MAE", "RMSE", "R²"].map((h, i) =>
              <th key={h} scope="col" className={i ? "py-3 pr-2 sm:pr-5" : "w-[31%] py-3 pl-3 text-left sm:pl-5"}>{h}</th>)}</tr>
          </thead>
          <tbody>{rows.map(([name, metric]) => (
            <tr key={name} className="border-b border-forest/15">
              <th scope="row" className="py-3 pl-3 text-left font-semibold sm:pl-5">{name}</th>
              {[metric.mae, metric.rmse, metric.r2].map((v, j) => (
                <td key={j} className="break-words py-3 pr-2 sm:pr-5">{num(v, j === 2 ? 4 : 2)}</td>
              ))}
            </tr>
          ))}</tbody>
        </table>
        <p className="mt-3 text-sm"><strong className="text-forest">{best.join(" dan ")}</strong> memiliki RMSE terendah pada sampel ini.</p>
      </section>

      <section className="mt-10">
        <h3 className="font-display text-2xl text-forest">Koefisien model lengkap</h3>
        <p className="mt-2 text-sm text-muted">OLS dengan intersep pada seluruh data. R² pelatihan {num(metrics.trainR2, 6)}.</p>
        <dl className="mt-4 grid divide-y divide-forest/15 border border-forest/20 bg-paper sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {([
            ["Intersep", coefficients.intercept, unit],
            ["Umur", coefficients.age, unit + " per tahun umur"],
            ["Luas", coefficients.area, unit + " per " + areaUnit],
          ] as const).map(([label, value, description]) => (
            <div key={label} className="min-w-0 p-4">
              <dt className="text-sm font-semibold text-forest">{label}</dt>
              <dd className="tnum mt-1 break-words font-display text-2xl text-forest">{num(value, 6)}</dd>
              <dd className="mt-1 text-xs text-muted">{description}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm leading-relaxed">
          Rentang latih {num(ranges.age.min)} sampai {num(ranges.age.max)} tahun dan {num(ranges.area.min, 6)} sampai {num(ranges.area.max, 6)} {areaUnit}.
          {" "}{coefficients.age < 0 ? "Koefisien umur negatif menggambarkan hubungan pada luas yang sama. Tanda ini tidak membuktikan umur menyebabkan penurunan hasil."
            : "Koefisien menunjukkan hubungan statistik dalam sampel dan tidak membuktikan sebab-akibat."}
        </p>
      </section>
      <Diagnostics result={result} unit={unit} />
    </>
  );
}
