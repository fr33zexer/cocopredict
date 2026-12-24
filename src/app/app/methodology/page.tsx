import type { Metadata } from "next";
import { StatusChip } from "@/components/ui/status-chip";
import { PageHeader } from "@/components/workspace/page-header";

export const metadata: Metadata = { title: "Metodologi" };

const h2 = "mt-10 font-display text-2xl text-forest";
const p = "mt-3 max-w-prose text-base leading-relaxed text-charcoal";

export default function MethodologyPage() {
  return (
    <>
      <PageHeader
        title="Metodologi dan batasan"
        lead="Apa yang dilakukan CocoPredict, dari mana datanya, dan apa yang tidak boleh disimpulkan darinya."
      >
        <div className="mt-4">
          <StatusChip tone="provisional" />
        </div>
      </PageHeader>

      <h2 className={h2}>Model</h2>
      <p className={p}>
        Regresi linear berganda dengan dua prediktor, umur pohon (tahun) dan luas lahan, diestimasi dengan ordinary least
        squares dan intersep. Koefisien selalu dihitung dari observasi yang tersimpan, tidak pernah ditulis tangan.
        Evaluasi yang direncanakan adalah leave-one-out cross-validation (LOOCV) beserta dua baseline (rata-rata, dan
        luas saja). Bagian ini belum diimplementasikan.
      </p>

      <h2 className={h2}>Data</h2>
      <p className={p}>
        Dataset demo berisi 26 observasi sekunder dari Alghifari (2026), Lampiran 2, yang diberi ID pseudonim. Nilai dan
        satuan dipakai apa adanya (<em>as reported</em>): luas dalam &ldquo;ha as reported&rdquo; dan produksi dalam
        &ldquo;kg/tahun as reported&rdquo;. Berkas sumber diperiksa dengan checksum SHA-256 sebelum dimuat.
      </p>
      <p className={p}>
        Status data adalah <strong>provisional</strong>. Skala satuan luas dan definisi produksi belum terverifikasi.
        Data ini dipakai untuk demonstrasi proses, bukan sebagai dasar keputusan budidaya atau panen. Data Riau tidak
        digabungkan.
      </p>

      <h2 className={h2}>Cara membaca hasil</h2>
      <ul className="mt-3 max-w-prose list-disc space-y-2 pl-5 text-base leading-relaxed text-charcoal">
        <li>Estimasi negatif ditampilkan apa adanya sebagai hasil matematis, tidak dipotong ke nol.</li>
        <li>Input di luar rentang data latih ditandai sebagai ekstrapolasi.</li>
        <li>Koefisien bukan bukti hubungan sebab-akibat.</li>
        <li>Setelah data berubah, model lama tetap bisa dipakai tetapi diberi tanda belum memakai revisi terbaru.</li>
      </ul>

      <p className="mt-10 text-sm text-muted">
        Proyek mini mata kuliah Rekayasa Perangkat Lunak. Mohammad Haykhal Nasution, 230170166.
      </p>
    </>
  );
}
