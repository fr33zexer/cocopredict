import "server-only";
import type { Viewer } from "../auth/viewer";
import { studio } from "./service";

/** The model in use for a dataset, with its validation results, or null when none is active. */
export async function activeModel(viewer: Viewer, dataset: string) {
  const { selected, result } = await studio(viewer, dataset);
  return selected?.active && result ? { run: selected, result } : null;
}
