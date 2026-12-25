"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { areaLabel, parsePositive, unitLabel, type FeatureRanges } from "@/lib/prediction";
import { cn } from "@/lib/cn";
import { ExtrapolationDialog } from "./extrapolation-dialog";
import { usePrediction } from "./use-prediction";

/**
 * The prediction bar under the home hero. It only collects the two inputs; the number and
 * every warning come from POST /api/predict, which uses the dataset's active model.
 */
export function QuickPredict({ datasetId, ranges, areaUnit }: {
  datasetId: string;
  ranges: FeatureRanges;
  areaUnit: string;
}) {
  const [age, setAge] = useState("");
  const [area, setArea] = useState("");
  const [errors, setErrors] = useState<{ age?: string; area?: string }>({});
  const prediction = usePrediction(datasetId);
  const areaText = areaLabel(areaUnit);

  function submit(event: FormEvent) {
    event.preventDefault();
    const treeAgeYears = parsePositive(age);
    const areaHa = parsePositive(area);
    const next = {
      age: treeAgeYears === null ? "Isi angka lebih dari 0." : undefined,
      area: areaHa === null ? "Isi angka lebih dari 0, misalnya 0,03." : undefined,
    };
    setErrors(next);
    if (treeAgeYears !== null && areaHa !== null) void prediction.run([{ treeAgeYears, areaHa }]);
    else prediction.reset();
  }

  function change(set: (value: string) => void, value: string) {
    set(value);
    setErrors({});
    prediction.reset();
  }

  const data = prediction.result?.data;
  const first = data?.results[0];
  const negative = first !== undefined && first.predictedProduction < 0;
  const outside = first?.warnings.some(w => w.code === "OUTSIDE_TRAINING_RANGE");

  const fields = [
    { id: "quick-age", label: "Umur pohon (tahun)", value: age, set: setAge, error: errors.age,
      hint: `Data latih: ${formatNumber(ranges.age.min, 4)} sampai ${formatNumber(ranges.age.max, 4)}` },
    { id: "quick-area", label: `Luas lahan (${areaText})`, value: area, set: setArea, error: errors.area,
      hint: `Data latih: ${formatNumber(ranges.area.min, 6)} sampai ${formatNumber(ranges.area.max, 6)}` },
  ];

  return (
    <>
      <form onSubmit={submit} noValidate aria-label="Hitung perkiraan hasil"
        className="grid md:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="border-b border-forest/15 p-5 md:max-lg:col-span-2 lg:border-b-0 lg:border-r">
          <p className="eyebrow text-muted">Coba sekarang</p>
          <p className="mt-1 font-display text-3xl leading-tight text-forest">Hitung kebunmu.</p>
        </div>
        {fields.map(f => (
          <div key={f.id} className="min-w-0 border-b border-forest/15 px-5 py-4 md:border-r lg:border-b-0">
            <label htmlFor={f.id} className="block text-xs font-semibold text-muted">{f.label}</label>
            <input id={f.id} inputMode="decimal" autoComplete="off" value={f.value}
              aria-invalid={f.error ? true : undefined} aria-describedby={f.id + "-note"}
              onChange={e => change(f.set, e.target.value)}
              className={cn("mt-1 block min-h-11 w-full border-b bg-transparent text-xl text-charcoal",
                f.error ? "border-clay" : "border-forest/30")} />
            <p id={f.id + "-note"} role={f.error ? "alert" : undefined}
              className={cn("mt-1 text-xs", f.error ? "font-medium text-clay" : "text-muted")}>
              {f.error ?? f.hint}
            </p>
          </div>
        ))}
        <div className="flex items-center p-4 md:max-lg:col-span-2">
          <Button type="submit" className="w-full" disabled={prediction.busy}>
            {prediction.busy ? "Menghitung..." : "Hitung perkiraan"}
          </Button>
        </div>
      </form>

      <div aria-live="polite" data-testid="quick-result">
        {prediction.error && (
          <p role="alert" className="border-t border-clay/40 bg-clay-wash px-5 py-4 text-sm text-clay">{prediction.error}</p>
        )}
        {data && first && (
          <div className={cn("grid gap-4 border-t px-5 py-5 md:grid-cols-[auto_1fr] md:items-center md:gap-10",
            negative ? "border-clay/40 bg-clay-wash" : "border-forest/15")}>
            <div>
              <p className="eyebrow text-muted">Perkiraan hasil setahun</p>
              <p className={cn("mt-1 font-display text-6xl leading-none", negative ? "text-clay" : "text-forest")}>
                {formatNumber(first.predictedProduction, 0)}{" "}
                <span className="font-sans text-base font-medium">{unitLabel(data.productionUnit)}</span>
              </p>
            </div>
            <div className="space-y-1.5 text-sm">
              {negative && (
                <p className="font-medium text-clay">
                  Hasil negatif tidak mungkin secara fisik. Model ini tidak cocok untuk ukuran kebun itu.
                </p>
              )}
              {outside && (
                <p className="font-medium text-ochre-ink">Di luar rentang data latih, jadi hasilnya bisa meleset jauh.</p>
              )}
              {data.stale && (
                <p className="font-medium text-ochre-ink">Data sudah berubah sejak model dilatih. Angka ini dari data lama.</p>
              )}
              <p className="text-muted">Dihitung dengan model versi {data.runVersion}.</p>
              <Link className="link-line text-forest"
                href={`/prediksi?umur=${encodeURIComponent(age.trim())}&luas=${encodeURIComponent(area.trim())}`}>
                Lihat rinciannya <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      <ExtrapolationDialog confirm={prediction.confirm} onCancel={prediction.cancel}
        onProceed={scenarios => void prediction.run(scenarios, true)} />
    </>
  );
}
