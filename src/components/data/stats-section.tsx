import { formatInteger, formatNumber } from "@/lib/format";
import type { Describe, Variable } from "@/lib/data/stats";
import type { DatasetAnalytics } from "@/server/datasets/insights";
import { ScatterPlot } from "./scatter-plot";

const VAR_ROWS: Array<{ key: Variable; label: (a: DatasetAnalytics["dataset"]) => string; digits: number }> = [
  { key: "age", label: () => "Umur pohon (tahun)", digits: 2 },
  { key: "area", label: (d) => `Luas lahan (${d.areaUnit})`, digits: 4 },
  { key: "production", label: (d) => `Produksi (${d.productionUnit})`, digits: 1 },
];

function Cells({ s, digits }: { s: Describe; digits: number }) {
  const v = (x: number) => formatNumber(x, digits);
  return (
    <>
      <td className="tnum px-2 py-2 text-right">{formatInteger(s.n)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.mean)}</td>
      <td className="tnum px-2 py-2 text-right">{s.sd === null ? "-" : v(s.sd)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.min)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.q1)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.median)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.q3)}</td>
      <td className="tnum px-2 py-2 text-right">{v(s.max)}</td>
    </>
  );
}

export function StatsSection({ a }: { a: DatasetAnalytics }) {
  const { result, dataset } = a;
  const flaggedIn = (k: Variable) => result.points.filter((p) => p.flags.includes(k)).map((p) => p.code);
  const anyFlag = result.points.some((p) => p.flags.length > 0);

  return (
    <section aria-labelledby="stats-title" className="space-y-4">
      <div>
        <h2 id="stats-title" className="font-display text-xl text-forest">
          Statistik deskriptif
        </h2>
        <p className="mt-1 max-w-prose text-sm text-muted">
          Dihitung dari <span className="tnum">{formatInteger(result.n)}</span> observasi berstatus dipakai pada revisi{" "}
          <span className="tnum">{dataset.revision}</span>
          {a.excludedCount > 0 && <> ({formatInteger(a.excludedCount)} dieksklusi tidak ikut)</>}. Simpangan baku memakai n-1; kuartil memakai interpolasi linear.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-sage bg-white">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <caption className="sr-only">Ringkasan statistik per variabel</caption>
          <thead className="bg-ivory text-xs text-muted">
            <tr>
              <th scope="col" className="px-2 py-2">Variabel</th>
              {["n", "Rata-rata", "SD", "Min", "Q1", "Median", "Q3", "Maks"].map((h) => (
                <th key={h} scope="col" className="px-2 py-2 text-right">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-sage/40">
            {VAR_ROWS.map((r) => {
              const s = result.variables[r.key].stats;
              return (
                <tr key={r.key}>
                  <th scope="row" className="px-2 py-2 font-semibold text-forest">
                    {r.label(dataset)}
                  </th>
                  {s ? <Cells s={s} digits={r.digits} /> : <td colSpan={8} className="px-2 py-2 text-muted">Belum ada data.</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-sage bg-white p-4">
        <h3 className="font-semibold text-forest">Flag IQR (hanya deskriptif)</h3>
        <p className="mt-1 max-w-prose text-sm text-charcoal">
          Nilai di luar Q1 - 1,5 x IQR atau Q3 + 1,5 x IQR ditandai. Tanda ini tidak menghapus, mengubah, atau mengeksklusi observasi, dan
          tidak berarti data salah. Eksklusi hanya dilakukan admin dengan alasan tertulis.
        </p>
        {result.n < 4 ? (
          <p className="mt-2 text-sm text-muted">Perlu minimal 4 observasi untuk menghitung pagar IQR.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {VAR_ROWS.map((r) => {
              const f = result.variables[r.key].fence;
              const codes = flaggedIn(r.key);
              return (
                <li key={r.key}>
                  <span className="font-semibold text-forest">{r.label(dataset)}:</span>{" "}
                  <span className="tnum text-muted">
                    pagar {f ? `${formatNumber(f.lower, r.digits)} sampai ${formatNumber(f.upper, r.digits)}` : "-"}
                  </span>
                  {"; "}
                  {codes.length > 0 ? <span className="text-ochre-ink">ditandai: {codes.join(", ")}</span> : <span className="text-muted">tidak ada yang ditandai</span>}
                </li>
              );
            })}
          </ul>
        )}
        {!anyFlag && result.n >= 4 && <p className="mt-2 text-sm text-muted">Tidak ada observasi di luar pagar.</p>}
      </div>

      {result.n > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ScatterPlot
            title="Umur pohon dan produksi"
            xLabel="Umur pohon (tahun)"
            yLabel={`Produksi (${dataset.productionUnit})`}
            points={result.points.map((p) => ({ code: p.code, x: p.age, y: p.production, flagged: p.flags.length > 0 }))}
          />
          <ScatterPlot
            title="Luas lahan dan produksi"
            xLabel={`Luas lahan (${dataset.areaUnit})`}
            yLabel={`Produksi (${dataset.productionUnit})`}
            points={result.points.map((p) => ({ code: p.code, x: p.area, y: p.production, flagged: p.flags.length > 0 }))}
          />
        </div>
      )}
    </section>
  );
}

/** Unit note computed from the stored rows. The values are derived (production / area), never edited. */
export function UnitNotes({ a }: { a: DatasetAnalytics }) {
  const y = a.result.impliedYield;
  if (!y) return null;
  const { productionUnit, areaUnit } = a.dataset;
  const kgPerYear = /^kg\s*\/\s*(year|tahun)/i.test(productionUnit) && /^ha\b/i.test(areaUnit);
  const f = (v: number) => formatNumber(kgPerYear ? v / 1000 : v, kgPerYear ? 0 : 2);
  const unit = kgPerYear ? "ton/ha/tahun" : `${productionUnit} per ${areaUnit}`;
  return (
    <section aria-labelledby="unit-title" className="rounded-lg border border-ochre/50 bg-ochre-wash p-4">
      <h2 id="unit-title" className="font-display text-xl text-ochre-ink">
        Catatan satuan
      </h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-charcoal">
        Produksi dibagi luas memberi hasil tersirat sekitar{" "}
        <strong className="tnum" data-testid="implied-yield-range">
          {f(y.min)} sampai {f(y.max)} {unit}
        </strong>{" "}
        (median <span className="tnum">{f(y.median)}</span>, dari <span className="tnum">{formatInteger(y.n)}</span> observasi aktif). Angka ini hasil
        pembagian, bukan nilai asli sumber.
      </p>
      {a.dataset.qualityState === "provisional" && (
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-charcoal">
          Rentang itu tampak tidak wajar untuk satu hektare kelapa. Karena itu skala satuan luas dan definisi produksi sumber belum terverifikasi
          (status HOLD di log pembersihan, langkah 11). Nilai tidak dikoreksi, tidak dikonversi, dan seluruh perhitungan memakai angka as reported.
        </p>
      )}
    </section>
  );
}
