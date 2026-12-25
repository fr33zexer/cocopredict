import Link from "next/link";
import { TriangleAlert } from "lucide-react";

/**
 * Notice shown when the active model was trained on an older dataset revision than the
 * current one. Renders nothing when revisions match. Never hidden: prediction pages must show
 * it whenever it applies.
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
    <div role="status" className="flex items-start gap-3 border-l-2 border-ochre bg-ochre-wash px-4 py-3 text-sm text-ochre-ink">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p>
          <strong className="font-semibold">Data sudah berubah sejak model dilatih.</strong> Perkiraan masih memakai data lama.{" "}
          {isAdmin ? (
            <Link href={datasetSlug ? "/model?dataset=" + datasetSlug : "/model"} className="font-semibold underline underline-offset-2">
              Latih ulang di halaman Model
            </Link>
          ) : (
            "Hanya admin yang bisa melatih ulang."
          )}
        </p>
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer">Detail teknis</summary>
          <p className="mt-1">
            Model dilatih pada revisi <span className="tnum">{runRevision}</span>, data sekarang revisi{" "}
            <span className="tnum">{datasetRevision}</span>.
          </p>
        </details>
      </div>
    </div>
  );
}
