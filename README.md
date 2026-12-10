# 2M Sembako — Pemesanan Online dan Kurir Mandiri

Aplikasi pemesanan sembako online untuk toko 2M dengan pengiriman oleh kurir mandiri, dengan banyak cabang.

## Masalah dan pengguna

- **Masalah:** pelanggan UMKM dan rumah tangga sulit memesan sembako secara online dengan alamat yang jelas, sementara toko belum punya sistem untuk mengatur kurir sendiri, mencatat pengiriman, dan menarik saldo.
- **Pengguna:**
  - *Pelanggan*: memesan, membayar, dan melacak pesanan (`apps/customer-web`).
  - *Kurir*: menerima dan memproses pengiriman, mencatat saldo dan penarikan (`apps/courier-pwa`).
  - *Admin cabang / super admin*: mengelola katalog, kurir, dan pesanan (`apps/admin-web`).
- **Mode demo:** pembayaran berjalan dalam mode simulasi (`PAYMENT_PROVIDER=mock`). Order hasil simulasi ditandai `is_demo_payment`.

## Asisten chatbot dan model (placeholder)

Bagian ini diisi sepanjang pengerjaan. Isi final ditulis di WP-60.

- **Masalah yang diselesaikan model:** mengenali maksud pesan pelanggan (6 kelas: `cek_pesanan`, `tanya_ongkir`, `tanya_produk`, `info_umum`, `komplain`, `di_luar_konteks`) supaya asisten bisa mengarahkan pertanyaan ke jawaban yang tepat dan menolak yang di luar layanan.
- **Data:** *(belum diisi; lihat `docs/SOURCES.md` dan `data-science/data_dictionary.md`)*
- **Perbandingan model:** lihat di bawah.
- **Contoh request dan response:** *(belum diisi)*

### Perbandingan model intent

Data `intent_v1.csv` (sintetis): 339 baris train, 154 baris `test_beku`. Semua kandidat memakai split dan preprocessing yang sama. Presisi, recall, dan matriks konfusi per kelas ada di [`services/ml-api/eval/intent_report.md`](services/ml-api/eval/intent_report.md).

| Kandidat | Model | CV macro-F1 (train) | Test macro-F1 | Test akurasi |
|---|---|---|---|---|
| **A (dipilih)** | TF-IDF karakter (2-5) + Logistic Regression | 0,809 ± 0,024 | 0,800 | 0,799 |
| B | TF-IDF kata (1-2) + LinearSVC | 0,793 ± 0,039 | 0,767 | 0,766 |
| C | Embedding `nomic-embed-text` + Logistic Regression | 0,583 ± 0,032 | 0,617 | 0,630 |

**Alasan memilih A:**

- Model dipilih dari cross-validation pada data train saja; `test_beku` hanya untuk melaporkan. Selisih A dan B kecil (0,016, masih dalam sebaran antar lipatan), jadi A tidak terbukti jauh lebih baik.
- N-gram karakter lebih tahan terhadap typo dan singkatan di chat.
- Logistic Regression langsung memberi probabilitas untuk bidang `confidence`; LinearSVC perlu dikalibrasi dulu.
- Ringan, tanpa layanan tambahan saat deploy (muat di Render free).

**Keterbatasan:** data sintetis, jadi angka di pesan pelanggan asli bisa lebih rendah. Kelas terlemah `info_umum` (F1 0,57), sering tertukar dengan `tanya_ongkir` dan `cek_pesanan`, dan sebagian `di_luar_konteks` terbaca sebagai `info_umum`. Kandidat C memakai model embedding yang tidak dilatih khusus Bahasa Indonesia, jadi hasilnya tidak mewakili embedding multilingual. Upaya perbaikannya ada di bagian berikut.

### Keseimbangan kelas, tuning, dan augmentasi

Laporan lengkap: [`services/ml-api/eval/tuning_report.md`](services/ml-api/eval/tuning_report.md), dibuat ulang dengan `python -m eval.tune_intent` dari `services/ml-api`.

**Keseimbangan kelas.** Enam kelas hampir sama besar: 54–58 baris per kelas di train dan 25–26 di `test_beku` (terbesar 1,07 kali terkecil). `class_weight="balanced"` tetap diuji dan sendirian tidak membantu (selisih macro-F1 −0,002), jadi tidak perlu penanganan khusus.

**Tuning dan augmentasi.** GridSearchCV mencoba 72 pengaturan (n-gram, fitur kata, `C`, `class_weight`, salinan data berisi typo dan singkatan) pada train saja, 5 lipatan per `group_id` × 3 acakan. Teks typo adalah data validasi yang sekitar 30% kata panjangnya sengaja dirusak.

| Perubahan | CV macro-F1 | Selisih | CV macro-F1 teks typo |
|---|---|---|---|
| Model sekarang | 0,806 | – | 0,775 |
| `class_weight=balanced` saja | 0,804 | −0,002 | 0,771 |
| Augmentasi typo saja | 0,807 | +0,000 | 0,784 |
| `C` terbaik saja | 0,814 | +0,008 | 0,771 |
| Fitur kata saja | 0,813 | +0,007 | 0,785 |
| **Terbaik dari grid** (karakter 2-4 + kata 1-2, `C=10`, `balanced`) | 0,822 | +0,015 | 0,785 |

**Hasil di `test_beku`** (tidak ikut memilih pengaturan):

| Metrik | Sebelum | Sesudah |
|---|---|---|
| Macro-F1 | 0,800 | 0,828 |
| Akurasi | 0,799 | 0,825 |
| F1 `info_umum` (kelas terlemah) | 0,566 | 0,643 |
| Macro-F1 teks typo | 0,784 | 0,779 |

Kenaikannya kecil: dari 154 pesan, 7 yang salah menjadi benar dan 3 yang benar menjadi salah, jadi belum bisa dibedakan dari kebetulan. Augmentasi typo hanya sedikit membantu teks typo dan tidak menaikkan skor teks biasa. **Model yang melayani aplikasi belum diganti**, karena ambang router diukur pada confidence model sekarang dan harus dikalibrasi ulang bila modelnya berubah.

## URL publik

| Layanan | URL |
|---|---|
| Customer Web | https://twom-customer-web.onrender.com |
| Admin Web | https://twom-online-shopping-admin-web.onrender.com |
| Courier PWA | https://twom-online-shopping-pwa.onrender.com |
| API (web service) | https://twom-online-shopping.onrender.com |
| ml-api (internal, hanya dipanggil API dengan `X-Internal-Key`) | https://twom-ml-api.onrender.com |

Semua berjalan di Render free tier. Layanan yang lama tidak dipakai akan tidur, jadi permintaan pertama bisa butuh 30–60 detik.

## Struktur

- `apps/` — customer-web, courier-pwa, admin-web, api (Express; entrypoint `server.ts` dan `worker.ts`)
- `services/ml-api` — FastAPI (Python), layanan model internal
- `packages/` — `shared` (contracts, api-client, constants, money), `config`
- `db/` — migrasi, seed, metrics view
- `data-science/` — notebook dan data (tidak di-deploy)
- `contracts/` — OpenAPI ml-api dan changelog
- `infra/` — docker, nginx, script
- `docs/` — laporan, ADR, SOP, runbook, dan `SOURCES.md` (daftar sumber data, API, dan library)

Capacitor/Android untuk courier-pwa adalah Fase 2, belum dibuat.

## Cara menjalankan (lokal)

Frontend memanggil `/api` lewat proxy Vite, jadi API dan Postgres harus jalan lokal. Tanpa itu login akan error 500.

Prasyarat: Node 20+, pnpm, Docker Desktop (sedang berjalan).

Windows: jalankan `start.bat` (menyalin `.env`, install, Postgres dan MinIO lewat Docker, migrasi dan seed demo, lalu `pnpm dev`).

Manual:

```
cp .env.example .env
pnpm install
docker compose -f infra/docker/compose.dev.yml up -d
pnpm db:reset:demo
pnpm dev
```

- Courier PWA http://localhost:5173, Admin http://localhost:5174, Customer http://localhost:5175, API http://localhost:3000
- Login demo: password `demo1234`; email `super@2m.local` (super admin) dan `admin@2m.local` (admin cabang). Kurir dan customer memakai nomor HP di `db/seeds/demo/constants.ts` (mis. `081200000011`).
- Jangan commit `.env`. Key Xendit boleh kosong untuk dev.
- Tanpa Docker: isi `DATABASE_URL` di `.env` dengan Postgres lain (lokal atau Neon), lalu `pnpm db:reset:demo`. Upload foto bukti (MinIO) tidak berfungsi.
- Edit UI cukup di `apps/*/src`; Vite hot-reload otomatis.

## Sumber dan lisensi

Setiap dataset, API, dan library dicatat di [`docs/SOURCES.md`](docs/SOURCES.md) beserta lisensinya.

## Keterbatasan

- Data intent adalah data buatan tim (tanpa PII), belum data asli.
- Layanan gratis di Render dapat tertidur saat tidak dipakai (cold start).
