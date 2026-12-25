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

Tes integrasi dan Playwright memakai database development, akun admin (`TEST_ADMIN_*`), dan akun biasa (`TEST_USER_*`). Data uji berawalan `test-` dan dihapus setelah tes. Jangan jalankan tes terhadap database production.

## Deploy (Vercel dan Supabase production)

Data demo masih provisional. Pastikan izin publikasinya sudah ada sebelum situs dibuka untuk umum.

1. **Supabase.** Buat project baru, terpisah dari development, di region Southeast Asia (`ap-southeast-1`). Di pengaturan Authentication, matikan pendaftaran pengguna baru, lalu tambahkan satu pengguna admin dengan kata sandi kuat. Jangan menambahkan skema `app` ke daftar skema Data API.
2. **Berkas environment lokal.** Buat `.env.prod` (diabaikan Git) berisi `DATABASE_URL` (transaction pooler, port 6543) dan `MIGRATION_DATABASE_URL` (session pooler, port 5432) dari dashboard. Jangan menamainya `.env.production`, karena Next.js akan memuatnya saat build lokal.
3. **Database.** Jalankan berurutan:

   ```bash
   npx tsx --env-file=.env.prod scripts/migrate.ts
   npx tsx --env-file=.env.prod scripts/provision-runtime-role.ts --write=.env.prod
   npx tsx --env-file=.env.prod scripts/seed.ts
   ```

4. **Vercel.** Impor repository, set Function Region ke Singapore (`sin1`), dan isi environment variable di bawah. Lalu deploy.

   | Variabel                               | Isi                                                           |
   | -------------------------------------- | ------------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`             | URL project production                                        |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key project production                            |
   | `DATABASE_URL`                         | nilai dari `.env.prod` setelah langkah 3 (role `app_runtime`) |
   | `ADMIN_USER_IDS`                       | UUID pengguna admin                                           |

   `MIGRATION_DATABASE_URL` dan `TEST_*` tidak dipasang di Vercel.

5. **Model.** Masuk sebagai admin di situs production, buka halaman Model, tekan **Latih model**, periksa hasilnya, lalu **Pakai versi ini**.
6. **Periksa.** Umur 20 tahun dan luas 0,03 ha harus menghasilkan sekitar 3.291,3 kg/tahun.

Migrasi selalu dijalankan sebelum deploy kode yang membutuhkannya.

## Pembatasan permintaan

Batas dihitung per alamat IP (disimpan sebagai hash) di tabel `app.rate_limits`.

| Kelompok                       | Batas           |
| ------------------------------ | --------------- |
| Prediksi (`POST /api/predict`) | 30 per menit    |
| Login gagal                    | 10 per 15 menit |
| Baca API                       | 240 per menit   |
| Ekspor CSV                     | 20 per menit    |
| Latih model                    | 20 per menit    |

Orang yang berbagi satu jaringan (misalnya Wi-Fi kampus) juga berbagi batas. Halaman yang dirender server tidak dibatasi. Di luar Vercel, header alamat IP bisa dipalsukan oleh klien.

## Troubleshooting

| Gejala                                                           | Penyebab dan tindakan                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| "Database sedang tidak terjangkau" atau "Data tidak bisa dimuat" | Project Supabase paket Free mungkin ter-pause: buka dashboard lalu pulihkan. Kalau tidak, periksa `DATABASE_URL` (host pooler, port 6543). |
| Semua API membalas 500 setelah update                            | Ada migrasi yang belum dijalankan, misalnya `0005_rate_limits.sql`.                                                                        |
| Login: "Akun ini tidak memiliki akses admin"                     | UUID pengguna belum ada di `ADMIN_USER_IDS`. Setelah diubah, deploy ulang.                                                                 |
| Login: "Terlalu banyak permintaan"                               | Tunggu 15 menit, atau pakai jaringan lain.                                                                                                 |
| "Permintaan ditolak: asal permintaan tidak valid"                | Situs dibuka lewat alamat yang berbeda dari host server, misalnya di belakang proxy. Set `NEXT_PUBLIC_SITE_URL` ke alamat publik.          |
| Console: pelanggaran Content Security Policy                     | Aset dari domain lain tidak diizinkan. Aturannya ada di `src/server/http/csp.ts`.                                                          |
| `db:migrate`: "already applied with a different checksum"        | Berkas migrasi lama diubah. Kembalikan, lalu buat berkas migrasi baru.                                                                     |
| `npm run test:integration`: "No server at http://localhost:3100" | Jalankan `npm run build` lalu `npm run start -- -p 3100` di terminal lain.                                                                 |

## Sumber data

Data demo berisi 26 observasi petani di Aceh dengan identitas disamarkan, diambil dari skripsi Alghifari (2026), Lampiran 2, di [repository Universitas Muhammadiyah Aceh](https://repository.unmuha.ac.id/id/eprint/3340/).

Data ini berstatus **provisional**. Skala satuan luas lahan dan definisi produksi belum bisa dipastikan, sehingga hasilnya hanya untuk demonstrasi dan tidak bisa dijadikan acuan agronomi. Rincian pembersihan data ada di folder `data/`.

## Kredit foto

Foto: [Pexels](https://www.pexels.com/).

## Pemilik

Mohammad Haykhal Nasution (NIM 230170166)
