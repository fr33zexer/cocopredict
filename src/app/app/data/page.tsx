import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Data" };

export default function DataPage() {
  return (
    <>
      <PageHeader
        title="Data"
        lead="Tabel observasi, statistik, dan jejak perubahan dataset."
      />
      <EmptyState
        title="Data belum dimuat"
        body="Dataset demo Aceh (26 observasi nyata, provisional) belum dimasukkan ke database. Tabel dan grafik muncul setelah proses seed yang memeriksa checksum file sumber."
        action={{ href: "/app/methodology", label: "Baca asal data dan batasannya" }}
      />
    </>
  );
}
