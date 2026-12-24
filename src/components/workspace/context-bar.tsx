import { unstable_rethrow } from "next/navigation";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";
import { StatusChip } from "@/components/ui/status-chip";

/**
 * Single source of dataset/model status for the workspace. It reads the real database;
 * when the database is empty or unreachable it says so instead of showing placeholders.
 */
export async function ContextBar() {
  const viewer = await getViewer();
  let datasets: DatasetSummary[] | null = null;
  try {
    datasets = await listAccessibleDatasets(viewer);
  } catch (e) {
    unstable_rethrow(e);
    datasets = null;
  }

  const current = datasets?.find((d) => d.mode === "demo") ?? datasets?.[0];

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
              {current.hasActiveModel ? <StatusChip tone="active" /> : <span className="text-muted">belum ada model aktif</span>}
            </p>
            <p className="tnum text-muted">Revisi data {current.revision}</p>
          </>
        )}
      </div>
    </div>
  );
}
