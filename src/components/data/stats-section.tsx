import { formatInteger, formatNumber } from "@/lib/format";
import { areaLabel, unitLabel } from "@/lib/prediction";
import type { Describe, Variable } from "@/lib/data/stats";
import type { DatasetAnalytics } from "@/server/datasets/insights";
import { ScatterPlot } from "./scatter-plot";

const VAR_ROWS: Array<{ key: Variable; label: (a: DatasetAnalytics["dataset"]) => string; digits: number }> = [
  { key: "age", label: () => "Umur pohon (tahun)", digits: 2 },
  { key: "area", label: (d) => `Luas lahan (${areaLabel(d.areaUnit)})`, digits: 4 },
  { key: "production", label: (d) => `Hasil (${unitLabel(d.productionUnit)})`, digits: 0 },
];

type Column = { heading: string; value: (s: Describe, digits: number) => string };
const plain = (pick: (s: Describe) => number): Column["value"] => (s, digits) => formatNumber(pick(s), digits);

function StatsTable({ a, caption, columns }: { a: DatasetAnalytics; caption: string; columns: Column[] }) {
  return (
    <div className="overflow-x-auto border border-forest/20 bg-paper">
      <table className="tnum w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-forest/15 text-xs text-muted">
          <tr>
            <th scope="col" className="px-3 py-3">Ukuran</th>
            {columns.map((c) => <th key={c.heading} scope="col" className="px-2 py-3 text-right">{c.heading}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-forest/15">
          {VAR_ROWS.map((r) => {
            const s = a.result.variables[r.key].stats;
            return (
              <tr key={r.key}>
                <th scope="row" className="px-3 py-3 font-semibold text-forest">{r.label(a.dataset)}</th>
                {columns.map((c) => <td key={c.heading} className="px-2 py-3 text-right">{s ? c.value(s, r.digits) : "-"}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function DatasetPlots({ a }: { a: DatasetAnalytics }) {
  const { result, dataset } = a;
  const production = `Hasil (${unitLabel(dataset.productionUnit)})`;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ScatterPlot
        title="Umur pohon dan hasil"
        xLabel="Umur pohon (tahun)"
        yLabel={production}
        points={result.points.map((p) => ({ code: p.code, x: p.age, y: p.production, flagged: p.flags.length > 0 }))}
      />
      <ScatterPlot
        title="Luas lahan dan hasil"
        xLabel={`Luas lahan (${areaLabel(dataset.areaUnit)})`}
        yLabel={production}
        points={result.points.map((p) => ({ code: p.code, x: p.area, y: p.production, flagged: p.flags.length > 0 }))}
      />
    </div>
  );
}

export function StatsSummary({ a }: { a: DatasetAnalytics }) {
  return (
    <section aria-labelledby="stats-title">
      <h2 id="stats-title" className="mb-4 font-display text-3xl text-forest">Angka ringkas</h2>
      <StatsTable a={a} caption="Ringkasan tiap ukuran" columns={[
        { heading: "Terkecil", value: plain((s) => s.min) },
        { heading: "Tengah", value: plain((s) => s.median) },
        { heading: "Terbesar", value: plain((s) => s.max) },
      ]} />
    </section>
  );
}

export function StatsDetails({ a }: { a: DatasetAnalytics }) {
  const { result, dataset } = a;
  const flaggedIn = (k: Variable) => result.points.filter((p) => p.flags.includes(k)).map((p) => p.code);
  const anyFlag = result.points.some((p) => p.flags.length > 0);

  return (
    <section aria-labelledby="stats-detail-title" className="space-y-4">
      <div>
        <h3 id="stats-detail-title" className="font-display text-2xl text-forest">Statistik deskriptif</h3>
        <p className="mt-1 max-w-prose text-sm text-muted">
          Dihitung dari <span className="tnum">{formatInteger(result.n)}</span> baris data yang dipakai pada revisi{" "}
          <span className="tnum">{dataset.revision}</span>
          {a.excludedCount > 0 && <> ({formatInteger(a.excludedCount)} yang dikecualikan tidak ikut)</>}. Simpangan baku memakai n-1; kuartil memakai interpolasi linear.
        </p>
      </div>
      <StatsTable a={a} caption="Statistik deskriptif lengkap" columns={[
        { heading: "n", value: (s) => formatInteger(s.n) },
        { heading: "Rata-rata", value: plain((s) => s.mean) },
        { heading: "SD", value: (s, digits) => (s.sd === null ? "-" : formatNumber(s.sd, digits)) },
        { heading: "Q1", value: plain((s) => s.q1) },
        { heading: "Q3", value: plain((s) => s.q3) },
      ]} />
      <div>
        <h4 className="font-semibold text-forest">Flag IQR (hanya penanda)</h4>
        <p className="mt-1 max-w-prose text-sm">
          Nilai di luar Q1 - 1,5 x IQR atau Q3 + 1,5 x IQR ditandai. Tanda ini tidak menghapus atau mengubah apa pun, dan
          tidak berarti datanya salah.
        </p>
        {result.n < 4 ? (
          <p className="mt-2 text-sm text-muted">Perlu minimal 4 baris data untuk menghitung pagar IQR.</p>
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
        {!anyFlag && result.n >= 4 && <p className="mt-2 text-sm text-muted">Tidak ada baris di luar pagar.</p>}
      </div>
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
  const unit = kgPerYear ? "ton/ha/tahun" : `${unitLabel(productionUnit)} per ${areaLabel(areaUnit)}`;
  return (
    <section aria-labelledby="unit-title" className="border-l-2 border-ochre bg-ochre-wash p-5">
      <h2 id="unit-title" className="font-display text-2xl text-ochre-ink">Catatan soal satuan</h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed">
        Kalau hasil dibagi luas, angkanya{" "}
        <strong className="tnum" data-testid="implied-yield-range">
          {f(y.min)} sampai {f(y.max)} {unit}
        </strong>{" "}
        (tengahnya <span className="tnum">{f(y.median)}</span>, dari <span className="tnum">{formatInteger(y.n)}</span> baris data).
        Ini hasil pembagian, bukan angka dari sumber.
        {a.dataset.qualityState === "provisional"
          && " Sumber belum memastikan skala satuan luas dan arti angka produksinya, jadi angkanya dipakai apa adanya."}
      </p>
    </section>
  );
}
