"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi, describeFailure, jsonInit } from "./api";

type Row = {
  id: string;
  code: string;
  status: "included" | "excluded" | "archived";
  age: string;
  area: string;
  production: string;
  notes: string | null;
};

type Mode = "exclude" | "restore" | "edit" | "archive";

/**
 * Per-row admin actions. Demo datasets only offer exclude and restore (reason required);
 * user datasets also offer edit and soft archive. The server enforces all of it again.
 */
export function RowActions({ datasetId, revision, isDemo, row }: { datasetId: string; revision: number; isDemo: boolean; row: Row }) {
  const router = useRouter();
  const uid = useId();
  const [mode, setMode] = useState<Mode | null>(null);
  const [reason, setReason] = useState("");
  const [edit, setEdit] = useState({ age: row.age, area: row.area, production: row.production, notes: row.notes ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const url = `/api/datasets/${datasetId}/observations/${row.id}`;
  const options: Array<[Mode, string]> = [];
  if (row.status === "included") options.push(["exclude", "Eksklusi"]);
  if (row.status === "excluded") options.push(["restore", "Pulihkan"]);
  if (!isDemo && row.status !== "archived") {
    options.push(["edit", "Edit"], ["archive", "Arsipkan"]);
  }
  if (options.length === 0) return <span className="text-xs text-muted">-</span>;

  async function submit() {
    if (!mode) return;
    setBusy(true);
    setError(null);
    const r =
      mode === "archive"
        ? await callApi(`${url}?expectedRevision=${revision}${reason.trim() ? `&reason=${encodeURIComponent(reason.trim())}` : ""}`, { method: "DELETE" })
        : mode === "edit"
          ? await callApi(
              url,
              jsonInit("PATCH", {
                action: "edit",
                expectedRevision: revision,
                treeAgeYears: edit.age,
                areaHa: edit.area,
                production: edit.production,
                notes: edit.notes,
              }),
            )
          : await callApi(url, jsonInit("PATCH", { action: mode, expectedRevision: revision, reason }));
    setBusy(false);
    if (!r.ok) return setError(describeFailure(r));
    setMode(null);
    setReason("");
    router.refresh();
  }

  const needsReason = mode === "exclude" || mode === "restore";
  const field = "mt-1 block w-full rounded-md border border-sage bg-white px-2 py-1.5 text-sm";

  return (
    <div className="min-w-[9rem]">
      <div className="flex flex-wrap gap-1.5">
        {options.map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-label={`${label} ${row.code}`}
            aria-expanded={mode === m}
            onClick={() => {
              setMode(mode === m ? null : m);
              setError(null);
            }}
            className="rounded-md px-2 py-1 text-xs font-semibold text-forest ring-1 ring-forest/30 hover:bg-ivory"
          >
            {label}
          </button>
        ))}
      </div>
      {mode && (
        <div className="mt-2 space-y-2 rounded-md bg-ivory p-2">
          {needsReason && (
            <div>
              <label htmlFor={`${uid}-reason`} className="block text-xs font-semibold text-forest">
                Alasan (wajib)
              </label>
              <input id={`${uid}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} />
            </div>
          )}
          {mode === "archive" && (
            <div>
              <label htmlFor={`${uid}-areason`} className="block text-xs font-semibold text-forest">
                Alasan (opsional)
              </label>
              <input id={`${uid}-areason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} />
              <p className="mt-1 text-xs text-muted">Baris tidak dihapus; statusnya menjadi archived.</p>
            </div>
          )}
          {mode === "edit" && (
            <div className="grid gap-2">
              {(
                [
                  ["age", "Umur (tahun)"],
                  ["area", "Luas"],
                  ["production", "Produksi"],
                ] as const
              ).map(([k, label]) => (
                <div key={k}>
                  <label htmlFor={`${uid}-${k}`} className="block text-xs font-semibold text-forest">
                    {label}
                  </label>
                  <input id={`${uid}-${k}`} inputMode="decimal" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} className={field} />
                </div>
              ))}
              <div>
                <label htmlFor={`${uid}-notes`} className="block text-xs font-semibold text-forest">
                  Catatan
                </label>
                <input id={`${uid}-notes`} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} maxLength={500} className={field} />
              </div>
            </div>
          )}
          <Button type="button" className="px-3 py-1.5 text-xs" disabled={busy || (needsReason && reason.trim() === "")} onClick={submit}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
          {error && (
            <p role="alert" className="text-xs font-medium text-clay">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
