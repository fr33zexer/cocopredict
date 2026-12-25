"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { MAX_ACTIVE_OBSERVATIONS, MAX_IMPORT_BYTES } from "@/lib/data/import-validate";
import type { PreviewResult } from "@/server/datasets/import";
import { callApi, describeFailure } from "./api";

type Props = {
  datasetId: string;
  definition: { productionUnit: string; areaUnit: string; periodKey: string };
};

type Outcome = { kind: "error"; text: string } | { kind: "saved"; inserted: number; revision: number; warningRows: number };

const mb = MAX_IMPORT_BYTES / 1024 / 1024;

/** Preview (no write) then commit. The server validates again on commit, so this UI is only a convenience. */
export function ImportPanel({ datasetId, definition }: Props) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);

  const base = `/api/datasets/${datasetId}/import`;
  const csvInit = (f: File): RequestInit => ({ method: "POST", headers: { "content-type": "text/csv" }, body: f });

  async function onPreview() {
    if (!file) return;
    setOutcome(null);
    setPreview(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setOutcome({ kind: "error", text: `Berkas ${(file.size / 1024 / 1024).toFixed(1)} MB melebihi batas ${mb} MB.` });
      return;
    }
    setBusy("preview");
    const r = await callApi<PreviewResult>(`${base}/preview`, csvInit(file));
    setBusy(null);
    if (!r.ok) return setOutcome({ kind: "error", text: describeFailure(r) });
    setPreview(r.data);
  }

  async function onCommit() {
    if (!file || !preview) return;
    setBusy("commit");
    const r = await callApi<{ inserted: number; datasetRevision: number; warningRows: number }>(
      `${base}/commit?expectedRevision=${preview.datasetRevision}`,
      csvInit(file),
    );
    setBusy(null);
    if (!r.ok) {
      setOutcome({ kind: "error", text: describeFailure(r) });
      if (r.code === "IMPORT_INVALID" && r.details) setPreview({ ...preview, report: r.details as PreviewResult["report"] });
      return;
    }
    setPreview(null);
    setFile(null);
    setOutcome({ kind: "saved", inserted: r.data.inserted, revision: r.data.datasetRevision, warningRows: r.data.warningRows });
    router.refresh();
  }

  const report = preview?.report;
  const shown = report ? [...report.rows].sort((a, b) => Number(a.valid) - Number(b.valid)).slice(0, 100) : [];

  return (
    <section aria-labelledby="import-title" className="min-w-0 border border-forest/20 bg-paper p-4">
      <h3 id="import-title" className="font-display text-2xl text-forest">
        Impor CSV
      </h3>
      <p className="mt-1 max-w-prose text-sm text-charcoal">
        Pemisah kolom koma, desimal titik, UTF-8, maksimal {mb} MB dan {MAX_ACTIVE_OBSERVATIONS} baris data aktif. Setiap baris harus
        memuat <code>production_unit</code> = <strong>{definition.productionUnit}</strong>, <code>area_unit</code> ={" "}
        <strong>{definition.areaUnit}</strong> dan <code>period_key</code> = <strong>{definition.periodKey}</strong>. Tidak ada konversi
        otomatis. Pratinjau tidak menyimpan apa pun.{" "}
        <a className="font-semibold text-forest underline underline-offset-4" href={`${base}/template`}>
          Unduh templat (hanya header)
        </a>
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 max-w-full">
          <label htmlFor="import-file" className="block text-sm font-semibold text-forest">
            Berkas CSV
          </label>
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            className="mt-1 block w-full max-w-full text-sm"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
              setOutcome(null);
            }}
          />
        </div>
        <Button type="button" variant="secondary" disabled={!file || busy !== null} onClick={onPreview}>
          {busy === "preview" ? "Memeriksa..." : "Pratinjau"}
        </Button>
        <Button type="button" disabled={!report?.canCommit || busy !== null} onClick={onCommit}>
          {busy === "commit" ? "Menyimpan..." : "Simpan impor"}
        </Button>
      </div>

      {outcome?.kind === "error" && (
        <p role="alert" className="mt-3 bg-clay-wash p-3 text-sm font-medium text-clay">
          {outcome.text}
        </p>
      )}
      {outcome?.kind === "saved" && (
        <div role="status" className="mt-3 bg-ochre-wash p-3 text-sm text-charcoal">
          <p>
            Tersimpan: {outcome.inserted} baris data ({outcome.warningRows} dengan peringatan). Kalau sudah ada model, latih ulang
            supaya data baru ikut dihitung.
          </p>
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer">Detail teknis</summary>
            <p className="mt-1">Revisi dataset sekarang {outcome.revision}.</p>
          </details>
        </div>
      )}

      {report && (
        <div className="mt-4" data-testid="import-report">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <StatusChip tone={report.canCommit ? "active" : "error"} label={report.canCommit ? "Siap disimpan" : "Tidak dapat disimpan"} />
            <span className="tnum">
              {report.totalRows} baris, {report.validRows} valid, {report.invalidRows} tidak valid, {report.warningRows} dengan peringatan.
              Baris aktif sebelum impor: {report.activeBefore}.
            </span>
          </p>
          {report.fileErrors.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm font-medium text-clay">
              {report.fileErrors.map((e, i) => (
                <li key={i}>{e.message}</li>
              ))}
            </ul>
          )}
          {shown.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <caption className="sr-only">Hasil pemeriksaan per baris (baris bermasalah lebih dulu, maksimal 100)</caption>
                <thead className="text-xs text-muted">
                  <tr>
                    <th scope="col" className="py-1 pr-3">Baris</th>
                    <th scope="col" className="py-1 pr-3">ID</th>
                    <th scope="col" className="py-1 pr-3">Status</th>
                    <th scope="col" className="py-1">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-forest/15 align-top">
                  {shown.map((r) => (
                    <tr key={r.line}>
                      <td className="tnum py-1.5 pr-3">{r.line}</td>
                      <td className="py-1.5 pr-3">{r.observationCode || "(kosong)"}</td>
                      <td className="py-1.5 pr-3">
                        {!r.valid ? (
                          <StatusChip tone="error" label="Ditolak" />
                        ) : r.warnings.length > 0 ? (
                          <StatusChip tone="provisional" label="Peringatan" />
                        ) : (
                          <StatusChip tone="neutral" label="Valid" />
                        )}
                      </td>
                      <td className="py-1.5">
                        {[...r.errors, ...r.warnings].map((i, k) => (
                          <p key={k} className={r.errors.includes(i) ? "text-clay" : "text-ochre-ink"}>
                            {i.message}
                          </p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
