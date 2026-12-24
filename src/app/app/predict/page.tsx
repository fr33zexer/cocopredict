import type { Metadata } from "next";
import { ResultCard } from "@/components/ui/result-card";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Prediksi" };

export default function PredictPage() {
  return (
    <>
      <PageHeader
        title="Prediksi"
        lead="Status model aktif dan revisi data tersedia di Studio Model."
      />
      <ResultCard
        result={null}
        emptyTitle="Prediksi belum tersedia"
        emptyBody="Halaman ini masih dalam pengembangan. Evaluasi model sudah dapat ditinjau di Studio Model."
      />
    </>
  );
}
