"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Props = { datasetId: string; revision: number; runId?: string };

export function ModelActions({ datasetId, revision, runId }: Props) {
  const [error, setError] = useState("");
  const [pending, transition] = useTransition();
  const router = useRouter();

  function submit(activate: boolean) {
    setError("");
    transition(async () => {
      const base = "/api/datasets/" + datasetId + "/model-runs";
      try {
        const response = await fetch(activate ? base + "/" + runId + "/activate" : base, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: revision }),
        });
        const data = await response.json();
        if (!response.ok) {
          setError(data.error?.message ?? "Permintaan gagal. Muat ulang halaman.");
          return;
        }
        const id = activate ? runId : data.run.id;
        router.replace("/app/models?dataset=" + datasetId + "&run=" + id, { scroll: false });
        router.refresh();
      } catch {
        setError("Koneksi terputus. Periksa daftar versi sebelum mencoba lagi.");
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={pending} onClick={() => submit(false)}>Latih</Button>
      {runId && <Button variant="secondary" disabled={pending} onClick={() => submit(true)}>Aktifkan</Button>}
      {pending && <span role="status" className="text-sm text-muted">Memproses…</span>}
      {error && <p role="alert" className="max-w-prose text-sm text-clay">{error}</p>}
    </div>
  );
}
