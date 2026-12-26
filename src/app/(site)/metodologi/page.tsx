import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/site/page-header";
import { Disclosure } from "@/components/ui/disclosure";
import { displayName, formatInteger } from "@/lib/format";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets, getDatasetDetail, type DatasetDetail } from "@/server/datasets/service";
import { loadAcehCleaningSteps, loadAcehVariableDefs, type CleaningStep, type VariableDef } from "@/server/provenance";

export const metadata: Metadata = { title: "Metodologi" };
export const dynamic = "force-dynamic";

const h2 = "font-display text-4xl text-forest";
const p = "mt-3 max-w-prose leading-relaxed";
const th = "px-3 py-3";
const td = "px-3 py-2.5";
const table = "overflow-x-auto border border-forest/20 bg-paper";
const inline = "font-semibold text-forest underline underline-offset-4";
const SOURCE_URL = "https://repository.unmuha.ac.id/id/eprint/3340/";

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
    <PageBody narrow>
      <PageHeader
        label="Metodologi"
        title={<>Cara kami <em>menghitung.</em></>}
        summary="Sebuah garis dicari dari catatan kebun, lalu dipakai untuk memperkirakan hasil kebun lain dari umur pohon dan luas lahannya."
        status={[demo ? `Data: ${displayName(demo.name)}` : "Data contoh tidak bisa dimuat"]}
      />

      <div className="space-y-12">
        <section>
          <h2 className={h2}>Modelnya</h2>
          <p className={p}>
            Namanya regresi linear. Model memberi bobot pada umur pohon dan pada luas lahan, lalu menjumlahkannya
            dengan satu angka dasar. Bobot itu dihitung dari data, bukan ditulis tangan.
          </p>
          <p className="mt-4 border-y border-forest/15 py-4 font-display text-2xl text-forest sm:text-3xl">
            hasil = angka dasar + bobot umur × umur + bobot luas × luas
          </p>
          <p className={p}>
            Model utamanya adalah regresi linear dengan dua variabel bebas, Ŷ = b0 + b1·umur + b2·luas, yang diestimasi dengan
            ordinary least squares (OLS). Sebagai pembanding, dipakai model &ldquo;luas saja&rdquo;, yaitu regresi linear sederhana
            dengan satu variabel.
          </p>
          <p className={p}>
            Untuk mengujinya, satu catatan disisihkan, model dilatih dengan sisanya, lalu ditebak hasil catatan yang disisihkan.
            Cara ini diulang untuk setiap catatan. Hasilnya dibandingkan dengan dua tebakan yang lebih sederhana di{" "}
            <Link href="/model" className={inline}>halaman Model</Link>.
          </p>
        </section>

        <section>
          <h2 className={h2}>Di luar data dan hasil negatif</h2>
          <p className={p}>
            Kalau umur atau luas yang kamu isi di luar rentang data latih, aplikasi minta konfirmasi dulu karena hasilnya bisa
            meleset jauh. Input di dalam rentang pun belum tentu tepat.
          </p>
          <p className={p}>
            Hasil negatif bisa muncul karena garis lurus tidak tahu bahwa hasil panen mustahil di bawah nol. Angkanya tetap
            ditampilkan sebagai tanda bahwa model tidak cocok untuk ukuran kebun itu.
          </p>
        </section>

        <section id="tentang-data" className="scroll-mt-24">
          <h2 className={h2}>Tentang data</h2>
          <p className={p}>
            Model dilatih dengan data sekunder dari{" "}
            {demo && <><span className="tnum" data-testid="meth-count">{formatInteger(demo.counts.total)}</span>{" "}</>}petani kelapa
            di Desa Ladang, Aceh Barat Daya, yang dimuat dalam penelitian Alghifari (2026), Lampiran 2.{" "}
            <a href={demo?.sourceUrl ?? SOURCE_URL} rel="noopener noreferrer" target="_blank" className={inline + " wrap-anywhere"}>
              Repository Universitas Muhammadiyah Aceh
            </a>
            .
          </p>
          {demo && demo.counts.included !== demo.counts.total && (
            <p className={p}>
              Saat ini <span className="tnum">{formatInteger(demo.counts.included)}</span> catatan dipakai; sisanya dikecualikan dengan
              alasan tertulis di halaman Data.
            </p>
          )}
          <p className={p}>
            Umur pohon, luas lahan, dan produksi dicatat persis seperti di sumber, tanpa konversi atau pembulatan. Nama petani
            diganti kode.
          </p>
          <p className={p}>
            Data ini punya keterbatasan. Sampelnya kecil, dan satuan luas serta periode produksi di sumber belum sepenuhnya
            konsisten. Tidak ada data uji terpisah, sehingga ketepatan model diukur dengan validasi silang leave-one-out.
          </p>
          <p className={p}>
            Penelusuran repositori data terbuka tidak menemukan mikrodata lain yang memuat umur pohon, luas lahan, dan produksi
            kelapa sekaligus.
          </p>
        </section>

        <section>
          <h2 className={h2}>Batas pemakaian</h2>
          <ul className="mt-3 max-w-prose list-disc space-y-2 pl-5 leading-relaxed">
            <li>Hasilnya perkiraan untuk pembelajaran. Jangan dipakai memutuskan panen, pembelian lahan, atau usaha.</li>
            <li>Model hanya melihat umur dan luas. Varietas, perawatan, dan curah hujan tidak ikut dihitung.</li>
            <li>Pola di data bukan bukti sebab-akibat.</li>
            <li>Kalau data berubah, model lama masih bisa dipakai dan diberi tanda sampai dilatih ulang.</li>
          </ul>
        </section>

        <Disclosure title="Detail teknis">
          <div className="space-y-10">
            <section>
              <h3 className="font-display text-2xl text-forest">Perhitungan dan evaluasi</h3>
              <p className={p + " text-sm"}>
                Ordinary least squares dengan intersep. Evaluasi leave-one-out cross-validation (LOOCV) melatih ulang tiga model pada
                setiap lipatan dan menghitung MAE, RMSE, dan R² dari seluruh hasil yang disisihkan. Pembandingnya rata-rata produksi
                dan regresi luas saja. Server menghitung perkiraan dari model aktif di database dan tidak memotongnya ke nol.
                Membandingkan sampai tiga skenario selalu memakai model yang sama. Perkiraan yang disimpan admin tetap terikat pada
                versi model saat itu dan tidak pernah dipakai sebagai data latih.
              </p>
              <p className={p + " text-sm"}>
                Lolos validasi format (angka terbaca, umur dan luas lebih dari 0, produksi tidak negatif, satuan dan periode cocok)
                tidak berarti datanya benar. Nilai di luar pagar IQR hanya ditandai, tidak dihapus.
              </p>
              {demo && (
                <dl className="mt-4 space-y-3 text-sm">
                  {demo.sourceLocator && (
                    <div>
                      <dt className="font-semibold text-forest">Letak di sumber</dt>
                      <dd className="wrap-anywhere">{demo.sourceLocator}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="font-semibold text-forest">Revisi data</dt>
                    <dd className="tnum">{demo.revision}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-forest">Satuan dan periode di database</dt>
                    <dd className="wrap-anywhere">
                      Luas &ldquo;{demo.areaUnit}&rdquo;, produksi &ldquo;{demo.productionUnit}&rdquo;, periode <code>{demo.periodKey}</code>.
                    </dd>
                  </div>
                  {demo.sourceSha256 && (
                    <div>
                      <dt className="font-semibold text-forest">SHA-256 berkas seed (diperiksa sebelum dimuat)</dt>
                      <dd><code className="break-all text-xs">{demo.sourceSha256}</code></dd>
                    </div>
                  )}
                </dl>
              )}
            </section>

            <section>
              <h3 className="font-display text-2xl text-forest">Definisi variabel</h3>
              {defs.length > 0 ? (
                <div className={"mt-3 " + table} role="region" aria-label="Tabel definisi variabel" tabIndex={0}>
                  <table className="w-full min-w-[36rem] text-left text-sm">
                    <thead className="border-b border-forest/15 text-xs text-muted">
                      <tr>{["Kolom sumber", "Peran", "Satuan", "Makna"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-forest/15 align-top">
                      {defs.map((d) => (
                        <tr key={d.column}>
                          <th scope="row" className={td + " font-mono text-xs"}>{d.column}</th>
                          <td className={td}>{d.role}</td>
                          <td className={td}>{d.unit}</td>
                          <td className={td}>{d.meaning}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className={p + " text-sm"}>Berkas definisi variabel tidak bisa dibaca.</p>
              )}
              <p className={p + " text-sm"}>
                Di aplikasi, kolom sumber dipetakan ke <code>tree_age_years</code>, <code>area_ha</code>, dan <code>production</code>.
                Ini hanya penamaan. Angka dan satuannya tidak diubah.
              </p>
            </section>

            <section>
              <h3 className="font-display text-2xl text-forest">Langkah pembersihan data</h3>
              <p className={p + " text-sm"}>
                Diambil dari log pembersihan. Langkah yang hanya menyangkut data Riau tidak ditampilkan. Data Riau (Damanik &amp;
                Effendy, 2009) adalah referensi terpisah dengan satuan berbeda dan tidak digabungkan. Langkah berlabel
                &ldquo;Keduanya&rdquo; dijalankan pada dua kandidat, jadi jumlah barisnya mencakup Riau.
              </p>
              {steps.length > 0 ? (
                <div className={"mt-3 " + table} role="region" aria-label="Tabel langkah pembersihan" tabIndex={0}>
                  <table className="w-full min-w-[42rem] text-left text-sm">
                    <thead className="border-b border-forest/15 text-xs text-muted">
                      <tr>{["Langkah", "Operasi", "Baris masuk", "Baris keluar", "Nilai diubah", "Keputusan"].map((h) =>
                        <th key={h} scope="col" className={th}>{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-forest/15 align-top">
                      {steps.map((s) => (
                        <tr key={s.step}>
                          <td className={"tnum " + td}>{s.step}</td>
                          <td className={td}>{s.operation}</td>
                          <td className={"tnum " + td}>{s.rowsIn}</td>
                          <td className={"tnum " + td}>{s.rowsOut}</td>
                          <td className={"tnum " + td}>{s.valuesChanged}</td>
                          <td className={td}>{s.decision}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className={p + " text-sm"}>Log pembersihan tidak bisa dibaca.</p>
              )}
              <p className={p + " text-sm"}>
                Pembersihan hanya menyeragamkan format. Tidak ada baris yang dibuang, diisi, dikonversi, atau dibulatkan. Setelah
                masuk aplikasi, perubahan hanya lewat pengecualian dengan alasan tertulis, dan tercatat di{" "}
                <Link href="/data" className={inline}>halaman Data</Link>.
              </p>
            </section>
          </div>
        </Disclosure>
      </div>
    </PageBody>
  );
}
