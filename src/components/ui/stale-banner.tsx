import Link from "next/link";
import { TriangleAlert } from "lucide-react";

/**
 * Full-width notice shown when the active model was trained on an older dataset
 * revision than the current one. Renders nothing when revisions match.
 * Never hidden: prediction pages must show it whenever it applies.
 */
export function StaleBanner({
  runRevision,
  datasetRevision,
  isAdmin,
  datasetSlug,
}: {
  datasetSlug?: string;
  runRevision: number;
  datasetRevision: number;
  isAdmin: boolean;
}) {
  if (runRevision === datasetRevision) return null;
  return (
    <div role="status" className="border-y border-ochre/40 bg-ochre-wash text-ochre-ink">
      <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-3 text-sm sm:px-6">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <p>
          <strong className="font-semibold">Model belum memakai revisi terbaru.</strong> Model dilatih pada revisi{" "}
          <span className="tnum">{runRevision}</span>, data sekarang berada di revisi{" "}
          <span className="tnum">{datasetRevision}</span>. Model aktif masih memakai data lama.{" "}
          {isAdmin ? (
            <Link href={datasetSlug ? "/app/models?dataset=" + datasetSlug : "/app/models"} className="font-semibold underline underline-offset-2">
              Buka Studio Model untuk melatih ulang
            </Link>
          ) : (
            "Hanya admin yang dapat melatih ulang dan mengaktifkan model baru."
          )}
        </p>
      </div>
    </div>
  );
}
