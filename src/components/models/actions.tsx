"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Props = { datasetId: string; revision: number; runId?: string };

export function ModelActions({ datasetId, revision, runId }: Props) {
  const [error, setError] = useState("");
  const [existing, setExisting] = useState("");
  const [pending, transition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (existing) dialog.current?.showModal();
    else dialog.current?.close();
  }, [existing]);

  function submit(activate: boolean, confirmRetrain = false) {
    setError("");
    setExisting("");
    transition(async () => {
      const base = "/api/datasets/" + datasetId + "/model-runs";
      try {
        const response = await fetch(activate ? base + "/" + runId + "/activate" : base, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(activate ? { expectedRevision: revision } : { expectedRevision: revision, confirmRetrain }),
        });
        const data = await response.json();
        if (!response.ok) {
          if (data.error?.code === "MODEL_EXISTS") setExisting(data.error.message);
          else setError(data.error?.message ?? "Permintaan gagal. Muat ulang halaman.");
          return;
        }
        const id = activate ? runId : data.run.id;
        router.replace("/model?dataset=" + datasetId + "&run=" + id, { scroll: false });
        router.refresh();
      } catch {
        setError("Koneksi terputus. Periksa daftar versi sebelum mencoba lagi.");
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={pending} onClick={() => submit(false)}>Latih model</Button>
      {runId && <Button variant="secondary" disabled={pending} onClick={() => submit(true)}>Pakai versi ini</Button>}
      {pending && <span role="status" className="text-sm text-muted">Sedang diproses...</span>}
      {error && <p role="alert" className="max-w-prose text-sm text-clay">{error}</p>}
      <dialog ref={dialog} onClose={() => setExisting("")} aria-labelledby="retrain-title"
        className="m-auto w-[min(30rem,calc(100vw-2rem))] border border-ochre bg-paper p-6 text-charcoal backdrop:bg-charcoal/60">
        <h2 id="retrain-title" className="font-display text-3xl text-forest">{existing}</h2>
        <p className="mt-2 text-sm leading-relaxed">
          Datanya belum berubah, jadi melatih ulang hanya membuat versi baru dengan hasil yang sama.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setExisting("")}>Batal</Button>
          <Button type="button" onClick={() => submit(false, true)}>Tetap latih</Button>
        </div>
      </dialog>
    </div>
  );
}
