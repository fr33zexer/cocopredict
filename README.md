# CocoPredict

Aplikasi web untuk memperkirakan produksi kelapa (_Cocos nucifera_) dari umur pohon dan luas lahan dengan regresi linear berganda (OLS). Dibuat sebagai mini project mata kuliah Rekayasa Perangkat Lunak (RPL).

## Fitur

- Beranda dengan bar prediksi, lalu halaman Prediksi untuk membandingkan sampai tiga skenario.
- Halaman data: tabel baris data, statistik ringkas, diagram sebar, dan ekspor CSV.
- Pengelolaan dataset oleh admin: buat dataset, tambah dan ubah observasi, impor CSV dengan pratinjau, arsip, dan riwayat perubahan.
- Halaman model: pelatihan regresi linear berganda, evaluasi leave-one-out (LOOCV), perbandingan dengan dua model pembanding, diagnostik, dan versi model.
- Halaman metodologi: penjelasan sumber data dan cara hitung.
- Login admin. Tamu bisa melihat data demo, hasil modelnya, dan menghitung perkiraan.
- Riwayat prediksi yang disimpan admin.

## Teknologi

- Next.js 16, React 19, TypeScript
- Tailwind CSS 4
- Supabase (PostgreSQL dan Auth), postgres.js, Zod
- Vitest dan Playwright

## Cara menjalankan

Yang dibutuhkan:

- Node.js 22.12 atau lebih baru dan npm
- Satu project Supabase untuk development, dengan pendaftaran publik dimatikan dan satu pengguna admin

Pasang dependensi dan siapkan environment:

```bash
npm install
cp .env.example .env.local
```

Isi `.env.local` sesuai komentar di dalamnya. Berkas ini tidak ikut di-commit.

Siapkan database:

```bash
npm run db:migrate
npm run db:role      # sekali saja, mengisi password role app_runtime di .env.local
npm run db:seed
```

Latih model data demo. Perintah ini membutuhkan server lokal di port 3100:

```bash
npm run build
npm run start -- -p 3100

# di terminal lain
npm run db:train-demo
```

Jalankan mode development:

```bash
npm run dev
```

## Pengujian

```bash
npm run verify             # lint, typecheck, unit test, dan pemeriksaan data
npm run build
npm run test:integration   # butuh database development dan server di port 3100
npm run test:e2e           # Playwright, jalankan setelah build
npm run bundle:check       # memastikan tidak ada secret di bundle browser
```

## Sumber data

Data demo berisi 26 observasi petani di Aceh dengan identitas disamarkan, diambil dari skripsi Alghifari (2026), Lampiran 2, di [repository Universitas Muhammadiyah Aceh](https://repository.unmuha.ac.id/id/eprint/3340/).

Data ini berstatus **provisional**. Skala satuan luas lahan dan definisi produksi belum bisa dipastikan, sehingga hasilnya hanya untuk demonstrasi dan tidak bisa dijadikan acuan agronomi. Rincian pembersihan data ada di folder `data/`.

## Kredit foto

Foto: [Pexels](https://www.pexels.com/).

## Pemilik

Mohammad Haykhal Nasution (NIM 230170166)
