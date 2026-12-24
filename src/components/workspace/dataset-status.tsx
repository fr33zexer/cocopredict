"use client";

import { useSearchParams } from "next/navigation";
import type { DatasetSummary } from "@/server/datasets/service";
import { StatusChip } from "@/components/ui/status-chip";

export function DatasetStatus({ datasets }: { datasets: DatasetSummary[] | null }) {
  const wanted = useSearchParams().get("dataset");
  const current = datasets?.find(d => d.slug === wanted || d.id === wanted) ?? datasets?.find((d) => d.mode === "demo") ?? datasets?.[0];

  return (
    <div className="border-b border-sage/60 bg-white/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-6">
        {datasets === null ? (
          <p className="flex flex-wrap items-center gap-2">
            <StatusChip tone="error" label="Database tidak terjangkau" />
            <span className="text-muted">Status dataset dan model tidak dapat dimuat.</span>
          </p>
        ) : !current ? (
          <p className="text-muted">
            <span className="font-semibold text-forest">Dataset:</span> belum ada dataset di database ·{" "}
            <span className="font-semibold text-forest">Model:</span> belum ada model aktif
          </p>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-forest">Dataset:</span> {current.name}
              {current.qualityState === "provisional" && <StatusChip tone="provisional" />}
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-forest">Model:</span>
              {current.stale ? <StatusChip tone="stale" /> : current.hasActiveModel ? <StatusChip tone="active" /> : <span className="text-muted">belum ada model aktif</span>}
            </p>
            <p className="tnum text-muted">Revisi data {current.revision}</p>
          </>
        )}
      </div>
    </div>
  );
}
