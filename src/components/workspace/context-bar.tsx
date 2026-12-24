import { unstable_rethrow } from "next/navigation";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, type DatasetSummary } from "@/server/datasets/service";
import { DatasetStatus } from "./dataset-status";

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

  return <DatasetStatus datasets={datasets} />;
}
