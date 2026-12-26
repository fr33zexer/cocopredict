"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { ResultCard } from "@/components/ui/result-card";
import { StaleBanner } from "@/components/ui/stale-banner";
import { TextField } from "@/components/ui/text-field";
import { callApi, describeFailure, jsonInit } from "@/components/data/admin/api";
import { formatNumber } from "@/lib/format";
import { areaLabel, equationText, parsePositive, unitLabel, type FeatureRanges } from "@/lib/prediction";
import { ExtrapolationDialog } from "./extrapolation-dialog";
import { usePrediction } from "./use-prediction";

const MAX = 3;
type Row = { age: string; area: string };

export function PredictForm({ datasetId, datasetName, datasetSlug, ranges, areaUnit, isAdmin, initial, typicalError }: {
  datasetId: string;
  /** LOOCV MAE of the active model; shown only on results computed by that same model. */
  typicalError?: { runId: string; mae: number };
  datasetName: string;
  datasetSlug: string;
  ranges: FeatureRanges;
  areaUnit: string;
  isAdmin: boolean;
  initial?: Row;
}) {
  const [rows, setRows] = useState<Row[]>([initial ?? { age: "", area: "" }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const prediction = usePrediction(datasetId);
  const area = areaLabel(areaUnit);
  const busy = prediction.busy || saving;

  function clearSave() {
    setSaved(false);
    setSaveError("");
  }

  function edit(next: Row[]) {
    setRows(next);
    setErrors({});
    clearSave();
    prediction.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const scenarios = rows.map((row, i) => {
      const treeAgeYears = parsePositive(row.age);
      const areaHa = parsePositive(row.area);
      if (treeAgeYears === null) next["age-" + i] = "Isi angka lebih dari 0.";
      if (areaHa === null) next["area-" + i] = "Isi angka lebih dari 0, misalnya 0,03.";
      return { treeAgeYears: treeAgeYears!, areaHa: areaHa! };
    });
    setErrors(next);
    clearSave();
    if (Object.keys(next).length === 0) void prediction.run(scenarios);
    else prediction.reset();
  }

  async function save() {
    if (!prediction.result) return;
    const { data, confirmed } = prediction.result;
    setSaving(true);
    setSaveError("");
    const response = await callApi("/api/predictions", jsonInit("POST", {
      datasetId,
      modelRunId: data.modelRunId,
      expectedRevision: data.currentDatasetRevision,
      scenarios: data.results.map(r => ({ treeAgeYears: r.treeAgeYears, areaHa: r.areaHa })),
      confirmExtrapolation: confirmed,
    }));
    setSaving(false);
    if (response.ok) setSaved(true);
    else setSaveError(describeFailure(response));
  }

  const data = prediction.result?.data;
  const unit = data ? unitLabel(data.productionUnit) : "";
  const error = prediction.error || saveError;

  return (
    <div className="space-y-6">
      <form onSubmit={submit} noValidate className="space-y-5 border border-forest/20 bg-paper p-5 sm:p-6">
        {rows.map((row, i) => (
          <fieldset key={i} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
            <legend className={rows.length > 1 ? "eyebrow mb-2 text-muted" : "sr-only"}>Skenario {i + 1}</legend>
            <TextField label="Umur pohon (tahun)" name={"age-" + i} inputMode="decimal" autoComplete="off" value={row.age}
              hint={`Data latih: ${formatNumber(ranges.age.min, 4)} sampai ${formatNumber(ranges.age.max, 4)}`}
              error={errors["age-" + i]}
              onChange={e => edit(rows.map((r, j) => j === i ? { ...r, age: e.target.value } : r))} />
            <TextField label={`Luas lahan (${area})`} name={"area-" + i} inputMode="decimal" autoComplete="off" value={row.area}
              hint={`Data latih: ${formatNumber(ranges.area.min, 6)} sampai ${formatNumber(ranges.area.max, 6)}`}
              error={errors["area-" + i]}
              onChange={e => edit(rows.map((r, j) => j === i ? { ...r, area: e.target.value } : r))} />
            {rows.length > 1 && (
              <Button type="button" variant="secondary" className="sm:mt-[1.625rem]" disabled={busy}
                aria-label={"Hapus skenario " + (i + 1)} onClick={() => edit(rows.filter((_, j) => j !== i))}>Hapus</Button>
            )}
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy}>{prediction.busy ? "Menghitung..." : "Hitung perkiraan"}</Button>
          {rows.length < MAX && (
            <Button type="button" variant="secondary" disabled={busy}
              onClick={() => edit([...rows, { age: "", area: "" }])}>Tambah skenario</Button>
          )}
        </div>
      </form>

      {error && <p role="alert" className="bg-clay-wash px-4 py-3 text-sm text-clay">{error}</p>}
      {prediction.busy && <p role="status" className="text-sm text-muted">Menghitung...</p>}

      {!data && !prediction.busy && <ResultCard result={null} emptyBody="Isi umur pohon dan luas lahan, lalu tekan Hitung perkiraan." />}

      {data && (
        <section aria-label="Perkiraan produksi" aria-live="polite" className="space-y-4">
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
                modelLabel: "model versi " + data.runVersion + (data.results.length > 1 ? " · skenario " + (i + 1) : ""),
                typicalError: typicalError?.runId === data.modelRunId ? typicalError.mae : undefined,
                stale: data.stale,
                extrapolated: r.warnings.some(w => w.code === "OUTSIDE_TRAINING_RANGE"),
                equation: equationText(data.coefficients, r),
                breakdown: { intercept: r.contributions.intercept, ageTerm: r.contributions.treeAge, areaTerm: r.contributions.area },
              }} />
            ))}
          </div>

          {data.results.length > 1 && (
            <div className="overflow-x-auto border border-forest/20 bg-paper">
              <table className="w-full text-left text-sm tnum">
                <caption className="px-3 py-3 text-left font-semibold text-forest">Perbandingan skenario</caption>
                <thead className="border-y border-forest/15 text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2">Skenario</th>
                    <th scope="col" className="px-3 py-2 text-right">Umur (tahun)</th>
                    <th scope="col" className="px-3 py-2 text-right">Luas ({area})</th>
                    <th scope="col" className="px-3 py-2 text-right">Perkiraan ({unit})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-forest/15">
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

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" disabled={busy || saved} onClick={save}>
                {saving ? "Menyimpan..." : "Simpan ke riwayat"}
              </Button>
              {saved && (
                <p role="status" className="text-sm text-forest">
                  Tersimpan. <Link href="/riwayat" className="font-semibold underline underline-offset-4">Lihat riwayat</Link>
                </p>
              )}
            </div>
          )}

          <Disclosure title="Detail teknis model">
            <p className="text-sm text-muted wrap-anywhere">
              ID model {data.modelRunId}. Dilatih pada revisi data {data.datasetRevision}; revisi sekarang {data.currentDatasetRevision}.
              Angka pada persamaan dibulatkan agar mudah dibaca.
            </p>
          </Disclosure>
        </section>
      )}

      <ExtrapolationDialog confirm={prediction.confirm} onCancel={prediction.cancel}
        onProceed={scenarios => void prediction.run(scenarios, true)} />
    </div>
  );
}
