import Link from "next/link";
import type { FeatureRanges } from "@/lib/prediction";
import { QuickPredict } from "./quick-predict";

export type HomePredictionState =
  | { kind: "error" }
  | { kind: "no-model"; admin: boolean }
  | { kind: "ready"; datasetId: string; ranges: FeatureRanges; areaUnit: string };

/** What sits under the home hero: the prediction bar, or why it cannot be used right now. */
export function HomePrediction({ state }: { state: HomePredictionState }) {
  if (state.kind === "ready") {
    return <QuickPredict datasetId={state.datasetId} ranges={state.ranges} areaUnit={state.areaUnit} />;
  }
  const copy = state.kind === "error"
    ? { title: "Data sedang tidak bisa dimuat.", body: "Coba muat ulang halaman sebentar lagi.", href: "/", action: "Muat ulang" }
    : state.admin
      ? { title: "Model belum tersedia.", body: "Latih dan aktifkan model di halaman Model.", href: "/model", action: "Buka halaman Model" }
      : { title: "Model belum tersedia.", body: "Perkiraan bisa dihitung setelah admin mengaktifkan model.", href: "/data", action: "Lihat datanya dulu" };
  return (
    <div className="p-6">
      <p className="font-display text-2xl text-forest">{copy.title}</p>
      <p className="mt-2 text-sm text-charcoal">{copy.body}</p>
      <Link href={copy.href} className="link-line mt-2 text-forest">
        {copy.action} <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}
