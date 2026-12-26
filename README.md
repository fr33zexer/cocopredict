<div align="center">

<a href="https://www.cocopredict.web.id/">
  <img src="docs/screenshots/beranda.webp" alt="Beranda CocoPredict: foto buah kelapa dan bar prediksi dengan hasil 3.291 kg per tahun" width="100%">
</a>

# CocoPredict

**Perkiraan hasil kelapa setahun dari umur pohon dan luas lahan, lengkap dengan seberapa jauh perkiraannya bisa meleset.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Vercel](https://img.shields.io/badge/Vercel-live-000000?logo=vercel&logoColor=white)](https://cocopredict.vercel.app/)

**[cocopredict.web.id](https://www.cocopredict.web.id/)** · [cocopredict.vercel.app](https://cocopredict.vercel.app/)

</div>

## Tentang

Hasil kebun kelapa sulit ditebak hanya dengan kira-kira. CocoPredict mencari pola dari catatan petani dengan **regresi linear**, lalu memakainya untuk memperkirakan produksi setahun dari umur pohon dan luas lahan.

Tujuannya memperlihatkan alur lengkap sebuah model, dari data mentah sampai prediksi, dengan setiap angka yang bisa ditelusuri. Ini mini project mata kuliah Rekayasa Perangkat Lunak, bukan layanan penyuluhan pertanian.

## Tampilan

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/prediksi.webp" alt="Halaman Prediksi dengan hasil 3.291,3 kg per tahun"><br><sub><b>Prediksi.</b> Umur 20 tahun dan luas 0,03 ha.</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/prediksi-negatif.webp" alt="Halaman Prediksi dengan peringatan hasil negatif"><br><sub><b>Hasil negatif.</b> Umur 18 tahun dan luas 0,006 ha menghasilkan -216,4, ditampilkan dengan peringatan.</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/data.webp" alt="Halaman Data dengan diagram sebar dan tabel"><br><sub><b>Data.</b> Diagram sebar, angka ringkas, dan semua baris data.</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/model.webp" alt="Halaman Model dengan perbandingan tiga cara menebak"><br><sub><b>Model.</b> Versi yang dipakai dan perbandingan dengan model pembanding.</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/metodologi.webp" alt="Halaman Metodologi"><br><sub><b>Metodologi.</b> Cara menghitung, asal data, dan batas pemakaian.</sub></td>
    <td width="50%" valign="top"><img src="docs/screenshots/faq.webp" alt="Bagian tanya jawab di beranda"><br><sub><b>Tanya jawab.</b> Penjelasan di beranda dengan angka dari model aktif.</sub></td>
  </tr>
</table>

### Di ponsel

<p align="center">
  <img src="docs/screenshots/mobile-beranda.webp" alt="Beranda pada layar ponsel" width="300">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-prediksi.webp" alt="Halaman Prediksi pada layar ponsel" width="300">
</p>

### Area admin

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/screenshots/admin-data.webp" alt="Halaman Data dengan panel kelola data admin"><br><sub><b>Kelola data.</b> Buat dataset dan atur baris data.</sub></td>
    <td width="33%" valign="top"><img src="docs/screenshots/admin-model.webp" alt="Halaman Model dengan tombol Latih model"><br><sub><b>Latih model.</b> Latih, periksa, lalu pakai satu versi.</sub></td>
    <td width="33%" valign="top"><img src="docs/screenshots/admin-riwayat.webp" alt="Halaman Riwayat perkiraan yang masih kosong"><br><sub><b>Riwayat.</b> Tempat perkiraan yang disimpan admin.</sub></td>
  </tr>
</table>

## Fitur

**Untuk pengunjung**

- Menghitung perkiraan langsung dari beranda, atau membandingkan sampai tiga skenario di halaman Prediksi.
- Peringatan untuk masukan di luar rentang data latih dan untuk hasil negatif.
- Melihat data contoh, diagram sebar, statistik ringkas, dan mengekspornya ke CSV.
- Melihat koefisien, hasil evaluasi, diagnostik, dan versi model.

**Untuk admin**

- Membuat dataset pribadi, menambah atau mengubah observasi, dan mengarsipkannya.
- Mengimpor CSV dengan pratinjau dan validasi.
- Mengecualikan atau memulihkan baris data contoh dengan alasan tertulis. Nilai aslinya tidak bisa diubah.
- Melatih model, mengaktifkan versi, dan melihat tanda jika model tertinggal dari perubahan data.
- Menyimpan perkiraan ke riwayat yang angkanya tidak berubah.

## Cara kerja model

Model utama adalah regresi linear (_Linear Regression_) dengan dua variabel bebas, diestimasi dengan _Ordinary Least Squares_ (OLS) beserta intersep:

$$\hat{Y} = b_0 + b_1 \cdot \text{umur} + b_2 \cdot \text{luas}$$

Model "luas saja" adalah regresi linear sederhana (satu variabel) yang dipakai sebagai pembanding.

Koefisien model yang aktif, dengan umur dalam tahun, luas dalam hektare, dan hasil dalam kg/tahun:

| Koefisien       |        Nilai |
| --------------- | -----------: |
| b0 (intersep)   |    -778,2766 |
| b1 (umur pohon) |     -18,0029 |
| b2 (luas lahan) | 147.654,6455 |

Contoh: umur 20 tahun dan luas 0,03 ha menghasilkan sekitar **3.291,3 kg/tahun**.

### Evaluasi

Pengujian memakai _leave-one-out cross-validation_ (LOOCV): satu observasi disisihkan, model dilatih dengan 25 sisanya, lalu observasi itu ditebak. Proses ini diulang 26 kali.

| Model                       | MAE (kg/tahun) | RMSE (kg/tahun) | R² LOOCV |
| --------------------------- | -------------: | --------------: | -------: |
| Umur + luas (dipakai)       |          877,3 |         1.269,6 |    0,878 |
| Luas saja                   |          855,9 |         1.245,5 |    0,883 |
| Rata-rata (tanpa prediktor) |        2.033,8 |         3.780,7 |   -0,082 |

- **MAE** adalah rata-rata selisih antara tebakan dan data. **RMSE** memberi bobot lebih besar pada selisih yang besar. Keduanya makin kecil makin baik.
- **R²** menunjukkan seberapa jauh model mengurangi kesalahan kuadrat dibanding menebak dengan rata-rata. Nilai 1 berarti semua tebakan tepat, sedangkan nilai 0 atau negatif berarti tidak lebih baik dari rata-rata. R² 0,878 **bukan** berarti akurasinya 87,8%.

> **Catatan:** pada data ini, model yang hanya memakai luas lahan sedikit lebih baik daripada model umur + luas. Menambahkan umur pohon tidak memperbaiki tebakan. Model umur + luas tetap dipakai karena kedua variabel itu adalah pokok tugas proyek ini.

## Data

- **Sumber:** Alghifari (2026), Lampiran 2, [repository Universitas Muhammadiyah Aceh](https://repository.unmuha.ac.id/id/eprint/3340/).
- **Isi:** 26 observasi petani kelapa di Desa Ladang, Aceh Barat Daya: umur pohon, luas lahan, dan produksi setahun, dicatat persis seperti di sumber.
- **Alasan pemilihan:** penelusuran repositori data terbuka tidak menemukan mikrodata lain yang memuat ketiga variabel tersebut. Keterbatasannya dibahas di bagian [Keterbatasan](#keterbatasan).

Proses pembersihannya:

1. Data diambil dari lampiran skripsi, dengan nama petani diganti kode.
2. Umur, luas, dan produksi dibaca sebagai angka. Nilainya tidak diubah.
3. Data kosong, ID ganda, dan nilai nol atau negatif diperiksa, dan tidak ditemukan.
4. Nilai ekstrem (IQR dan Cook's distance) hanya ditandai, tidak dihapus.

Catatan lengkapnya ada di [`data/`](data/).

## Arsitektur

```mermaid
flowchart LR
    U([Pengunjung / Admin]) -->|HTTPS| P
    subgraph V["Vercel: aplikasi Next.js"]
        P["Proxy: sesi dan CSP"] --> W[Halaman React]
        P --> A[API Routes]
        W --> S["Layanan server<br>dataset, model OLS, prediksi"]
        A --> S
    end
    subgraph SB[Supabase]
        AU[Auth]
        DB[(PostgreSQL<br>skema app)]
    end
    P -.sesi login.-> AU
    S -->|role app_runtime| DB
```

Perhitungan regresi berjalan di server dengan TypeScript, tanpa layanan Python terpisah. Semua perubahan data dan model memerlukan hak admin yang diperiksa di server.

## Teknologi

| Bagian             | Pilihan                                  |
| ------------------ | ---------------------------------------- |
| Aplikasi           | Next.js 16, React 19, TypeScript         |
| Tampilan           | Tailwind CSS 4, Lucide                   |
| Database dan login | Supabase (PostgreSQL, Auth), postgres.js |
| Validasi           | Zod                                      |
| Pengujian          | Vitest, Playwright                       |
| Hosting            | Vercel                                   |

## Struktur folder

```text
src/app/          halaman dan API routes
src/components/   komponen antarmuka
src/server/       autentikasi, dataset, model, prediksi
src/lib/          fungsi bersama
db/migrations/    skema database
data/             data contoh, asal-usul, dan pembanding
scripts/          migrasi, seed, latih model, pemeriksaan
tests/            unit, integrasi, dan end-to-end
docs/screenshots/ gambar untuk README
```

## Menjalankan di komputer sendiri

Yang dibutuhkan: Node.js 22.12 atau lebih baru, npm, dan satu project Supabase dengan pendaftaran publik dimatikan serta satu pengguna admin.

```bash
npm install
cp .env.example .env.local   # isi sesuai komentar di dalamnya
npm run db:migrate
npm run db:role              # sekali saja, untuk password role app_runtime
npm run db:seed
```

Latih model data contoh. Perintah ini memerlukan server di port 3100:

```bash
npm run build
npm run start -- -p 3100

# di terminal lain
npm run db:train-demo
```

Setelah itu hentikan server tersebut, lalu jalankan mode development:

```bash
npm run dev
```

## Pengujian

```bash
npm run verify             # lint, typecheck, unit test, pemeriksaan data
npm run build
npm run test:integration   # perlu server di port 3100
npm run test:e2e           # Playwright, setelah build
npm run bundle:check       # memastikan tidak ada secret di bundle browser
```

> **Perhatian:** tes integrasi dan end-to-end menulis data uji berawalan `test-` ke database di `.env.local`. Jangan arahkan ke database yang dipakai situs publik.

## Keterbatasan

- Perkiraan berbasis data penelitian, bukan dasar keputusan panen atau usaha.
- Sampelnya kecil (26 petani, satu desa) dan belum diuji pada kebun atau daerah lain. Tidak ada data uji terpisah, jadi evaluasi memakai LOOCV.
- Satuan luas dan periode produksi di sumber belum sepenuhnya konsisten. Angka dipakai apa adanya tanpa konversi.
- Varietas, perawatan, pupuk, dan curah hujan tidak ikut dihitung.
- Koefisien umur yang negatif hanyalah pola pada data ini, bukan bukti sebab-akibat.
- Garis lurus bisa menghasilkan angka negatif untuk kebun yang sangat kecil.
- Impor CSV memerlukan nama kolom sesuai templat.

## Kredit

- Data: Alghifari (2026), [repository Universitas Muhammadiyah Aceh](https://repository.unmuha.ac.id/id/eprint/3340/).
- Foto kelapa: [Pexels](https://www.pexels.com/).

## Penulis

**Mohammad Haykhal Nasution**
NIM 230170166 · Rekayasa Perangkat Lunak
