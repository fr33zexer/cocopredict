"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { callApi, describeFailure, jsonInit } from "./api";

const box = "rounded-lg border border-sage bg-white p-4";

function Feedback({ error, ok }: { error: string | null; ok?: string | null }) {
  if (error) {
    return (
      <p role="alert" className="mt-2 text-sm font-medium text-clay">
        {error}
      </p>
    );
  }
  if (ok) {
    return (
      <p role="status" className="mt-2 text-sm text-forest">
        {ok}
      </p>
    );
  }
  return null;
}

/** Creates an empty PRIVATE user dataset (admin only; the server decides). */
export function CreateDatasetForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const periodKey = String(f.get("periodKey") ?? "").trim();
    setBusy(true);
    setError(null);
    const r = await callApi<{ dataset: { slug: string } }>(
      "/api/datasets",
      jsonInit("POST", {
        slug: String(f.get("slug") ?? ""),
        name: String(f.get("name") ?? ""),
        productionUnit: String(f.get("productionUnit") ?? ""),
        description: String(f.get("description") ?? "") || undefined,
        periodKey: periodKey || undefined,
      }),
    );
    setBusy(false);
    if (!r.ok) return setError(describeFailure(r));
    router.push(`/app/data?dataset=${encodeURIComponent(r.data.dataset.slug)}`);
    router.refresh();
  }

  return (
    <details className={box}>
      <summary className="cursor-pointer font-display text-lg text-forest">Buat dataset pribadi baru</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField label="Nama" name="name" required maxLength={120} />
        <TextField label="Slug" name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,62}" hint="Huruf kecil, angka, tanda hubung." />
        <TextField label="Satuan produksi" name="productionUnit" required maxLength={60} hint="Contoh: kg/year. Satu dataset memakai satu satuan." />
        <TextField label="Kunci periode" name="periodKey" maxLength={64} placeholder="annual-as-reported" hint="Semua observasi dataset ini memakai periode yang sama." />
        <TextField label="Deskripsi (opsional)" name="description" maxLength={1000} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Membuat..." : "Buat dataset privat"}
          </Button>
          <Feedback error={error} />
        </div>
      </form>
    </details>
  );
}

/** Add one actual observation by hand (user datasets only). */
export function AddObservationForm({ datasetId, revision, periodKey }: { datasetId: string; revision: number; periodKey: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError(null);
    setOk(null);
    const r = await callApi<{ datasetRevision: number; warnings: string[] }>(
      `/api/datasets/${datasetId}/observations`,
      jsonInit("POST", {
        expectedRevision: revision,
        observationCode: String(f.get("observationCode") ?? ""),
        treeAgeYears: String(f.get("treeAgeYears") ?? ""),
        areaHa: String(f.get("areaHa") ?? ""),
        production: String(f.get("production") ?? ""),
        sourceLocator: String(f.get("sourceLocator") ?? "") || undefined,
        notes: String(f.get("notes") ?? "") || undefined,
      }),
    );
    setBusy(false);
    if (!r.ok) return setError(describeFailure(r));
    form.reset();
    const w = r.data.warnings.map((x) => (x === "ZERO_PRODUCTION" ? "produksi bernilai 0" : `angka identik dengan ${x.split(":")[1]}`));
    setOk(`Tersimpan. Revisi ${r.data.datasetRevision}.${w.length ? ` Peringatan: ${w.join("; ")}.` : ""}`);
    router.refresh();
  }

  return (
    <details className={box}>
      <summary className="cursor-pointer font-display text-lg text-forest">Tambah observasi manual</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-3">
        <TextField label="ID observasi" name="observationCode" required maxLength={64} hint={`Periode: ${periodKey}`} />
        <TextField label="Umur pohon (tahun)" name="treeAgeYears" required inputMode="decimal" hint="Desimal memakai titik." />
        <TextField label="Luas lahan" name="areaHa" required inputMode="decimal" />
        <TextField label="Produksi" name="production" required inputMode="decimal" hint="0 diperbolehkan dan diberi peringatan." />
        <TextField label="Rujukan sumber (opsional)" name="sourceLocator" maxLength={240} />
        <TextField label="Catatan (opsional)" name="notes" maxLength={500} />
        <div className="sm:col-span-3">
          <Button type="submit" disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan observasi"}
          </Button>
          <Feedback error={error} ok={ok} />
        </div>
      </form>
    </details>
  );
}

/** Metadata edit and soft archive of a user dataset. */
export function DatasetActions({
  datasetId,
  revision,
  initial,
}: {
  datasetId: string;
  revision: number;
  initial: { name: string; description: string | null; sourceTitle: string | null; sourceUrl: string | null; qualityNotes: string | null };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [archiveReason, setArchiveReason] = useState("");

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setOk(null);
    const r = await callApi(
      `/api/datasets/${datasetId}`,
      jsonInit("PATCH", {
        expectedRevision: revision,
        name: String(f.get("name") ?? ""),
        description: String(f.get("description") ?? ""),
        sourceTitle: String(f.get("sourceTitle") ?? ""),
        sourceUrl: String(f.get("sourceUrl") ?? ""),
        qualityNotes: String(f.get("qualityNotes") ?? ""),
      }),
    );
    setBusy(false);
    if (!r.ok) return setError(describeFailure(r));
    setOk("Metadata tersimpan.");
    router.refresh();
  }

  async function onArchive() {
    setBusy(true);
    setError(null);
    const r = await callApi(`/api/datasets/${datasetId}/archive`, jsonInit("POST", { expectedRevision: revision, reason: archiveReason }));
    setBusy(false);
    if (!r.ok) return setError(describeFailure(r));
    router.refresh();
  }

  return (
    <details className={box}>
      <summary className="cursor-pointer font-display text-lg text-forest">Metadata dan arsip dataset</summary>
      <form onSubmit={onSave} className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField label="Nama" name="name" required maxLength={120} defaultValue={initial.name} />
        <TextField label="Deskripsi" name="description" maxLength={1000} defaultValue={initial.description ?? ""} />
        <TextField label="Judul sumber" name="sourceTitle" maxLength={240} defaultValue={initial.sourceTitle ?? ""} />
        <TextField label="URL sumber" name="sourceUrl" maxLength={500} defaultValue={initial.sourceUrl ?? ""} hint="Diawali http:// atau https://" />
        <TextField label="Catatan kualitas" name="qualityNotes" maxLength={1000} defaultValue={initial.qualityNotes ?? ""} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={busy}>
            Simpan metadata
          </Button>
          <p className="mt-2 text-xs text-muted">Satuan dan periode hanya dapat diubah selagi dataset belum berisi observasi.</p>
        </div>
      </form>
      <div className="mt-4 border-t border-sage/50 pt-3">
        <label htmlFor="archive-reason" className="block text-sm font-semibold text-forest">
          Arsipkan dataset (alasan wajib)
        </label>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            id="archive-reason"
            value={archiveReason}
            onChange={(e) => setArchiveReason(e.target.value)}
            maxLength={500}
            className="min-w-[14rem] flex-1 rounded-md border border-sage bg-white px-3 py-2 text-sm"
          />
          <Button type="button" variant="secondary" disabled={busy || archiveReason.trim() === ""} onClick={onArchive}>
            Arsipkan
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted">Dataset dan jejaknya tetap tersimpan, tetapi tidak dapat diubah lagi.</p>
      </div>
      <Feedback error={error} ok={ok} />
    </details>
  );
}
