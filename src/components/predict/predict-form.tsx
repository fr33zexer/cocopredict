"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ResultCard } from "@/components/ui/result-card";
import { StaleBanner } from "@/components/ui/stale-banner";
import { TextField } from "@/components/ui/text-field";
import { callApi, describeFailure, jsonInit } from "@/components/data/admin/api";
import { formatNumber } from "@/lib/format";
import { equationText, unitLabel, type FeatureRanges, type ScenarioInput, type Warning } from "@/lib/prediction";
import type { PredictionResponse } from "@/server/prediction/service";

const MAX = 3;
type Row = { age: string; area: string };
type Outside = { scenario: number; warnings: Extract<Warning, { code: "OUTSIDE_TRAINING_RANGE" }>[] };

// Accepts "0,03" and "0.03". Thousands separators are refused to avoid guessing.
function parseNumber(text: string): number | null {
  const value = /^\d+([.,]\d+)?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function PredictForm({ datasetId, datasetName, datasetSlug, ranges, areaUnit, isAdmin }: {
  datasetId: string;
  datasetName: string;
  datasetSlug: string;
  ranges: FeatureRanges;
  areaUnit: string;
  isAdmin: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([{ age: "", area: "" }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ data: PredictionResponse; confirmed: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ outside: Outside[]; scenarios: ScenarioInput[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"predict" | "save" | null>(null);
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const area = areaUnit.startsWith("ha") ? "ha" : areaUnit;

  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);

  // Any edit discards the shown result, so it can never be read as belonging to new input.
  function edit(next: Row[]) {
    setRows(next);
    setResult(null);
    setSaved(false);
    setError("");
    setErrors({});
  }

  async function run(scenarios: ScenarioInput[], confirmed: boolean) {
    setBusy("predict");
    setError("");
    setSaved(false);
    const response = await callApi<PredictionResponse>("/api/predict",
      jsonInit("POST", { datasetId, scenarios, confirmExtrapolation: confirmed }));
    setBusy(null);
    if (response.ok) {
      setResult({ data: response.data, confirmed });
    } else if (response.code === "EXTRAPOLATION_CONFIRMATION_REQUIRED") {
      setConfirm({ outside: (response.details as { scenarios: Outside[] }).scenarios, scenarios });
    } else {
      setError(describeFailure(response));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const scenarios = rows.map((row, i) => {
      const treeAgeYears = parseNumber(row.age);
      const areaHa = parseNumber(row.area);
      if (treeAgeYears === null) next["age-" + i] = "Isi angka lebih dari 0.";
      if (areaHa === null) next["area-" + i] = "Isi angka lebih dari 0, misalnya 0,03.";
      return { treeAgeYears: treeAgeYears!, areaHa: areaHa! };
    });
    setErrors(next);
    setResult(null);
    if (Object.keys(next).length === 0) void run(scenarios, false);
  }

  async function save() {
    if (!result) return;
    const { data, confirmed } = result;
    setBusy("save");
    setError("");
    const response = await callApi("/api/predictions", jsonInit("POST", {
      datasetId,
      modelRunId: data.modelRunId,
      expectedRevision: data.currentDatasetRevision,
      scenarios: data.results.map(r => ({ treeAgeYears: r.treeAgeYears, areaHa: r.areaHa })),
      confirmExtrapolation: confirmed,
    }));
    setBusy(null);
    if (response.ok) setSaved(true);
    else setError(describeFailure(response));
  }

  const data = result?.data;
  const unit = data ? unitLabel(data.productionUnit) : "";

  return (
    <div className="space-y-6">
      <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-sage bg-white p-5">
        {rows.map((row, i) => (
          <fieldset key={i} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
            <legend className={rows.length > 1 ? "mb-2 text-sm font-semibold text-muted" : "sr-only"}>Skenario {i + 1}</legend>
            <TextField label="Umur pohon (tahun)" name={"age-" + i} inputMode="decimal" autoComplete="off" value={row.age}
              hint={`Data latih: ${formatNumber(ranges.age.min, 4)} sampai ${formatNumber(ranges.age.max, 4)}`}
              error={errors["age-" + i]}
              onChange={e => edit(rows.map((r, j) => j === i ? { ...r, age: e.target.value } : r))} />
            <TextField label={`Luas lahan (${area})`} name={"area-" + i} inputMode="decimal" autoComplete="off" value={row.area}
              hint={`Data latih: ${formatNumber(ranges.area.min, 6)} sampai ${formatNumber(ranges.area.max, 6)}`}
              error={errors["area-" + i]}
              onChange={e => edit(rows.map((r, j) => j === i ? { ...r, area: e.target.value } : r))} />
            {rows.length > 1 && (
              <Button type="button" variant="secondary" className="sm:mt-6" disabled={busy !== null}
                aria-label={"Hapus skenario " + (i + 1)} onClick={() => edit(rows.filter((_, j) => j !== i))}>Hapus</Button>
            )}
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null}>{busy === "predict" ? "Menghitung..." : "Hitung perkiraan"}</Button>
          {rows.length < MAX && (
            <Button type="button" variant="secondary" disabled={busy !== null}
              onClick={() => edit([...rows, { age: "", area: "" }])}>Tambah skenario</Button>
          )}
        </div>
      </form>

      {error && <p role="alert" className="rounded-md bg-clay-wash px-4 py-3 text-sm text-clay">{error}</p>}
      {busy === "predict" && <p role="status" className="text-sm text-muted">Menghitung...</p>}

      {!data && !busy && <ResultCard result={null} emptyBody="Isi umur pohon dan luas lahan, lalu tekan Hitung perkiraan." />}

      {data && (
        <section aria-label="Perkiraan produksi" className="space-y-4">
          {data.stale && (
            <StaleBanner datasetSlug={datasetSlug} runRevision={data.datasetRevision}
              datasetRevision={data.currentDatasetRevision} isAdmin={isAdmin} />
          )}
          <div className={data.results.length > 1 ? "grid gap-4 lg:grid-cols-3" : ""}>
            {data.results.map((r, i) => (
              <ResultCard key={i} result={{
                value: r.predictedProduction,
                unit,
                datasetLabel: datasetName,
                modelLabel: "model v" + data.runVersion + (data.results.length > 1 ? " · skenario " + (i + 1) : ""),
                provisional: false, // stated once by the page
                stale: data.stale,
                extrapolated: r.warnings.some(w => w.code === "OUTSIDE_TRAINING_RANGE"),
                equation: equationText(data.coefficients, r),
                breakdown: { intercept: r.contributions.intercept, ageTerm: r.contributions.treeAge, areaTerm: r.contributions.area },
              }} />
            ))}
          </div>

          {data.results.length > 1 && (
            <div className="overflow-x-auto rounded-lg border border-sage bg-white">
              <table className="w-full text-left text-sm tnum">
                <caption className="px-3 py-2 text-left font-semibold text-forest">Perbandingan skenario</caption>
                <thead className="bg-ivory text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2">Skenario</th>
                    <th scope="col" className="px-3 py-2 text-right">Umur (tahun)</th>
                    <th scope="col" className="px-3 py-2 text-right">Luas ({area})</th>
                    <th scope="col" className="px-3 py-2 text-right">Perkiraan ({unit})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sage/40">
                  {data.results.map((r, i) => (
                    <tr key={i}>
                      <th scope="row" className="px-3 py-2 font-medium">{i + 1}</th>
                      <td className="px-3 py-2 text-right">{formatNumber(r.treeAgeYears, 6)}</td>
                      <td className="px-3 py-2 text-right">{formatNumber(r.areaHa, 6)}</td>
                      <td className="px-3 py-2 text-right">{formatNumber(r.predictedProduction, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <details className="text-sm text-muted">
            <summary className="cursor-pointer">Detail teknis model</summary>
            <p className="mt-2 wrap-anywhere">
              ID model {data.modelRunId}. Dilatih pada revisi data {data.datasetRevision}; revisi sekarang {data.currentDatasetRevision}.
              Angka pada persamaan dibulatkan agar mudah dibaca.
            </p>
          </details>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" disabled={busy !== null || saved} onClick={save}>
                {busy === "save" ? "Menyimpan..." : "Simpan ke riwayat"}
              </Button>
              {saved && (
                <p role="status" className="text-sm text-forest">
                  Tersimpan. <Link href="/app/history" className="font-semibold underline underline-offset-4">Lihat riwayat</Link>
                </p>
              )}
            </div>
          )}
        </section>
      )}

      <dialog ref={dialog} onClose={() => setConfirm(null)} aria-labelledby="extrapolation-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-ochre bg-white p-5 backdrop:bg-charcoal/50">
        <h2 id="extrapolation-title" className="font-display text-xl text-forest">Di luar rentang data latih</h2>
        <p className="mt-2 text-sm">Model belum pernah melihat data seperti ini, jadi hasilnya bisa meleset jauh.</p>
        <ul className="mt-3 list-disc pl-5 text-sm">
          {confirm?.outside.flatMap(o => o.warnings.map(w => (
            <li key={o.scenario + w.feature}>
              Skenario {o.scenario + 1}: {w.feature === "treeAgeYears" ? "umur" : "luas"} {formatNumber(w.value, 6)}{" "}
              (data latih {formatNumber(w.min, 6)} sampai {formatNumber(w.max, 6)})
            </li>
          )))}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setConfirm(null)}>Batal</Button>
          <Button type="button" onClick={() => {
            const scenarios = confirm!.scenarios;
            setConfirm(null);
            void run(scenarios, true);
          }}>Tetap hitung</Button>
        </div>
      </dialog>
    </div>
  );
}
