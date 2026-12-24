import type { Metadata } from "next";
import { ResultCard } from "@/components/ui/result-card";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Prediksi" };

export default function PredictPage() {
  return (
    <>
      <PageHeader
        title="Prediksi"
        lead="Perkiraan produksi dari umur pohon dan luas lahan. Formulir baru ditampilkan setelah ada model yang dilatih dari data nyata dan diaktifkan."
      />
      <ResultCard
        result={null}
        emptyTitle="Prediksi belum tersedia"
        emptyBody="Belum ada model aktif. Model dilatih dari observasi nyata dan diaktifkan secara eksplisit oleh admin pada tahap berikutnya. Sampai saat itu aplikasi tidak menampilkan angka prediksi apa pun."
      />
    </>
  );
}
