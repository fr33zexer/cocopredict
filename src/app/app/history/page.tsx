import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { getViewer } from "@/server/auth/viewer";

export const metadata: Metadata = { title: "Riwayat" };
export const dynamic = "force-dynamic";

/** Admin only. The proxy redirect is a convenience; this check is the one that counts. */
export default async function HistoryPage() {
  const viewer = await getViewer();
  if (viewer.kind === "guest") redirect("/login?next=%2Fapp%2Fhistory");
  if (!viewer.isAdmin) {
    return (
      <>
        <PageHeader title="Riwayat" />
        <EmptyState title="Akses ditolak" body="Riwayat prediksi hanya tersedia untuk admin." />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Riwayat" lead="Prediksi yang disimpan admin, terikat pada versi model yang dipakai saat itu." />
      <EmptyState
        title="Belum ada riwayat"
        body="Belum ada prediksi yang disimpan. Fitur menyimpan prediksi ditambahkan pada tahap berikutnya."
      />
    </>
  );
}
