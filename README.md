# CocoPredict

Aplikasi pembelajaran untuk memprediksi produksi kelapa dari umur pohon dan luas lahan dengan regresi linear berganda (OLS). Mini project RPL, Mohammad Haykhal Nasution (230170166). Data demo bersifat **provisional**. Baca `AGENTS.md` dan `docs/` sebelum mengubah apa pun.

Status EXEC-03. Studio Model di `/app/models` memuat versi, evaluasi LOOCV dan diagnostik. Dataset demo Aceh bersifat provisional.

## Prasyarat

- Node.js >= 22.12, npm
- Satu project Supabase **dev** (bukan produksi) dengan signup publik dimatikan dan satu pengguna admin

## Setup

```bash
npm install
cp .env.example .env.local      # isi nilai; .env.local tidak pernah di-commit
npm run db:migrate              # session pooler (5432), role postgres
npm run db:role                 # sekali: set password role app_runtime dan perbarui DATABASE_URL
npm run dev
```

`DATABASE_URL` (runtime) harus memakai role `app_runtime` lewat **transaction pooler** (port 6543). `MIGRATION_DATABASE_URL` memakai session pooler (port 5432) dan hanya untuk lokal.

## Script

| Perintah | Fungsi |
|---|---|
| `npm run lint` / `typecheck` / `test` | ESLint, `tsc --noEmit`, Vitest (unit, tanpa DB) |
| `npm run data:verify` | SHA-256 seed vs manifest, header, 26 baris, kecocokan ID dengan referensi pilot |
| `npm run db:migrate` | Terapkan `db/migrations/*.sql` (idempoten, tercatat di `app.schema_migrations`) |
| `npm run db:role` | Buat password acak untuk `app_runtime`, tulis ke `.env.local` (`--rotate` untuk ganti) |
| `npm run db:seed` | Memverifikasi checksum dan memuat seed demo secara idempoten |
| `npm run db:train-demo` | Dengan server lokal di `http://localhost:3100`, latih dan aktifkan demo DEV melalui sesi admin (`TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`). Jika revisi ini sudah aktif, baca hasilnya. |
| `npm run test:integration` | Vitest terhadap DB dev. Bagian HTTP butuh `npm run build` dan `npx next start -p 3100` yang sedang berjalan |
| `npm run test:e2e` | Playwright (memakai hasil `npm run build`) |
| `npm run bundle:check` | Cari secret di `.next/static` setelah build |
| `npm run verify` | lint + typecheck + test + data:verify |

## Catatan keamanan

- Schema `app` privat: tidak ada grant untuk `anon`, `authenticated`, `service_role`, dan PUBLIC, dan tidak ada di exposed schemas Data API.
- Setiap service yang mengubah data memanggil `requireAdmin()` (Supabase `getUser()` + `ADMIN_USER_IDS`) sebagai pernyataan pertama.
- Migrasi baru yang membuat tabel atau fungsi harus mengulang blok `REVOKE` dari `0003_privileges_and_rls.sql`.
- Jangan commit `.env.local`, jangan taruh foto di `public/`, jangan deploy sebelum owner menyetujui data dan foto.
