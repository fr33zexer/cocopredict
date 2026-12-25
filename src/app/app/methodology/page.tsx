import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { StatusChip } from "@/components/ui/status-chip";
import { PageHeader } from "@/components/workspace/page-header";
import { formatInteger } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, getDatasetDetail, type DatasetDetail } from "@/server/datasets/service";
import { loadAcehCleaningSteps, loadAcehVariableDefs, type CleaningStep, type VariableDef } from "@/server/provenance";

export const metadata: Metadata = { title: "Metodologi" };
export const dynamic = "force-dynamic";

const h2 = "mt-10 font-display text-2xl text-forest";
const p = "mt-3 max-w-prose text-base leading-relaxed text-charcoal";
const ul = "mt-3 max-w-prose list-disc space-y-2 pl-5 text-base leading-relaxed text-charcoal";

async function load() {
  let demo: DatasetDetail | null = null;
  try {
    const viewer = await getViewer();
    const d = (await listAccessibleDatasets(viewer)).find((x) => x.mode === "demo");
    demo = d ? await getDatasetDetail(viewer, d) : null;
  } catch (e) {
    unstable_rethrow(e);
  }
  let steps: CleaningStep[] = [];
  let defs: VariableDef[] = [];
  try {
    [steps, defs] = await Promise.all([loadAcehCleaningSteps(), loadAcehVariableDefs()]);
  } catch (e) {
    unstable_rethrow(e);
  }
  return { demo, steps, defs };
}

export default async function MethodologyPage() {
  const { demo, steps, defs } = await load();

  return (
    <>
      <PageHeader
        title="Metodologi dan batasan"
        lead="Apa yang dilakukan CocoPredict, dari mana datanya, bagaimana data dibersihkan, dan apa yang tidak boleh disimpulkan darinya."
      >
        <div className="mt-4">
          <StatusChip tone="provisional" />
        </div>
      </PageHeader>

      <h2 className={h2}>Model</h2>
      <p className={p}>
        Regresi linear berganda dengan dua prediktor, umur pohon (tahun) dan luas lahan, diestimasi dengan ordinary least squares dan
        intersep. Koefisien selalu dihitung dari observasi yang tersimpan, tidak pernah ditulis tangan. Evaluasi leave-one-out cross-validation (LOOCV)
        menyisihkan satu observasi bergiliran dan melatih ulang tiga model pada sisanya. Studio Model menghitung MAE, RMSE dan
        R² dari seluruh hasil observasi yang disisihkan. Pembanding memakai rata-rata produksi dan regresi luas saja.
      </p>

      <h2 className={h2}>Cara prediksi dihitung</h2>
      <p className={p}>
        Server mengambil model aktif dari database, lalu menghitung: intersep + (koefisien umur × umur) + (koefisien luas × luas).
        Hasilnya tidak dipotong ke nol. Membandingkan sampai tiga skenario selalu memakai model yang sama. Prediksi yang disimpan
        admin tetap terikat pada versi model saat itu dan tidak pernah dipakai sebagai data latih.
      </p>

      <h2 className={h2}>Ekstrapolasi dan hasil negatif</h2>
      <p className={p}>
        Ekstrapolasi berarti umur atau luas yang Anda isi berada di luar rentang data latih. Aplikasi meminta konfirmasi dulu karena
        hasilnya bisa meleset jauh. Input di dalam rentang pun belum tentu akurat, sebab kombinasi umur dan luasnya bisa saja jarang
        ada di data.
      </p>
      <p className={p}>
        Hasil negatif bisa muncul karena model berupa garis lurus yang tidak tahu bahwa produksi mustahil di bawah nol. Angkanya tetap
        ditampilkan apa adanya sebagai tanda bahwa model tidak cocok untuk input tersebut.
      </p>

      <h2 className={h2}>Batas penggunaan</h2>
      <p className={p}>
        Aplikasi ini untuk belajar dan demonstrasi metode. Jangan memakai hasilnya untuk keputusan panen, pembelian lahan, atau
        keputusan usaha nyata.
      </p>

      <h2 className={h2}>Sumber data</h2>
      {demo ? (
        <>
          <p className={p}>
            Dataset demo <strong>{demo.name}</strong> berisi{" "}
            <span className="tnum" data-testid="meth-count">
              {formatInteger(demo.counts.total)}
            </span>{" "}
            observasi sekunder (saat ini <span className="tnum">{formatInteger(demo.counts.included)}</span> berstatus dipakai) pada revisi{" "}
            <span className="tnum">{demo.revision}</span>. ID responden dipseudonimkan. Bukan survei yang dilakukan proyek ini.
          </p>
          <dl className="mt-3 max-w-prose space-y-2 text-sm">
            <div>
              <dt className="font-semibold text-forest">Rujukan</dt>
              <dd>
                {demo.sourceTitle ?? "-"}
                {demo.sourceLocator ? `. ${demo.sourceLocator}.` : ""}
              </dd>
            </div>
            {demo.sourceUrl && (
              <div>
                <dt className="font-semibold text-forest">Repositori</dt>
                <dd>
                  <a href={demo.sourceUrl} rel="noopener noreferrer" target="_blank" className="break-all font-semibold text-forest underline underline-offset-4">
                    {demo.sourceUrl}
                  </a>
                </dd>
              </div>
            )}
            {demo.sourceSha256 && (
              <div>
                <dt className="font-semibold text-forest">SHA-256 berkas seed (diperiksa sebelum dimuat)</dt>
                <dd>
                  <code className="break-all text-xs">{demo.sourceSha256}</code>
                </dd>
              </div>
            )}
          </dl>
        </>
      ) : (
        <p className={p}>
          Dataset demo Aceh belum dimuat ke database atau database tidak terjangkau, sehingga angka rujukannya tidak ditampilkan. Sumbernya
          adalah Alghifari (2026), Lampiran 2, halaman PDF 110.
        </p>
      )}
      <p className={p}>
        Data tabel sumber asli dan dokumen PDF tidak dipublikasikan di aplikasi ini. Data Riau (Damanik &amp; Effendy, 2009) adalah
        referensi terpisah dengan satuan berbeda dan tidak digabungkan.
      </p>

      <h2 className={h2}>Definisi variabel</h2>
      {defs.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-sage bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Definisi variabel dataset Aceh</caption>
            <thead className="bg-ivory text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Kolom sumber</th>
                <th scope="col" className="px-3 py-2">Peran</th>
                <th scope="col" className="px-3 py-2">Satuan</th>
                <th scope="col" className="px-3 py-2">Makna</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sage/40 align-top">
              {defs.map((d) => (
                <tr key={d.column}>
                  <th scope="row" className="px-3 py-2 font-mono text-xs font-semibold">{d.column}</th>
                  <td className="px-3 py-2">{d.role}</td>
                  <td className="px-3 py-2">{d.unit}</td>
                  <td className="px-3 py-2">{d.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={p}>Berkas definisi variabel tidak dapat dibaca.</p>
      )}
      <p className={p}>
        Di aplikasi, kolom sumber dipetakan ke <code>tree_age_years</code>, <code>area_ha</code> (luas) dan <code>production</code>. Ini hanya
        penamaan internal. Angka dan satuan tidak diubah, dan satuan dataset dicatat apa adanya (
        {demo ? (
          <>
            luas &ldquo;{demo.areaUnit}&rdquo;, produksi &ldquo;{demo.productionUnit}&rdquo;, periode <code>{demo.periodKey}</code>
          </>
        ) : (
          "as reported"
        )}
        ).
      </p>

      <h2 className={h2}>Langkah pembersihan data</h2>
      <p className={p}>
        Dicatat dalam log pembersihan pada paket data. Langkah yang hanya menyangkut kandidat Riau tidak ditampilkan. Langkah berlabel
        &ldquo;Keduanya&rdquo; dijalankan pada kedua kandidat, sehingga jumlah barisnya mencakup Riau.
      </p>
      {steps.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-sage bg-white">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <caption className="sr-only">Langkah pembersihan data Aceh</caption>
            <thead className="bg-ivory text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Langkah</th>
                <th scope="col" className="px-3 py-2">Operasi</th>
                <th scope="col" className="px-3 py-2 text-right">Baris masuk</th>
                <th scope="col" className="px-3 py-2 text-right">Baris keluar</th>
                <th scope="col" className="px-3 py-2 text-right">Nilai diubah</th>
                <th scope="col" className="px-3 py-2">Keputusan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sage/40 align-top">
              {steps.map((s) => (
                <tr key={s.step}>
                  <td className="tnum px-3 py-2">{s.step}</td>
                  <td className="px-3 py-2">{s.operation}</td>
                  <td className="tnum px-3 py-2 text-right">{s.rowsIn}</td>
                  <td className="tnum px-3 py-2 text-right">{s.rowsOut}</td>
                  <td className="tnum px-3 py-2 text-right">{s.valuesChanged}</td>
                  <td className="px-3 py-2">{s.decision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={p}>Log pembersihan tidak dapat dibaca.</p>
      )}
      <p className={p}>
        Pembersihan hanya menyeragamkan format. Tidak ada observasi yang dibuang, diimputasi, dikonversi, atau dibulatkan. Setelah
        masuk ke aplikasi, perubahan hanya lewat eksklusi bertuliskan alasan oleh admin. Setiap eksklusi, pemulihan, dan impor menaikkan
        revisi dan tercatat di{" "}
        <Link href="/app/data" className="font-semibold text-forest underline underline-offset-4">
          jejak perubahan halaman Data
        </Link>
        .
      </p>

      <h2 className={h2}>Keterbatasan</h2>
      <ul className={ul}>
        <li>
          Status data <strong>provisional</strong>. Skala satuan luas dan definisi produksi belum terverifikasi. Data ini dipakai untuk
          mendemonstrasikan proses, bukan sebagai dasar keputusan budidaya atau panen.
        </li>
        <li>
          Rentang hasil tersirat dihitung dari produksi dibagi luas pada{" "}
          <Link href="/app/data" className="font-semibold text-forest underline underline-offset-4">
            halaman Data
          </Link>
          . Sumber belum mengonfirmasi skala satuan luas dan definisi produksi (status HOLD di log pembersihan).
        </li>
        <li>
          Sampel kecil dari satu wilayah, dan model hanya memakai dua variabel (umur dan luas). Faktor lain seperti varietas, perawatan, atau
          curah hujan tidak masuk model. Hasil tidak boleh digeneralisasi.
        </li>
        <li>
          Lolos validasi format (angka finite, umur dan luas lebih dari 0, produksi tidak negatif, satuan dan periode cocok) tidak berarti data
          benar. Validasi mengecek bentuk, bukan kebenaran pengukuran.
        </li>
        <li>
          Flag IQR bersifat deskriptif. Observasi yang ditandai tidak dihapus dan tidak otomatis dikeluarkan. Mengeksklusi observasi
          mengubah hasil analisis, sehingga selalu dengan alasan tertulis.
        </li>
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
