import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Studio Model" };

export default function ModelsPage() {
  return (
    <>
      <PageHeader
        title="Studio Model"
        lead="Tempat koefisien, evaluasi LOOCV, perbandingan baseline, dan versi model ditampilkan."
      />
      <EmptyState
        title="Belum ada model"
        body="Pelatihan OLS dan evaluasi LOOCV belum diimplementasikan. Halaman ini hanya akan menampilkan hasil hitung dari data nyata, tidak pernah koefisien yang ditulis tangan."
        action={{ href: "/app/methodology", label: "Lihat rencana metode" }}
      />
    </>
  );
}
