# Project Plan Capstone A26-CS213 — 2M Sembako

> Rujukan utama untuk chat berikutnya. Baca file ini dulu sebelum mengerjakan apa pun yang berkaitan dengan checklist Asah 2026.
> Dibuat 8 Nov 2026. Sumber: checklist `[Asah 2026] Checklist Tech Stack - Tech Stack - 3 LP.csv`, tiga briefing draf (FS, AE, DS, tanggal 8 Nov), board Trello "2M Sembako - Online Shopping App", dan audit repo ini.
> Cara menandai kemajuan: ubah kolom status di bagian 3 dan centang paket kerja di bagian 6. Jangan menulis ulang file ini; tambahkan catatan di bagian 9 (Log).

## 0. Cara pakai di chat berikutnya

- Sebut ID paket kerja, misalnya "kerjakan WP-12". Setiap paket di bagian 6 berisi file yang disentuh, langkah, dan kriteria selesai.
- Status "terverifikasi di repo" di dokumen ini artinya struktur dan kode **dibaca**, bukan dijalankan. Tes, build, dan deploy belum dijalankan saat audit ini dibuat.
- Aturan kerja di repo ada di `CLAUDE.md` (root). Keputusan yang masih terbuka ada di bagian 5; kalau sudah diputuskan, tulis hasilnya di bagian 5 dan 9.
- **Pekerjaan AE dipegang Hafizh** (D7, 2026-11-23). Urutan eksekusinya ada di bagian **6.0 Jalur AE Hafizh**; mulai dari sana kalau tidak ada WP yang disebut.

## 1. Ringkasan eksekutif

- Checklist punya **63 butir**: Full-Stack (FS) 22, AI Engineer (AE) 20, Data Science (DS) 21. Main Quest wajib: FS 6, AE 7, DS 7.
- **Posisi per 2026-12-10:** 60 dari 63 butir ✅, 2 🟡, 1 ❌ (bagian 3.4). Uraian FS/AE/DS di bawah adalah kondisi audit awal 8 Nov, disimpan sebagai riwayat.
  - FS: sisi pelanggan (katalog, keranjang, alamat dengan peta, checkout, bayar simulasi, status dan tracking, chat) sudah ada di kode. Trello dan briefing FS masih menulis "belum tercatat selesai".
  - AE: nol. `services/ml-api/*`, `contracts/*`, `data-science/data_dictionary.md` semuanya file 0 byte. Tidak ada kode AI sama sekali di `apps/` dan `packages/`.
  - DS: nol di repo. Analisis tarif ada di luar repo (`Draft_DS_Kurir_v2.xlsx`). `db/metrics/`, `data-science/notebooks/`, `data-science/sql/` kosong.
- Hitungan status saat audit 8 Nov (dari 63 butir): Ada 14, Sebagian 2, Belum 47. Hitungan terbaru ada di bagian 3.4.
- Jalur kritis capstone: **kontrak API + format dataset (WP-02) → service FastAPI online (WP-10) → model terlatih + perbandingan (WP-11, WP-12) → chatbot RAG lewat backend (WP-14, WP-15)**. Deploy publik (WP-20) harus dipastikan lebih dulu karena service Python butuh tempat hidup.
- Rekomendasi inti (alasan di bagian 5): satu service FastAPI, satu fitur utama (**asisten chatbot FAQ dengan klasifikasi intent + RAG**) yang menutup sebagian besar butir AE, dan model prediksi ETA sebagai pekerjaan bersama DS di Side Quest.

## 2. Konteks proyek

- Produk: pemesanan sembako online dan kurir mandiri 2M, multi-cabang. Tiga aplikasi web (`customer-web`, `courier-pwa`, `admin-web`), satu API Express, Postgres, Redis, penyimpanan objek untuk foto bukti.
- Tim (dari briefing): FS Alga Firmansyah dan Zoelkiflie Ahmadhani; AE Mohammad Hafizh Ayatillah (juga Project Lead) dan Naufal Muyassar (di Trello tertulis "Noval Muyasar", samakan ejaan); DS Dian Anggun Sari dan Ida Masruroh.
- Remote GitHub: `Naufal-Muyassar/2m-online-shopping`. Git user lokal: `hafizhayatillah-bit`.
- Mode demo: pembayaran **simulasi** (`PAYMENT_PROVIDER=mock`, `DEMO_MODE=true`) adalah jalur resmi. Midtrans Snap sandbox tersedia lewat `PAYMENT_PROVIDER=midtrans` (`docs/runbook/midtrans-sandbox.md`), menggantikan adapter Xendit. Order hasil simulasi ditandai `orders.is_demo_payment`.
- Bahasa UI dan pesan error untuk pengguna: Indonesia.
- Catatan Trello yang harus ikut saat update berikutnya: pay kurir untuk order **FAILED** ikut dikreditkan ke saldo (`courier_pay_final = round(courier_wage × failed_pay_fraction)`), selain DELIVERED.

## 3. Matriks checklist: Trello vs repo

Legenda: ✅ ada, 🟡 sebagian, ❌ belum, ❓ perlu verifikasi. Kolom **Trello** diambil dari tiga briefing dan kartu "Checklist Tech Stack". Kolom **Repo** dari audit kode. Tanda ⬆ berarti repo lebih maju daripada Trello (Trello perlu dikoreksi).

### 3.1 Full-Stack (Alga, Zoel)

| ID | Butir | Trello | Repo | Bukti / catatan | WP |
|---|---|---|---|---|---|
| FS-M1 | Satu masalah UMKM yang jelas | ✅ | ✅ | Pesan online + kurir mandiri; masalah dan pengguna ditulis di `README.md` | WP-03 |
| FS-M2 | Minimal 2 fitur utama | ✅ | ✅ | `apps/customer-web/src/features/{catalog,cart,checkout,address,orders,chat}`, `courier-pwa`, `admin-web` | – |
| FS-M3 | Hasil sesuai aksi pengguna | ✅ | ✅ | Test API di `apps/api/test/integration/*` (customer-order, order-tracking, mock-payments, dst.) dan `demo:smoke`. `demo:smoke` 19 langkah lulus di stack lokal (`docs/reports/baseline-2026-11-08.md`); belum ada laporan untuk versi terbaru | WP-21 |
| FS-M4 | Tanda berhasil / gagal / diproses | 🟡 | 🟡 | Toast di 3 app, `States.tsx`, penanda loading di 27 berkas. Belum diaudit konsistensinya | WP-22 |
| FS-M5 | Mudah dipakai UMKM, ada panduan | ❌ | ✅ | `/bantuan` di customer-web, admin-web, dan courier-pwa (tombol di header), onboarding pertama kali yang bisa ditutup; belum di-deploy dan belum dicoba pengguna UMKM | WP-23 |
| FS-M6 | Dapat diakses publik, termasuk ponsel | 🟡 | ✅ | Dicek 2026-12-10: API `/health` 200 dan tiga situs di README menjawab 200 (API bangun dari tidur ±38 dtk). Alur demo dari ponsel di URL publik belum dicatat | WP-20 |
| FS-A1 | FE dan BE terpisah, terhubung lewat network call | ✅ | ✅ | Monorepo `apps/api` + 3 frontend, proxy `/api` | – |
| FS-A2 | Front-end memakai bundler | ✅ | ✅ | Vite di semua frontend | – |
| FS-A3 | Express + URL `/api/v1/resource` | ✅ | ✅ | Semua router di bawah `/api/v1` (`apps/api/src/app.ts`) | – |
| FS-A4 | CSS framework + komponen UI modern | ✅ | ✅ | Tailwind + `class-variance-authority` + `components.json` gaya shadcn, komponen sendiri; tidak ada paket Radix | – |
| FS-A5 | Networking memakai Axios | ✅ | ✅ | `axios` di 4 paket; `packages/shared/src/api-client` | – |
| FS-I1 | Data persisten | ✅ | ✅ | Postgres, 28 tabel (`CREATE TABLE`) di `db/migrations/*` | – |
| FS-I2 | Layanan Gen AI diakses lewat backend | ✅ | ✅ | `ai-gateway` memanggil ml-api dengan `X-Internal-Key`; keduanya online, `/health` ml-api melaporkan `llm: up` (2026-12-10) | WP-15 |
| FS-I3 | Hasil DS tampil di fitur relevan | ✅ | ✅ | Prediksi ETA di halaman lacak pelanggan dan jawaban asisten, sentimen di tab admin "Ulasan"; kodenya ada di situs yang ter-deploy. Embed dasbor dicatat di DS-D5 | WP-45, WP-52 |
| FS-I4 | Riwayat hasil Gen AI di database | ✅ | ✅ | Tabel `llm_usage` (migrasi 017) dan `GET /api/v1/assistant/history`; rute sudah online | WP-15 |
| FS-K1 | Backend memvalidasi data dengan schema validation | ✅ | ✅ | Memakai **zod** (kontrak di `packages/shared/src/contracts`), setara Joi. Catat di README. Belum dicek apakah semua route tervalidasi | WP-46 |
| FS-K2 | Kegagalan aplikasi dan layanan AI/DS ditangani dengan pesan jelas | ✅ | ✅ | Error dipetakan ke Bahasa Indonesia di `lib/api.ts` tiap app; asisten diuji dengan ml-api mati, timeout, dan kuota habis (WP-16); tanpa prediksi ETA, lacak kembali ke hitungan jarak. Saklar demo `AI_CHAOS` belum dibuat | WP-16, WP-43 |
| FS-U1 | Mockup dibuat sebelum pengembangan | ❌ | ❌ | Tidak ada berkas mockup. Ada `docs/DESIGN_SYSTEM.md` (42 KB) yang bisa jadi dasar penjelasan | WP-46 |
| FS-U2 | Responsif dengan keputusan desain jelas | ✅ | ✅ | Redesign + `DESIGN_SYSTEM.md` (token warna, kolom 30rem, admin lebar) | WP-46 (dokumentasi) |
| FS-C1 | Riwayat kode dengan Git/GitHub | ✅ | ✅ | Riwayat commit dan PR di GitHub (PR #52 terakhir di-merge 8 Des) | – |
| FS-C2 | Kontrak API/format data disepakati dengan AE dan DS | ✅ | ✅ | `contracts/ml-api.openapi.json` v0.2.0 + `data-science/data_dictionary.md` v0.2, disetujui Hafizh, Alga, Ida 2026-11-26 | WP-02 |
| FS-C3 | Deploy ke layanan free tier | 🟡 | ✅ | Render + Supabase, URL di README. `docs/runbook/deploy.md` masih menjelaskan VPS, langkah Render belum ditulis | WP-20 |

### 3.2 AI Engineer (Hafizh, Naufal)

Status per 2026-12-10, dicocokkan dengan kode, laporan evaluasi, dan layanan online. Trello disamakan pada tanggal yang sama.

| ID | Butir | Status | Paket |
|---|---|---|---|
| AE-M1 | README menjelaskan masalah yang diselesaikan model | ✅ | WP-03; data, alur, dan contoh request/response di README diisi 2026-12-10 |
| AE-M2 | Model AI disesuaikan dengan data dari tim DS | ✅ | WP-11, WP-12 (`intent_v1.csv`, gabungan DS + AE) |
| AE-M3 | Preprocessing sebelum dipakai model | ✅ | WP-11 (`services/ml-api/app/preprocess.py`) |
| AE-M4 | Sumber API/dataset/library dicantumkan di README | ✅ | WP-03: daftar sumber ditulis langsung di `README.md` (2026-12-10), lengkapnya di `docs/SOURCES.md` |
| AE-M5 | Fitur generatif dengan API model proprietary | ✅ | WP-14, WP-15, WP-16: asisten FAQ memakai Gemini; diuji dari laptop 2026-12-10, FAQ benar 37/37. Konfigurasi Gemini ter-deploy di Render. Checklist asli tidak meminta bukti di URL publik; satu tanya-jawab di sana tetap dicek sebelum demo (WP-62) |
| AE-M6 | Bandingkan ≥2 model/konfigurasi, tabel + alasan di README | ✅ | WP-12 (README, `services/ml-api/eval/intent_report.md`) |
| AE-M7 | REST API FastAPI/Flask online, diakses backend | ✅ | WP-10, WP-13 |
| AE-P1 | Cek dan tangani ketidakseimbangan kelas | ✅ | WP-42: kelas seimbang (train 54–58, test 25–26 per kelas); `class_weight` diuji, tidak membantu; ditulis di `README.md` |
| AE-P2 | Peningkatan kinerja (augmentasi / tuning) + pengaruhnya | ✅ | WP-42: GridSearchCV + augmentasi typo, test macro-F1 0,800 → 0,828 (`eval/tuning_report.md`); model yang dilayani belum diganti |
| AE-P3 | Uji pada data uji tersisih, metrik sesuai, hasil di README | ✅ | WP-12: `test_beku` 154 baris, macro-F1 0,800, tabel di README |
| AE-P4 | Model tambahan (mis. sentimen) | ✅ | WP-52: model sentimen di ml-api (`eval/sentiment_report.md`, data sintetis), ulasan pelanggan dan ringkasan admin |
| AE-G1 | RAG: generation + embedding + vector DB | ✅ | WP-14: `qwen2.5:14b` + `bge-m3` + FAISS lewat Ollama, aktif di pengembangan lokal (`services/ml-api/eval/retrieval_report.md`). Deploy: `gemini-3.5-flash-lite` + `gemini-embedding-001`, ambang dikalibrasi ulang 2026-12-10 untuk knowledge `d29f3aee92d4` |
| AE-G2 | Klasifikasi intent ≥4 kelas, dipakai untuk routing | ✅ | WP-12 (6 kelas) dan router di `ai-gateway` (`/gas 3`–`/gas 10`); akurasi routing 0,872 pada golden set sintetis yang belum ditinjau tim |
| AE-G3 | Prompt terstruktur (template, few-shot) | ✅ | WP-14 (`prompts/faq-v1.md`, template + 3 contoh; golden set 23/25) |
| AE-G4 | Tolak pertanyaan di luar konteks, uji ≥10 pertanyaan | ✅ | WP-41: `oos.jsonl` 12/12 ditolak, dengan Ollama maupun Gemini (`eval/retrieval_report.md`); hasilnya ditulis di `README.md` (2026-12-10) |
| AE-G5 | Catatan nilai tambah (bukan kotak centang di checklist): LLM open-source lokal sebagai generation, "selama model dapat diakses oleh tim Web" | ✅ | WP-53: `qwen2.5:14b` dibuka lewat ml-api + ngrok 2026-12-10 dan dipanggil dari customer-web live saat meeting tim (bagian 9). Dibuka hanya saat dibutuhkan; caranya di `services/ml-api/README.md` |
| AE-S1 | Kontrak API disepakati dengan FS sebelum coding | ✅ | WP-02 |
| AE-S2 | Tangani input tidak valid dan kegagalan/kuota AI | ✅ | WP-14a, WP-14b (input tidak valid, kegagalan dan kuota LLM; pytest); WP-43: `AI_CHAOS` untuk mendemokan fallback, dicek di customer-web lokal |
| AE-S3 | Integrasi ke kanal UMKM (Telegram/WhatsApp) | ✅ | WP-40: [@asisten_2m_sembako_bot](https://t.me/asisten_2m_sembako_bot) menjawab dari API publik (2026-12-10, bagian 9) |
| AE-S4 | Dokumentasi API yang bisa dicoba (Swagger/OpenAPI) | ✅ | WP-10, WP-43: `/docs` online dan memuat semua endpoint kontrak; tautan dan contoh di `README.md`. Versi aplikasi disamakan dengan kontrak (0.3.0) dan dijaga tes; yang online juga 0.3.0 |

### 3.3 Data Science (Ida, Dian)

Status per 2026-12-10. Paket DS masuk repo 5 Des (`data-science/`). Semua data order, intent, dan ulasan **sintetis**; data asli 2M belum ada. Skrip DS tidak dijalankan ulang saat pengecekan ini.

| ID | Butir | Trello | Repo | Paket |
|---|---|---|---|---|
| DS-M1 | Identifikasi masalah UMKM + peran data | ✅ | ✅ | `wrangling_dan_analisis/docs/01_…` (WP-30) |
| DS-M2 | Rumuskan pertanyaan bisnis | ✅ | ✅ | 5 pertanyaan bisnis, `wrangling_dan_analisis/docs/01_…` (WP-30) |
| DS-M3 | Seluruh tahap data wrangling | ✅ | ✅ | `wrangling_dan_analisis/run_all.py`, `src/`, notebook (WP-31) |
| DS-M4 | Olah dan analisis, jelaskan proses + hasil | ✅ | ✅ | `wrangling_dan_analisis/docs/02_…` (WP-32) |
| DS-M5 | Sajikan temuan dan rekomendasi | ✅ | ✅ | `wrangling_dan_analisis/docs/02_…`, `output/grafik/` (WP-32) |
| DS-M6 | Data/hasil bisa dipakai anggota tim lain + cara pakai | ✅ | ✅ | `wrangling_dan_analisis/data/clean/`, `docs/03_…` (WP-31) |
| DS-M7 | Periksa ketepatan data dan hasil | ✅ | ✅ | `wrangling_dan_analisis/docs/04_…`: 28 PASS, 0 FAIL, 3 temuan (WP-33) |
| DS-D1 | Dasbor interaktif (Streamlit atau lain) | ✅ | ✅ | https://dasbor-2m-sembako.streamlit.app, dibuka 2026-12-10; tertidur bila lama tidak dikunjungi (WP-44) |
| DS-D2 | Indikator bisnis + filter relevan | ✅ | ✅ | 6 indikator; filter cabang, periode, kategori, SKU (WP-44) |
| DS-D3 | Pembaruan data lewat upload / koneksi | ✅ | ✅ | Unggah CSV atau `DASH_ORDER_CSV` (WP-44); unggahan tidak dicoba di versi online |
| DS-D4 | Prioritaskan data primer, dummy/publik jika kurang | ✅ | ✅ | Data asli belum ada, dipakai data dummy berlabel (WP-31) |
| DS-D5 | Dasbor terintegrasi ke web app | 🟡 | 🟡 | WP-44: `dashboard/embed/DashboardEmbed.tsx` siap, belum dipasang di admin-web (`metrics-embed/` masih `.gitkeep`) |
| DS-L1 | Sepakati kebutuhan/format data dengan tim Gen AI | ✅ | ✅ | WP-02 |
| DS-L2 | Pelabelan, transformasi, feature engineering | ✅ | ✅ | WP-11, WP-45 |
| DS-L3 | Kamus data | ✅ | ✅ | `data_dictionary.md`, `kamus_data.csv`, `kamus_data_model.csv` (WP-31) |
| DS-L4 | Split train/test + cegah kebocoran | ✅ | ✅ | WP-11, WP-45 |
| DS-P1 | Model klasifikasi/regresi/forecasting sesuai fitur | ✅ | ✅ | WP-45 |
| DS-P2 | Feature engineering + pengaruhnya | ✅ | ✅ | WP-45 |
| DS-P3 | Uji pada data yang tidak dipakai training | ✅ | ✅ | WP-45 |
| DS-P4 | Bandingkan hasil >1 model + keterbatasan | ✅ | ✅ | WP-45 |
| DS-P5 | Integrasi prediksi ke web app | ✅ | ✅ | WP-45: lacak pelanggan dan jawaban asisten, kodenya sudah ter-deploy (prediksi dilihat di stack lokal); tampilan di admin belum |

### 3.4 Hitungan status (repo, bukan Trello)

Per 2026-12-10. Urutan kolom: ✅ / 🟡 / ❓ / ❌.

| LP | Main Quest | Side Quest | Total |
|---|---|---|---|
| FS | 5 / 1 / 0 / 0 (6) | 15 / 0 / 0 / 1 (16) | 20 / 1 / 0 / 1 (22) |
| AE | 7 / 0 / 0 / 0 (7) | 13 / 0 / 0 / 0 (13) | 20 / 0 / 0 / 0 (20) |
| DS | 7 / 0 / 0 / 0 (7) | 13 / 1 / 0 / 0 (14) | 20 / 1 / 0 / 0 (21) |
| **Semua** | | | **60 / 2 / 0 / 1 (63)** |

Hitung ulang dari tabel per butir (3.1–3.3) setiap kali status berubah.

## 4. Koreksi untuk briefing dan Trello

Briefing menyatakan "status diambil dari Trello, bukan dari repo". Hasil audit repo mengubah beberapa kesimpulan:

1. **Sisi pelanggan sudah ada.** Katalog dengan stok, keranjang, alamat dengan peta Leaflet dan validasi radius, checkout dengan rincian ongkir, bayar simulasi, status pesanan, tracking dengan peta, riwayat pesanan, dan chat. Briefing FS #1 dan kartu "Full-Stack — Deploy publik + alur pelanggan end-to-end…" perlu diperbarui.
2. **Endpoint sudah seragam `/api/v1`.** Keputusan FS #4 ("seragamkan ke /api/v1") sebenarnya sudah terjadi di kode.
3. **Validasi skema memakai zod, bukan Joi.** Checklist menulis "seperti Joi", jadi zod memenuhi syarat. Cukup didokumentasikan.
4. **Hosting.** Repo sudah punya `render.yaml` (free tier) dan workflow VPS yang dijadikan manual. Pertanyaannya bukan "pilih hosting" tetapi "apakah Render benar-benar jalan, dan apakah Redis dan S3 terpasang". Briefing FS keputusan #1 harus dibaca ulang dengan fakta ini.
5. **Metabase kemungkinan tidak muat di free tier.** Metabase self-host umumnya butuh RAM di atas 512 MB (batas Render free). Streamlit (disebut eksplisit di checklist DS) bisa di-host gratis dan di-embed lewat iframe. Usulan DS "Metabase di-embed" sebaiknya diganti kecuali ada hosting Metabase.
6. **Briefing AE benar** bahwa tidak ada service Python, tetapi kondisinya lebih kosong dari yang tersirat: bahkan `pyproject.toml`, `Dockerfile`, dan `run_eval.py` di `services/ml-api` berisi 0 byte.
7. **Pembagian kerja AE.** Hafizh tercatat sebagai Project Lead dan sebagai satu dari dua AE yang memegang 20 butir. Beban perlu dibagi eksplisit (keputusan D7). **Diputuskan 2026-11-23:** Hafizh memegang hampir seluruh paket AE (lihat D7 dan 6.0).

## 5. Keputusan: rekomendasi dan status

Setiap keputusan berisi satu rekomendasi. Ubah kolom Status saat disepakati.

| ID | Keputusan | Rekomendasi | Alasan | Status |
|---|---|---|---|---|
| D1 | Fitur generatif Main Quest (AE-M5) | **Chatbot FAQ + RAG** lebih dulu. Grocery List Parser jadi stretch (WP-50). Address Parser tetap digerbang | Satu fitur menutup AE-M5, G1–G4, S3. Grocery Parser butuh Catalog Search dan SKU matching dulu | **Dikunci 2026-11-24** (Hafizh, lead) sesuai rekomendasi |
| D2 | Model terlatih Main Quest (AE-M2) | **Klasifikasi intent teks** (≥5 kelas) sebagai model utama. **ETA pengiriman** (regresi) jadi pekerjaan DS di Side Quest yang disajikan lewat service yang sama | Intent tidak bergantung data transaksi yang belum ada, dan checklist sendiri menyarankan model Main Quest dijadikan klasifier intent. ETA dilatih dari data simulasi sehingga model hanya mempelajari rumus simulator; cocok sebagai pasangan DS, kurang kuat sebagai penopang Main Quest | **Dikunci 2026-11-24** (Hafizh, lead) sesuai rekomendasi |
| D3 | Penyedia LLM dan batas biaya | Gemini kelas Flash (free tier) di balik antarmuka provider, cap bulanan kecil, nama model dicek saat implementasi | Gratis untuk capstone, mudah diganti | **Dikunci 2026-11-24** (Hafizh, lead), dua fase. **Fase pengembangan: LLM lokal** di GPU pemilik (RTX 5060 Ti 16 GB) lewat runtime HTTP (mis. Ollama, endpoint kompatibel OpenAI), dipanggil ml-api lewat antarmuka provider yang sama. **Fase deploy: migrasi ke Gemini Flash** (Render tidak punya GPU), cap biaya Rp0 (free tier saja) + batas harian token/permintaan di `llm_usage`. Ganti provider cukup lewat env, tanpa ubah kode pemanggil |
| D4 | Embedding dan vector DB | Embedding lewat API + **FAISS (cpu)**, indeks dibangun ulang saat boot dari `services/ml-api/knowledge/` | Muat di 512 MB, tidak butuh disk persisten. Chroma boleh jika RAM cukup | **Dikunci 2026-11-24** (Hafizh, lead): FAISS cpu. Embedding mengikuti D3: **model embedding lokal** lewat runtime yang sama saat pengembangan, **embedding Gemini** saat deploy. Dimensi vektor berbeda antar-provider, jadi indeks wajib dibangun ulang saat ganti provider (sudah terjadi otomatis karena indeks dibangun saat boot); jangan simpan indeks lintas provider |
| D5 | Kanal chatbot | **Telegram** dulu, plus widget di customer-web. WhatsApp = stretch | WhatsApp butuh persetujuan template dan penerima terdaftar; Telegram gratis dan instan | **Dikunci 2026-11-24** (Hafizh, lead): Telegram + widget customer-web |
| D6 | Hosting | Render (API, ml-api, situs statis), Postgres hosted (Supabase, sudah dipakai di `.env` root), Redis hosted (mis. Upstash), penyimpanan objek S3-compatible. Dasbor DS: **Streamlit Community Cloud**. Cadangan ml-api: Hugging Face Spaces (Docker, RAM lebih besar) | Semua tersedia free tier. Cold start 30–60 dtk perlu ditulis di README | **Dikunci 2026-11-24** (Hafizh, lead) sesuai rekomendasi |
| D7 | Pembagian kerja AE | ~~Naufal: ml-api (WP-10–14, 41–43). Hafizh: gateway Node + UI + koordinasi + deploy.~~ **Hafizh memegang hampir seluruh paket AE: WP-01–03, 10–16, 20, 40–43, 60, 62, plus peran lead.** Naufal menjadi rekan AE; paket atau bagian yang dikerjakan bersama Naufal ditandai "Bersama Naufal" di paketnya setelah disepakati | Hafizh ingin menguasai seluruh alur AI engineering sebagai lead; satu pemilik mengurangi serah-terima antara Python dan Node | **Diputuskan 2026-11-23** (Hafizh, lead). Bagian bersama Naufal: menyusul |
| D8 | Tenggat capstone | Linimasa Asah 2026 (dari pemilik, 2026-11-23): MA 3 "kesiapan proyek dan kerja tim" 26 Okt – **24 Nov 2026**; MA 4 "kelulusan dan akhir program" 30 Nov – **22 Des 2026**, pukul 23.59 WIB. _Tanggal pengumpulan capstone yang pasti: isi ____________ _ | Menentukan apakah Tahap 3 dikerjakan. Dengan sisa ±4 minggu, Tahap 3 hanya bila Tahap 1–2 selesai sebelum 15 Des | **Dikunci 2026-11-24** (Hafizh, lead): tenggat kerja 22 Des 2026 23.59 WIB sampai ada tanggal pengumpulan resmi; Tahap 3 hanya bila Tahap 1–2 selesai sebelum 15 Des |
| D9 | Sumber data awal | Data **dummy berlabel** buatan tim sekarang; minta data asli 2M paralel. Setiap baris punya kolom `source` (`team_written` / `synthetic` / `real`) | DS tidak perlu menunggu izin; sesuai syarat checklist | **Dikunci 2026-11-24** (Hafizh, lead) sesuai rekomendasi |

## 6. Paket kerja

Urutan: Tahap 0 → 1 → 2 → 3 → 4. Paket dalam satu tahap yang tidak saling bergantung bisa dikerjakan paralel. Estimasi hari kerja bersifat kasar, untuk satu orang.

### 6.0 Jalur AE Hafizh (urutan eksekusi)

Dibuat 2026-11-23 setelah D7 diputuskan. Detail tiap paket tetap di bloknya masing-masing di bawah; bagian ini hanya mengatur **urutan, ketergantungan, dan target minggu**. Target minggu mengikuti linimasa D8 (MA 4 berakhir 22 Des 2026).

**Arsitektur yang dipegang (jangan dipindah tanpa mengubah kontrak):**

- Node `ai-gateway` (WP-15): autentikasi, validasi panjang (≤500 karakter), penyamaran nama/telepon/alamat/kode pesanan, kuota harian per pengguna + global **dihitung dari `llm_usage`**, timeout dan retry (hanya galat jaringan/5xx) ke ml-api, pemetaan galat `AI_*`, pencatatan `llm_usage`.
- ml-api (WP-10–14): klasifikasi intent, RAG (embedding + FAISS), template prompt berversi, gateway LLM dengan **cache, circuit breaker, dan fallback ekstraktif (kutipan FAQ)**. Hanya ml-api yang memanggil LLM.
- Redis hanya untuk batas laju per `chat_id` Telegram (WP-40), bukan untuk kuota.

**Urutan:**

| # | Paket | Bergantung pada | Target | Catatan eksekusi |
|---|---|---|---|---|
| 1 | WP-01 Kunci D1–D9 | — | 24–25 Nov | Minimal D1–D5 dan D9 dikunci; D7 sudah. Kirim ringkasan ke grup tim |
| 2 | WP-02 Kontrak v0.1 disetujui | WP-01 | 24–26 Nov | Draf sudah ada (`contracts/ml-api.openapi.json`). Tinggal persetujuan Alga dan Ida + tanggal serah-terima dataset. Pertimbangkan menambah `remaining_today` pada respons `POST /api/v1/assistant/ask` (dipakai UI "sisa kuota") |
| 3 | WP-03 README + `docs/SOURCES.md` | — | 24–27 Nov | Bisa paralel dengan #2 |
| 4 | WP-10 Kerangka ml-api online | WP-02 | 26–29 Nov | `/health` dan `/docs` terbuka di URL Render. Target RAM < 512 MB |
| 5 | WP-15 ai-gateway Node | WP-02 | 27 Nov – 3 Des | **Tidak menunggu ml-api**: tes integrasi memakai ml-api palsu. Migrasi pakai nomor berikutnya **`1761000000017_*`** (`…016` terpakai oleh ongkir bertingkat + dompet 2M, 2026-11-26). Sertakan blok SQL Supabase sesuai `CLAUDE.md` |
| 6 | WP-11 Dataset intent v1 | WP-02 | 28 Nov – 2 Des | Bersama DS untuk label/validasi; ≥40 baris per kelas, test dibekukan |
| 7 | WP-12 Latih + bandingkan model | WP-11 | 2–5 Des | Tabel perbandingan masuk README |
| 8 | WP-13 Serving `/v1/intent` | WP-10, WP-12 | 4–6 Des | Node memanggilnya dari URL online |
| 9 | WP-16 UI asisten | WP-15 | 3–8 Des | Tombol mengambang, panel, galat per kode, tombol chat admin. Ikuti aturan UI di `CLAUDE.md` (tanpa aksi teks polos) |
| 10 | WP-14 Gateway LLM + RAG | WP-10, WP-13, D3, D4 | 6–11 Des | 20 pertanyaan uji dijawab dari sumber; LLM gagal → fallback, bukan 500 |
| 11 | WP-40 Telegram | WP-15, WP-14 | 10–13 Des | Hanya intent publik; cek pesanan hanya di aplikasi |
| 12 | WP-41 Uji di luar konteks | WP-14 | 11–13 Des | ≥10 pertanyaan, semua ditolak |
| 13 | WP-43 `AI_CHAOS` + Swagger | WP-14 | 12–14 Des | Bukti fallback untuk demo |
| 14 | WP-20 Deploy + bukti publik | #4–#11 | 13–15 Des | Uji dari ponsel di URL publik |
| 15 | WP-42 Kualitas model | WP-12 | 14–17 Des | Ketidakseimbangan kelas, tuning, held-out |
| 16 | WP-60 README final, WP-62 skrip demo | semua di atas | 17–21 Des | Bekukan sebelum 22 Des 23.59 WIB |

**Di luar paket (opsional, bila waktu cukup):** pemantauan pemakaian AI untuk admin (ringkasan `llm_usage` di admin-web). Tidak ada di checklist; jangan didahulukan.

**Laporan KP (milik Hafizh, di luar repo):** setiap paket #5, #9, #11, dan #14 selesai, ambil tangkapan layar dan hasil uji untuk Bab IV 4.3 laporan (`export/Laporan KP - Hafizh - Bab I-V.docx`) dan catat pertemuan di logbook bimbingan.

### Tahap 0 — Verifikasi dan fondasi (±2 hari)

- [x] **WP-00 Verifikasi kondisi deploy (FS-M6, FS-C3)** — Owner: Hafizh/Zoel. **Selesai 2026-11-08**: API Render hidup dan `GET /health` menjawab `{"status":"ok"}` setelah redeploy pukul 04:22 UTC (dilaporkan pemilik; saya tidak mengujinya sendiri). Sebelum redeploy, instance tidak menjawab sama sekali; penyebabnya tidak pernah terlihat di log, jadi risiko "tidur / macet lalu tidak bangun" tetap ada untuk demo (lihat WP-20). Catatan lama di bawah dipertahankan sebagai riwayat. Sisa yang dipindah ke WP-20: URL tiga situs statis yang sebenarnya, tes dari ponsel, alur checkout dan upload bukti di URL publik, dan cara mencegah instance tertidur saat demo. Dugaan Redis/env yang sempat dicatat **tidak didukung log**: saat boot, worker memanggil `rebuildCounters` dan mencetak "stock counters rebuilt" dengan 30 counter, jadi Postgres dan Redis terjangkau pada deploy 7 Nov. Yang belum terbukti: checkout end-to-end di URL publik dan upload foto bukti (S3). Selesai bila: catatan "hidup / mati + penyebab" tertulis di bagian 9.
- [ ] **WP-01 Kunci keputusan D1–D9** — Owner: Hafizh (lead). Selesai bila kolom Status bagian 5 terisi dan hasilnya dikirim ke grup tim.
- [x] **WP-02 Kontrak API v0.1 dan format dataset (AE-S1, FS-C2, DS-L1)** — Owner: Hafizh + Alga + Ida. Isi `contracts/ml-api.openapi.json` (draf endpoint di bagian 8), tambah entri di `contracts/CHANGELOG.md`, tulis spesifikasi dataset intent dan ETA di `data-science/data_dictionary.md`. Selesai bila tiga LP menyetujui (catat tanggal) dan tenggat serah-terima dataset terisi.
- [x] **WP-03 README dan log sumber (AE-M1, AE-M4, FS-M1)** — Owner: Hafizh. Tulis ulang `README.md`: masalah dan pengguna, URL publik, cara menjalankan, struktur, bagian placeholder untuk model (masalah, data, perbandingan, contoh request/response). Buat `docs/SOURCES.md` untuk mencatat setiap dataset, API, dan library dengan lisensinya **sejak awal**.

### Tahap 1 — Main Quest (wajib)

**AE**

- [x] **WP-10 Kerangka `services/ml-api` (AE-M7, AE-S4)** — Owner: Hafizh. Isi `pyproject.toml`, `Dockerfile` (konteks root, sama seperti API), `app/main.py` (FastAPI), `GET /health`, `GET /docs`, pengamanan header `X-Internal-Key` dari env, pembatas ukuran input, `tests/` dengan pytest, job `ml-api` di `.github/workflows/ci.yml`. Tambahkan service ke `render.yaml`. Selesai bila `/health` dan `/docs` terbuka di URL online.
- [x] **WP-11 Dataset intent v1 dan preprocessing (AE-M2, AE-M3, DS-L2, DS-L4)** — Owner: Hafizh. Bersama DS. Berkas `data-science/datasets/intent_v1.csv` (jangan di `data-science/data/`, karena itu di-ignore git) dengan kolom `text,intent,source,split`. Kelas awal: `cek_pesanan`, `tanya_ongkir`, `tanya_produk`, `info_umum` (jam, area, pembayaran), `komplain`, `di_luar_konteks`. Minimal 40 baris per kelas (≥240), split 70/30 dengan test dibekukan, ada variasi slang dan typo. Skrip preprocessing di `services/ml-api/app/preprocess.py` (lowercase, normalisasi slang, tanpa PII) dan bisa dijalankan ulang. Selesai bila dataset, data dictionary, dan pengecekan kebocoran (tidak ada kalimat sama di train dan test) tercatat.
- [x] **WP-12 Latih dan bandingkan model (AE-M2, AE-M6, AE-G2)** — Owner: Hafizh. `services/ml-api/app/train.py` melatih dan mengevaluasi minimal: (A) TF-IDF karakter + Logistic Regression, (B) TF-IDF kata + LinearSVC, (C opsional) embedding multilingual + Logistic Regression. Metrik sama: macro-F1, akurasi, presisi/recall per kelas, matriks konfusi, pada split yang sama. Simpan artefak ke `services/ml-api/models/` (di-ignore git; latih saat `docker build` atau commit artefak kecil dengan pengecualian `.gitignore` — putuskan di PR). Tabel perbandingan dan alasan memilih model ditulis di README. Selesai bila README memuat tabel dan model terpilih.
- [x] **WP-13 Serving model (AE-M7)** — Owner: Hafizh. `POST /v1/intent` (draf di bagian 8), validasi pydantic, kode error konsisten, `model_version` di respons. Deploy online. Selesai bila backend Node berhasil memanggilnya dari URL online dan contoh request/response ada di README.
- [x] **WP-14 Gateway LLM + RAG chat (AE-M5, AE-G1, AE-G3, AE-S2)** — Owner: Hafizh. `services/ml-api/app/services/{llm,rag,chat}.py`. Gateway: timeout 3–5 dtk, maksimal 1 retry, cache respons (hash input + versi prompt + model), batas panjang input, circuit breaker, pindah ke fallback saat gagal atau kuota habis. Fallback: jawaban ekstraktif (kutipan FAQ teratas) dengan `fallback_used=true`. Basis pengetahuan: `services/ml-api/knowledge/*.md` (FAQ, jam operasional, ongkir, kebijakan; katalog bisa ditarik lewat API Node). Prompt di `services/ml-api/prompts/` dengan nomor versi, template + few-shot. Jawaban wajib bersumber dari potongan yang diambil; skor retrieval di bawah ambang → tolak. **Jangan kirim nama, telepon, atau alamat ke LLM.** Selesai bila 20 pertanyaan uji dijawab dari sumber, kegagalan LLM menghasilkan fallback (bukan 500).
- [x] **WP-15 Modul `ai-gateway` di Node (FS-I2, FS-I4)** — Owner: Hafizh. Isi `apps/api/src/modules/ai-gateway/` (ganti `README.md`): klien ke `ML_API_URL` dengan `ML_API_KEY`, timeout, retry hanya untuk galat jaringan/5xx, pemetaan error. Migrasi baru `db/migrations/1761000000017_ai.sql` (nomor diperbarui 2026-11-26; `…016` terpakai oleh ongkir bertingkat + dompet 2M) dengan tabel `llm_usage` (lihat bagian 8). Route `POST /api/v1/assistant/ask` (wajib login) dan `GET /api/v1/assistant/history`. Kontrak zod di `packages/shared/src/contracts/assistant.ts`, diekspor lewat `contracts/index.ts`. Batas harian per pengguna dan batas global dihitung dari `llm_usage`. Tes integrasi di `apps/api/test/integration/assistant.test.ts` dengan ml-api palsu. Tambahkan `ML_API_URL`, `ML_API_KEY` ke `env.ts` dan `.env.example`.
- [x] **WP-16 UI asisten di customer-web (AE-M5, FS-K2)** — Owner: Hafizh. `apps/customer-web/src/features/assistant/` (halaman atau panel dengan tombol mengambang), status mengetik/loading, pesan galat berbeda untuk: layanan mati, kuota habis, terlalu panjang, tidak ada jawaban. Saat AI tidak tersedia, tampilkan tautan ke chat admin yang sudah ada (`features/chat`). Selesai bila alur jalan di ponsel pada URL publik.

**FS**

- [ ] **WP-20 Deploy publik terverifikasi (FS-M6, FS-C3)** — Owner: Hafizh (bersama Zoel untuk situs FS). **Diperkecil 2026-11-08**: pemilik melaporkan tiga situs statis sudah pernah didemokan dan jalan, jadi yang tersisa hanya mencatat URL dan langkah deploy di README, bukti tertulis (tangkapan layar / laporan) untuk WP-21, dan ping anti-tidur opsional agar demo tidak kena cold start. Teks asli paket ini di bawah. Lanjutan WP-00. Pasang Redis hosted dan penyimpanan objek, isi env di Render, jalankan migrasi dan seed demo (`db:reset:demo` **hanya** di database demo, bukan database yang menyimpan data lain), uji tiga situs dari ponsel. Pertimbangkan ping berkala agar tidak tertidur saat demo. Tulis URL dan langkah ulang di README. Selesai bila tiga URL terbuka di ponsel dan alur 10 langkah di `docs/runbook/demo.md` lolos pada URL publik.
- [ ] **WP-21 Bukti alur pelanggan end-to-end (FS-M3)** — Jalankan `pnpm local:*` lalu `pnpm demo:smoke` di stack Docker terisolasi (lihat `CLAUDE.md`), simpan keluarannya dan beberapa tangkapan layar di `docs/reports/`. Selesai bila ada laporan uji dengan tanggal.
- [ ] **WP-22 Audit tanda berhasil/gagal/proses (FS-M4)** — Buat tabel aksi utama (login, tambah ke keranjang, checkout, bayar, terima order, ambil job, kirim bukti, catat penarikan, kirim chat) × (loading, sukses, gagal) dan rapikan yang bolong dengan komponen yang sudah ada (`toast`, `States.tsx`, `feedback.tsx`). Selesai bila tabel penuh dan tersimpan di `docs/reports/`.
- [x] **WP-23 Panduan pengguna (FS-M5)** — Halaman `/bantuan` di customer-web dan admin-web (cara pesan, bayar, lacak; cara terima, picking, kelola kurir, catat penarikan), tip singkat di courier-pwa, onboarding pertama kali yang bisa ditutup. Selesai bila terlihat dari navigasi utama.

**DS (dimiliki Ida dan Dian; struktur repo disediakan di sini)**

- [x] **WP-30 Problem statement dan pertanyaan bisnis (DS-M1, DS-M2)** — `data-science/README.md`: 1 halaman masalah, 3–5 pertanyaan (mis. di jarak berapa ongkir menutup biaya kurir, jam/cabang mana pesanan menumpuk, SKU apa paling sering dipesan, durasi antar per zona). Selesai, masuk repo 2026-12-05 di `data-science/wrangling_dan_analisis/` (5 pertanyaan bisnis).
- [x] **WP-31 Dataset dan wrangling (DS-M3, DS-M6, DS-D4, DS-L3)** — Notebook/skrip di `data-science/notebooks/` dan `data-science/sql/` yang bisa diulang (gathering, assessing, cleaning), keluaran CSV bersih di `data-science/datasets/`, kamus data di `data-science/data_dictionary.md`, README cara pakai. Label sumber data di setiap baris. Selesai, masuk repo 2026-12-05 di `data-science/wrangling_dan_analisis/` (data sintetis berlabel).
- [x] **WP-32 Analisis dan rekomendasi (DS-M4, DS-M5)** — Laporan 2–3 halaman atau visual di `docs/reports/`. Selesai, masuk repo 2026-12-05 di `data-science/wrangling_dan_analisis/` (laporan di `docs/02_…`, bukan `docs/reports/`).
- [x] **WP-33 Pengecekan ketepatan (DS-M7)** — Checklist QA: duplikat, nilai kosong, outlier, rekonsiliasi total; kaitkan dengan kartu Data Quality Guard. Selesai, masuk repo 2026-12-05 di `data-science/wrangling_dan_analisis/` (28 PASS, 0 FAIL).

### Tahap 2 — Side Quest

- [x] **WP-40 Kanal Telegram (AE-S3)** — Owner: Hafizh. Webhook `POST /api/v1/webhooks/telegram` dengan token rahasia, dipasang sebelum `express.json()` seperti webhook pembayaran bila butuh body mentah. Hanya intent publik (ongkir, produk, info umum); cek pesanan **hanya di aplikasi** karena butuh login (catat di README). Batas laju per `chat_id`. Selesai bila bot menjawab di Telegram dari URL publik.
- [x] **WP-41 Uji penolakan di luar konteks (AE-G4)** — Owner: Hafizh. `services/ml-api/eval/golden_set/oos.jsonl` ≥10 pertanyaan, dijalankan oleh `eval/run_eval.py`; hasil dicatat di README. Selesai bila semua ditolak dengan sopan.
- [x] **WP-42 Kualitas model (AE-P1, AE-P2, AE-P3)** — Owner: Hafizh. Laporkan distribusi kelas dan penanganannya (`class_weight`, augmentasi typo/slang), tuning (GridSearchCV) dengan metrik sebelum/sesudah, dan hasil di test beku. Selesai bila README memuat ketiganya.
- [x] **WP-43 Penanganan kegagalan dan Swagger (AE-S2, AE-S4, FS-K2)** — Owner: Hafizh. Saklar uji `AI_CHAOS=timeout|quota|down` di ml-api (hanya non-production) untuk mendemokan fallback; tautan Swagger di README. Selesai bila ketiga mode menghasilkan pesan yang jelas, bukan layar kosong.
- [ ] **WP-44 Dasbor (DS-D1, D2, D3, D5, FS-I3)** — Streamlit di `data-science/dashboard/` (≥4 indikator; filter cabang, periode, SKU; unggah CSV untuk memperbarui data), di-embed lewat iframe di `apps/admin-web/src/features/metrics-embed/` (yang sekarang `.gitkeep`), dengan state galat jika dasbor tidak bisa dimuat.
- [x] **WP-45 Model ETA (DS-P1–P5, DS-L2, DS-L4, FS-I3)** — **Selesai 2026-12-05 untuk halaman lacak pelanggan**; tampilan di admin belum. Teks asli: DS melatih ≥2 model pada data simulasi/pilot berlabel; AE menyajikan lewat `POST /v1/predict/eta`; FS menampilkan di `apps/api/src/modules/orders/tracking.ts` (sekarang ETA = jarak ÷ `TRACKING_AVG_SPEED_KMH`) dan di admin. Fitur kandidat: jarak rute, berat, jumlah item, jam, hari, cluster motor. Catat bahwa data bersifat simulasi sebagai keterbatasan.
- [ ] **WP-46 Mockup, verifikasi stack, dokumen desain (FS-U1, FS-U2, FS-K1, FS-A\*)** — Mockup layar utama (Figma atau gambar) di `docs/design/` dengan alasan keputusan, tabel verifikasi stack (Vite, `/api/v1`, Axios, Tailwind, zod) di README, dan audit singkat bahwa setiap route punya skema zod.

### Tahap 3 — Stretch (hanya jika tenggat D8 memungkinkan)

- [ ] **WP-50 Grocery List Parser** — Aturan dulu (pemisah baris/koma, regex jumlah+satuan), LLM hanya untuk baris sulit, keluaran JSON tervalidasi, LLM tidak boleh mengeluarkan ID SKU; butuh WP-51.
- [x] **WP-51 Catalog Search** — Postgres FTS (`simple`) + `pg_trgm` + tabel `search_synonyms`; tanpa biaya LLM. Selesai 2026-12-08 (`/gas 5`): `searchProducts` di `modules/catalog/repo.ts`.
- [x] **WP-52 Ulasan + model sentimen (AE-P4)** — Tambah rating dan komentar pada order DELIVERED, latih klasifier positif/negatif, tampilkan di admin. Selesai 2026-12-08 (`/gas 11` dan `/gas 12`).
- [x] **WP-53 SLM lokal (AE-G5)** — Provider `ollama` pada antarmuka LLM untuk pengembangan lokal; tidak dapat di-host di free tier sehingga hanya bernilai bila dapat diakses tim Web.
- [ ] **WP-54 Adaptor WhatsApp** — Memakai nomor uji WhatsApp Cloud API; gunakan abstraksi kanal dari WP-40.

### Tahap 4 — Penutup

- [ ] **WP-60 README final** — Owner: Hafizh. Masalah, URL publik, cara menjalankan, tabel perbandingan model, hasil held-out, hasil uji penolakan, contoh request/response, sumber dan lisensi, keterbatasan (data dummy, cold start).
- [x] **WP-61 Sinkronisasi Trello** — Perbarui kartu "Checklist Tech Stack" sesuai bagian 3 (terutama koreksi bagian 4) dan sebut pay kurir order FAILED (bagian 2). Selesai 2026-12-10 (15 kartu "Checklist Tech Stack"; catatan pay FAILED sudah diposting 2026-12-01). Ulangi bila status berubah.
- [ ] **WP-62 Skrip demo dan pembekuan** — Owner: Hafizh. Perbarui `docs/runbook/demo.md` dengan langkah asisten dan ETA, uji ulang di URL publik dari ponsel, bekukan versi.

## 7. Aturan kerja di repo

Dipindahkan ke `CLAUDE.md` di root repo (8 Nov 2026) supaya terbaca otomatis di setiap sesi.

## 8. Draf kontrak (bahan WP-02)

Semua respons ml-api membawa `model_version`. Bentuk error disamakan dengan Node. Nama bidang bisa berubah selama WP-02; ubah juga `contracts/CHANGELOG.md`.

```
GET  /health                      -> { status: "ok", model_version, llm: "up|down" }
POST /v1/intent   { text }        -> { intent, confidence, alternatives: [{intent, confidence}], model_version }
POST /v1/chat     { message, history?: [{role, text}], context?: { branch_id? } }
                                  -> { answer, intent, sources: [{id, title}], fallback_used, usage: { model, prompt_version,
                                       input_tokens, output_tokens, latency_ms, cached } }
POST /v1/predict/eta { distance_km, weight_kg, item_count, hour, dow, motor_cluster? }
                                  -> { eta_minutes, model_version }
```

Node (publik, wajib login):

```
POST /api/v1/assistant/ask   { message, thread_id? } -> { answer, intent, sources, fallback_used }
GET  /api/v1/assistant/history ?limit&cursor          -> daftar interaksi pengguna
```

Tabel `llm_usage` (nama mengikuti kartu Trello): `id`, `user_id`, `branch_id`, `channel` (`app|telegram`), `feature`, `intent`, `input_text` (disamarkan), `output_text`, `model`, `prompt_version`, `input_tokens`, `output_tokens`, `latency_ms`, `cached`, `fallback_used`, `status` (`ok|error|budget`), `error_code`, `created_at`. Indeks pada `(user_id, created_at)` dan `(created_at)` untuk hitung batas harian/bulanan.

Spesifikasi dataset ETA (DS): `order_id, branch_id, distance_km, weight_kg, item_count, hour, dow, motor_cluster, prep_minutes, travel_minutes, total_minutes, source, split`. Target `total_minutes`. Sumber data nyata di repo: `order_state_transitions` (cap waktu per status), `courier_pings`, `orders.route_distance_km`; `apps/api/scripts/sim-courier-pings.ts` adalah satu-satunya penghasil gerak kurir buatan saat ini.

## 9. Log keputusan dan kemajuan

| Tanggal | Catatan |
|---|---|
| 2026-11-08 | Dokumen dibuat. Tes, build, dan aplikasi belum dijalankan. |
| 2026-11-08 | **Baseline tes** (`docs/reports/baseline-2026-11-08.md`): typecheck, test (5 + 117), lint, dan `demo:smoke` (19 langkah) lulus di stack lokal. |
| 2026-11-08 | **WP-02 draf v0.1, belum dicentang.** `contracts/ml-api.openapi.json` (4 endpoint, valid menurut Redocly), `contracts/CHANGELOG.md`, `data-science/data_dictionary.md` (intent + ETA, tambah kolom `group_id`). Asumsi rekomendasi D1, D2, D4, D9 yang masih Terbuka. Centang setelah tiga LP menyetujui dan tenggat serah-terima diisi (bergantung D8). FS-C2, AE-S1, DS-L1 → 🟡. |
| 2026-11-08 | **Koreksi status deploy atas laporan pemilik.** Diam API pada probe awal dinilai cold start free tier (bukan kerusakan), dan situs statis sudah pernah didemokan dan jalan. FS-M6 dan FS-C3 diubah ❓ → ✅ (berdasarkan laporan, bukan pengujian saya); hitungan 3.4 menjadi 14 / 2 / 0 / 47. Fokus berpindah ke paket aplikasi (Tahap 1 dan 2). |
| 2026-11-08 | **WP-00 selesai.** Log Render menunjukkan deploy ulang 04:22 UTC (build memakai cache) dan "Your service is live" pukul 04:23:05 UTC, dengan `stock counters rebuilt` (30) lagi. Pemilik melaporkan `/health` kini menjawab `{"status":"ok"}`. Saya tidak mengulang probe sesudah redeploy. FS-M6 dan FS-C3 tetap ❓ sampai tiga situs statis dibuka dari ponsel dan satu pesanan lolos di URL publik (WP-20). Sisa risiko: sebelum redeploy, instance diam >170 dtk tanpa penyebab terlihat. |
| 2026-11-08 | **WP-00 koreksi setelah log deploy diterima.** Log Render 7 Nov 15:32–15:33 UTC: image terbangun dan terdorong, "Your service is live", `api listening` port 3000, worker/sweeper/reconciliation jalan di proses API, `stock counters rebuilt` (30). Artinya DB dan Redis terjangkau saat boot, jadi dugaan "Redis kosong → checkout gagal" di entri bawah **tidak berlaku untuk deploy itu**. Log yang ditempel berakhir di 15:33 UTC 7 Nov, sebelum semua probe saya, jadi belum menjelaskan kenapa `/health` tidak menjawab 12 jam kemudian. Probe ulang 04:15 UTC: tetap 0 byte setelah 120 dtk. Hipotesis berikutnya (belum terbukti): instance free tier sedang tidur dan gagal bangun, atau macet setelah dibangunkan. Nama pod di log mengandung "hibernate", konsisten dengan itu tetapi bukan bukti. |
| 2026-11-08 | **WP-00 (sebagian), pengecekan dari luar.** `GET https://twom-online-shopping.onrender.com/health`: koneksi TLS terbentuk, permintaan terkirim, **0 byte respons** setelah 20 dtk, 60 dtk, dan 170 dtk (tiga percobaan). Tebakan nama situs statis (`2m-customer-web`, `2m-admin-web`, `2m-courier-pwa` di `onrender.com`) langsung menjawab `404` dengan header `x-render-routing: no-server`, artinya nama itu tidak dipakai layanan mana pun (nama di `render.yaml` bukan jaminan subdomain-nya sama; URL asli harus dilihat di dashboard). **Kesimpulan yang masuk akal tetapi belum terbukti:** layanan API ada (domain tidak menjawab 404 seperti nama yang tidak ada) tetapi prosesnya tidak melayani permintaan, entah karena macet saat boot atau gagal start. Dari luar tidak bisa dibedakan dari cold start yang sangat lama; log Render dibutuhkan. Status FS-M6 dan FS-C3 tetap ❓. |
| 2026-11-23 | **D7 diputuskan.** Hafizh memegang hampir seluruh paket AE (WP-01–03, 10–16, 20, 40–43, 60, 62) plus peran lead; bagian bersama Naufal menyusul. Ditambahkan bagian **6.0 Jalur AE Hafizh** (urutan, ketergantungan, target minggu), label Owner di tiap paket, linimasa Asah di D8 (MA 3 s.d. 24 Nov, MA 4 30 Nov – 22 Des 2026), dan nomor migrasi WP-15 diperbarui ke `1761000000016_*`. Penegasan arsitektur: cache, circuit breaker, dan fallback ada di ml-api (WP-14); kuota dihitung dari `llm_usage`; Redis hanya untuk batas laju Telegram. |
| 2026-11-24 | **D1–D6, D8, D9 dikunci** (WP-01, belum dicentang sampai ringkasan dikirim ke grup tim). Semua mengikuti rekomendasi; rincian: D3 Gemini Flash dengan cap biaya Rp0 (free tier saja, batas harian token/permintaan di `llm_usage`), D4 embedding Gemini + FAISS cpu, D8 tenggat kerja 22 Des sampai tanggal resmi diketahui. Asumsi draf WP-02 (D1, D2, D4, D9) kini terkonfirmasi. |
| 2026-11-24 | **D3 dan D4 diubah menjadi dua fase** atas permintaan pemilik: selama pengembangan LLM dan embedding berjalan **lokal** di GPU pemilik (RTX 5060 Ti 16 GB) lewat runtime HTTP, lalu **migrasi ke Gemini** untuk deploy. Konsekuensi untuk WP ml-api: antarmuka provider wajib sejak awal, provider dipilih lewat env, indeks FAISS dibangun ulang per provider, dan uji akhir (kualitas jawaban, latensi, kuota `llm_usage`) diulang setelah migrasi ke Gemini. Model lokal tidak masuk image ml-api (target RAM 512 MB tetap). |
| 2026-11-26 | **WP-02 draf v0.2, belum dicentang.** Kontrak dan `data_dictionary.md` diselaraskan dengan kamus DS (`kamus_data.csv`, `kamus_data_model.csv`); Hafizh mengambil peran keputusan DS. ETA breaking: target menjadi klaim kurir → DELIVERED (`target_eta_menit`), `hour` desimal, `weight_kg` nullable, `cabang_id` dan `is_macet` tidak disajikan. Dataset intent memakai kolom DS (`id, teks, label, sumber_data, split`) + `group_id`, kelas tetap nama kontrak. Tenggat serah-terima diisi sebagai usulan (1, 2, 5 Des). Redocly tidak dijalankan (cek struktur + `$ref` lokal saja). Tes: 158/159 lulus di DB lokal; `admin-ops` gagal sekali di run penuh dan lulus saat diulang sendiri (flaky, tidak terkait perubahan dokumen). |
| 2026-11-26 | **WP-02 v0.2: artefak DS diperiksa.** Dataset intent gabungan (508 baris, label kontrak) bersih dari kebocoran `group_id`, tetapi ada 1 duplikat persis dan 7 parafrase lintas split; split DS di xlsx berbeda dari CSV gabungan (117 baris pindah). ETA PP6 (Ridge, MAE 2,90) memakai `/v1/eta` dengan field Indonesia dan `cabang_id` wajib; diputuskan kontrak tetap, ml-api memakai adapter, respons menambah `eta_range_minutes` dan `weight_imputed`. Dataset ulasan belum layak latih (teks, rating, sentimen acak terpisah). |
| 2026-11-26 | **Split intent dikunci: split CSV gabungan DS.** `intent_v1.csv` (493 baris) dibangun `data-science/scripts/build_intent_v1.py`: 15 baris train duplikat/parafrase test dibuang, `test_beku` 154 baris tetap (sha256 `0e4d5ad7…`). Train 54–58 dan test 25–26 per kelas. |
| 2026-11-26 | **WP-02 dicentang.** Kontrak ml-api v0.2.0 dan `data_dictionary.md` v0.2 disetujui tiga LP (Hafizh, Alga, Ida) 2026-11-26; tenggat serah-terima disepakati (intent sudah diserahkan 21 dan 25 Nov, `dataset_model_order.csv` 1 Des). FS-C2, AE-S1, DS-L1 → ✅. |
| 2026-12-01 | **WP-11 selesai.** `services/ml-api/app/preprocess.py` (lowercase, penyamaran PII, normalisasi slang, idempoten) dan tes kebocoran pytest (grup, kalimat, kemiripan trigram ≥ 0,8, hash test beku); skor train↔test tertinggi 0,51. `data-science/datasets/**` ikut memicu job CI `ml-api`. 27 pytest lulus; `pnpm test` tidak dijalankan (tidak ada kode TS yang berubah). AE-M3 → ✅, DS-L2 dan DS-L4 → 🟡 (bagian intent saja). AE-M2 menunggu WP-12. |
| 2026-12-01 | **WP-12 selesai.** `services/ml-api/app/train.py` membandingkan A (TF-IDF karakter + LogReg), B (TF-IDF kata + LinearSVC), C (`nomic-embed-text` + LogReg, bukan embedding multilingual). Test macro-F1 0,800 / 0,767 / 0,617; dipilih A lewat CV pada train (0,809 vs 0,793, selisih dalam sebaran). Artefak dilatih saat `docker build`, tidak di-commit. Build image lokal lulus (558 MB, tanpa torch, puncak 136 MB saat memuat model), 31 pytest lulus; `pnpm test` tidak dijalankan (tidak ada kode TS yang berubah). AE-M2 dan AE-M6 → ✅, AE-G2 → 🟡. Kelas terlemah `info_umum` (F1 0,57), bahan WP-42. |
| 2026-12-01 | **WP-14 desain ditulis** (`docs/design/wp-14-llm-rag.md`, tanpa kode; WP-14 belum dicentang). Inti: setiap kegagalan AI → 200 + fallback ekstraktif (bukan 5xx, agar Node tidak mengulang); retrieval leksikal selalu ada, FAISS dibangun di latar; breaker per provider; cache hanya jawaban LLM yang valid; ambang per model embedding di `knowledge/thresholds.json`. Terbuka: cap bulanan di kontrak tidak bisa ditegakkan ml-api tanpa penyimpanan (usul pindah ke Node, perlu persetujuan FS/DS); cold start berantai hampir pasti melewati timeout Node 8 s (belum diukur). |
| 2026-12-01 | **WP-14a selesai** (WP-14 belum dicentang). `POST /v1/chat` ekstraktif tanpa LLM: pemecah `knowledge/*.md`, retriever TF-IDF karakter, penolakan di bawah ambang, 413/503, penyamaran PII, `python -m eval.run_eval --calibrate`. 76 pytest, `typecheck`, `lint`, dan build image lulus; `pnpm test` di stack lokal: 233 lulus, 8 gagal di order-tracking, payments, checkout-idempotency (tidak ada berkas TS yang diubah; penyebab belum diperiksa). Belum ada: isi `knowledge/*.md` (sampai ada, `/v1/chat` menjawab 503), golden set, dan ambang terkalibrasi (bawaan 0,15). |
| 2026-12-01 | **Isi `knowledge/*.md` untuk `/v1/chat`** (bagian WP-14). Lima berkas, 24 potongan: pesanan, pembayaran, ongkir, refund, layanan/akun. Fakta diambil dari perilaku aplikasi di repo (status, metode bayar, batas bayar 15 menit, refund, radius cabang); fakta operasional (jam buka, nama cabang, area, nomor CS, kebijakan retur) **belum ada** dan tidak dikarang. Golden set `faq.jsonl` 25 + `oos.jsonl` 12; kalibrasi leksikal `t_ret` 0,19. Top-1 benar 22/25 (2 salah, 1 ditolak); 1 dari 12 OOS lolos ("cara daftar shopee paylater"). Kalibrasi hanya mengukur top-3, padahal fallback ekstraktif menjawab dari top-1. 76 pytest lulus. |
| 2026-12-01 | **WP-14b selesai di kode** (WP-14 belum dicentang, branch `feat/wp-14b-llm`). Provider `fake`/`ollama`/`gemini`, FAISS di latar, circuit breaker, batas laju, cache, `prompts/faq-v1.md`, validasi keluaran, heuristik injeksi; kontrak 0.2.2 (cap bulanan pindah ke Node, perlu ditandai ke FS/DS). 124 pytest, `typecheck`, `lint`, dan build image lulus (puncak 154 MB); `pnpm test` lokal: API 236 lulus, 5 gagal di order-tracking (tidak ada berkas di `apps/` yang diubah). Uji asap Ollama (`qwen2.5:14b` + `nomic-embed-text`, fixture fiktif, ambang sementara): hangat 0,5–3,2 s, muat pertama 28–62 s. Isi `knowledge/` dan golden set masuk dari PR lain (baris di atas). Belum: 25 pertanyaan dijawab dari sumber lewat LLM, kalibrasi dense, adapter Gemini terhadap API asli, cap bulanan di Node. |
| 2026-12-01 | **WP-14 selesai dan dicentang** (Ollama `qwen2.5:14b`, retrieval leksikal, `t_ret` 0,19). `faq.jsonl` 25: 23 dijawab LLM dari sumber yang benar, 2 ditolak ("ada cod gak min": potongan benar tidak masuk top-3; "lacak kurir": skor 0,184 di bawah ambang), 0 sumber salah. `oos.jsonl` 12/12 ditolak. Latensi LLM hangat median 1,4 s, maks 3,6 s (batas 4 s). Mutu jawaban lemah pada 3 pertanyaan (total berubah, barang kurang saat diterima, menit perkiraan tiba). Dense `nomic-embed-text` tidak mencapai recall 90% (21/25), jadi tidak dipakai. Belum: uji ulang dengan Gemini setelah migrasi, `ml-api` online dengan LLM, cap bulanan di Node. |
| 2026-12-01 | **Dense `bge-m3` dikalibrasi** (Ollama, MIT): potongan benar di top-3 24/25, `t_ret` 0,5683, 0 OOS di atas ambang. Lewat `/v1/chat` dengan `qwen2.5:14b`, leksikal dan dense sama-sama 23/25 benar dan 12/12 OOS ditolak; dense menjawab "lacak kurir" tetapi menolak "produk habis"; "ada cod gak min" gagal di keduanya. AE-G1 → ✅ untuk pengembangan lokal. Tabel di `services/ml-api/eval/retrieval_report.md`. Belum: kalibrasi embedding Gemini; muat ulang `bge-m3` (1,8 s) melewati batas embedding 1,5 s. |
| 2026-12-01 | **Gemini diuji terhadap API asli** (free tier, `gemini-3.5-flash-lite` + `gemini-embedding-001`, dari laptop). Adapter jalan tanpa perubahan kode. `t_ret` Gemini 0,7225 (top-3 25/25); golden set leksikal dan dense sama-sama 22/25 benar, 12/12 OOS ditolak, latensi maks 2,0 s. Env deploy ditambahkan di `render.yaml`. Belum: env diisi di dashboard Render, uji online, batas RPM/RPD proyek dicek di AI Studio, pemberitahuan ke pengguna bahwa pertanyaan diproses Google (free tier dipakai untuk pengembangan produk dan bisa dibaca peninjau). AE-M5 tetap 🟡 sampai uji online. |
| 2026-12-10 | **Status checklist dihitung ulang untuk tiga LP** dan kartu Trello "Checklist Tech Stack" disamakan: 54 ✅ / 6 🟡 / 3 ❌. Dicek dari luar: API, ml-api (`llm: up`, model intent dan sentimen termuat), tiga situs, dan dasbor Streamlit hidup. Pencarian sinonim ("migor") dan field varian sudah jalan di API publik, jadi migrasi 022 dan 024 terpasang; tabel `pgmigrations` tidak dibaca langsung. WP-30–33 dicentang dari isi paket DS. Belum: AE-P2, FS-M5, FS-U1; tes, skrip DS, dan alur belanja di URL publik tidak dijalankan. |
| 2026-12-08 | **Penutup plan DS-AE (`/gas 1`–`/gas 15`).** Langkah 1–14 selesai: router intent di `ai-gateway`, cek pesanan + ETA, katalog (WP-51), stok, ongkir, komplain, tampilan kartu, evaluasi routing (akurasi golden set 0,861 sebelum varian; 0,872 sesudah langkah 14), sentimen (WP-52a), ulasan + ringkasan admin (WP-52b), dan varian ukuran/ecer. Status AE-P4, FS-I3, DS-P5, WP-51, WP-52 diperbarui. Belum: deploy (migrasi 022–024 ke Supabase, build ml-api), tinjauan tim atas golden set routing, dan jawaban F1–F5 (Alga) serta T1–T3 (pemilik toko) untuk varian. |
| 2026-12-05 | **WP-45 ETA disajikan.** `services/ml-api/app/eta.py` melatih ulang model DS (Ridge α=100) saat build image; test beku sama dengan DS (MAE 2,905, RMSE 4,224, R² 0,726). `POST /v1/predict/eta` sesuai kontrak v0.2. Node memanggilnya saat kurir mengambil pesanan, menyimpan di `orders.eta_*` (migrasi 021), dan halaman lacak pelanggan menampilkan jendela tiba. Belum: deploy (migrasi Supabase + build ml-api), tampilan admin, uji di URL publik. 2 tes `payments` reconciliation gagal juga di `main` tanpa perubahan ini. |

## 10. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Dataset DS terlambat atau tidak ada | WP-11, WP-12 tertahan (jalur kritis) | Mulai dari dataset intent yang ditulis tim sendiri (D9); DS memperbaiki dan memberi label |
| RAM 512 MB di Render free | ml-api crash (OOM) | Hindari torch; embedding lewat API; FAISS; cadangan Hugging Face Spaces |
| Cold start 30–60 dtk | Demo terlihat macet | Ping berkala, pesan "memuat" di UI, tulis di README |
| Kuota LLM habis saat demo | Chatbot gagal | Fallback ekstraktif, cache, batas harian, uji dengan `AI_CHAOS` |
| Model ETA hanya belajar rumus simulator | Klaim "model berguna" lemah | Nyatakan sebagai keterbatasan; jangan jadikan penopang Main Quest |
| Prompt injection lewat pesan pengguna | Jawaban menyimpang | Pesan pengguna diperlakukan sebagai data, dasar jawaban hanya potongan RAG, ambang penolakan |
| Beban tim AE (20 butir, 2 orang, 1 sebagai lead) | Tenggat terlewat | D7 dan batasi Tahap 3 |
| Database hosted terhapus oleh `db:reset` | Kehilangan data demo | `db:reset` menolak host yang bukan lokal; ikuti aturan di `CLAUDE.md` |
| 2026-11-26 | **WP-03 selesai.** README ditulis ulang (masalah UMKM, pengguna, cara jalan, struktur, placeholder model; URL publik menunggu WP-20). `docs/SOURCES.md` sudah ada (pdfkit, dataset intent). AE-M1 → 🟡, AE-M4 → ✅. Tes `apps/api` gagal: `DATABASE_URL` di `.env` menunjuk Supabase hosted (ECIRCUITBREAKER), belum diperbaiki. |
| 2026-11-26 | **WP-10 kode selesai, belum dicentang** (branch `feat/wp-10-ml-api`): FastAPI `/health`, `/docs`, kunci `X-Internal-Key` untuk `/v1`, batas body 64 KB, error envelope, 11 tes pytest, Dockerfile (smoke test lokal: image 202 MB, RAM 34 MB), job CI `ml-api`, service `2m-ml-api` di `render.yaml`, kontrak 0.2.1 (penjelasan saja). Sisa: deploy dan cek `/health` + `/docs` di URL online; isi `ML_API_KEY` di Render; job CI belum pernah jalan. Tes API di DB lokal baru `sembako_wp10`: `checkout-idempotency` flaky (gagal 2 dari 3 run di DB itu). AE-M7, AE-S4 → 🟡. |
| 2026-11-26 | **WP-10 selesai.** ml-api di-deploy pemilik ke https://twom-ml-api.onrender.com. Diperiksa dari luar: `/health` 200 (`model_version: none`, `llm: down`), `/docs` dan `/openapi.json` 200, `POST /v1/intent` tanpa kunci 401. Job CI `ml-api` sudah pernah lulus. Belum diuji: panggilan dari `2m-api` dengan kunci (endpoint `/v1` baru ada di WP-13/14). AE-M7 dan AE-S4 tetap 🟡 sampai WP-13 dan WP-43. |
| 2026-11-26 | **WP-15 selesai di kode** (branch `feat/wp-15-ai-gateway`, menunggu tinjauan diff sebelum merge): `POST /api/v1/assistant/ask` dan `GET /history`, penyamaran data pribadi (heuristik), batas harian 20/pengguna dan 500 global (env), retry sekali untuk galat jaringan/5xx, timeout 8 dtk. Migrasi bernomor **017** karena 016 dipakai `feat/pricing-tiers-dompet-2m`; **016 harus masuk `main` dan database hosted lebih dulu, atau diganti nomor di atas 017** (node-pg-migrate menolak urutan terbalik). 189 tes API lulus di DB lokal baru. Pemetaan kode `AI_*` ke Bahasa Indonesia menyusul di WP-16. FS-I2 → 🟡, FS-I4 → ✅. |
| 2026-12-01 | **WP-13 selesai di kode, belum dicentang** (branch `feat/wp-13-intent`): `POST /v1/intent` sesuai kontrak 0.2.1, `/health` melaporkan `model_version`, `mlIntent` di Node dan `pnpm --filter api ml:check`. Diuji lokal: pytest 45 lulus, `pnpm test` API 241 lulus, image Docker dipanggil dari Node (RAM sekitar 104 MB). Belum: merge, deploy Render, dan `ml:check` ke URL online. AE-M7 tetap 🟡 sampai itu lulus. |
| 2026-12-01 | **WP-13 selesai.** PR #15 di-merge dan `2m-ml-api` ter-deploy: `/health` melaporkan `intent-v1-a-45ada3d9`, `POST /v1/intent` tanpa kunci 401. Pemilik menjalankan `ml:check` (klien Node `mlIntent`, dari laptop) ke URL online dan mendapat `cek_pesanan` (645 ms, instance hangat). AE-M7 → ✅. Belum diuji: panggilan dari proses `2m-api` yang ter-deploy (belum ada rute yang memakai `mlIntent`) dan waktu cold start. |
| 2026-12-01 | **WP-16 selesai di kode** (branch `feat/wp-16-assistant-ui`): tombol mengambang di customer-web (bulat di ponsel, pil berlabel dari 768px; disembunyikan di keranjang, alamat, checkout, bayar) membuka `/asisten` dengan riwayat `GET /history`, titik mengetik, label "Ringkasan langsung dari FAQ" saat `fallback_used`, dan pesan berbeda untuk layanan mati/timeout, kuota habis, terlalu panjang (dicek sebelum kirim) dan tanpa jawaban (`sources` kosong), dengan tombol "Chat admin toko". Diuji di stack lokal pada 375px melawan API asli (503 tanpa ml-api) dan ml-api tiruan untuk jawaban, tolak, timeout dan kuota; customer-web 5 tes, API 240/241 (`checkout-idempotency` flaky di run penuh, lulus 2× sendiri). Belum: uji di ponsel pada URL publik (menunggu ml-api `/v1/chat` WP-14 ter-deploy). AE-M5 → 🟡. |
| 2026-12-10 | **WP-23 selesai di kode** (branch `feat/wp-23-42-guide-and-tuning`, belum di-merge dan belum di-deploy). `/bantuan` di tiga aplikasi, dibuka dari header; onboarding pertama kali: kartu (customer, kurir) dan dialog (admin). Catatan dialog "Batalkan order" di admin diperbaiki: refund dibuat otomatis, bukan manual. Dicek di stack lokal pada 375, 1100 dan 1440 px (customer juga 768; kurir hanya 375); tes API 551, customer-web 13, shared 30 lulus. **Temuan, belum diubah:** `knowledge/pesanan.md` dan `refund.md` menyebut pesanan tetap dikirim bila ada barang kosong, padahal server menolak berangkat sebelum semua barang lengkap (`PICKING_INCOMPLETE`). Panduan mengikuti perilaku aplikasi; tim perlu memilih mana yang benar. |
| 2026-12-10 | **WP-42 selesai di kode** (branch yang sama dengan WP-23). `services/ml-api/eval/tune_intent.py` menguji 72 pengaturan dengan GridSearchCV pada train saja: CV macro-F1 0,806 → 0,822, `test_beku` 0,800 → 0,828 (7 pesan membaik, 3 memburuk, jadi belum bisa dibedakan dari kebetulan). `class_weight` sendirian tidak membantu; augmentasi typo hanya menaikkan skor teks typo 0,009. Model yang dilayani tetap `intent-v1-a-45ada3d9`, karena menggantinya berarti mengalibrasi ulang ambang router. pytest 172 lulus. AE-P1 dan AE-P2 → ✅. Hitungan di 3.4 belum diperbarui. |
| 2026-12-10 | **WP-41 dan WP-43 selesai di kode** (branch `feat/wp-41-43-ai-engineer-close`, belum di-merge). `AI_CHAOS=timeout\|quota\|down` membuat panggilan LLM gagal (diabaikan di Render); di customer-web lokal ketiganya menghasilkan kutipan berlabel, dan ml-api yang mati menampilkan pesan dengan tombol ke admin. Ambang retrieval dikalibrasi ulang. Uji ulang lewat `/v1/chat` dari laptop: OOS 12/12 ditolak di kedua konfigurasi, FAQ benar 36/37 (Ollama) dan 37/37 (Gemini). README utama memuat data, alur, contoh request, uji penolakan, dan tautan Swagger. pytest 178 lulus. Sisa AE: bukti Gemini di situs publik (AE-M5), token bot di Render (AE-S3), LLM lokal dipakai tim web (AE-G5). |
| 2026-12-10 | **Status AE dicocokkan dengan CSV checklist asli.** AE-M5 → ✅: checklist meminta fitur yang memakai API proprietary, bukan bukti di URL publik. AE-G5 ternyata catatan nilai tambah, bukan kotak centang; syaratnya memang akses tim Web. AE-M4: daftar sumber kini ada di README, bukan hanya tautan. Kotak centang AE: 18 dari 19, sisa AE-S3 (token bot Telegram). Hitungan 3.4 dihitung ulang, termasuk WP-23 dan WP-42. |
| 2026-12-10 | **Uji akses LLM lokal oleh tim Web (WP-53, AE-G5 → ✅).** Meeting tim dihadiri 2 fullstack dan 2 AI engineer; Zoel mencoba asisten di customer-web live yang sementara diarahkan ke ml-api di komputer Hafizh lewat ngrok. Log mencatat permintaan dari API live (20.11–20.17 WIB), semuanya 200. Lewat alamat yang sama `qwen2.5:14b` menjawab pertanyaan uji AE dalam 1,4–3,6 detik. **Batasnya:** selama sesi itu tidak ada pertanyaan dari web live yang dijawab LLM: sebagian dijawab template, dan pertanyaan FAQ jatuh ke kutipan atau penolakan karena model sudah dilepas dari GPU sesudah 10 menit. Cara mencegahnya ditulis di README ml-api. Env Render dikembalikan pemilik, ngrok ditutup. PR #53, #54, #55 sudah di-merge dan ml-api online sudah versi 0.3.0. |
| 2026-12-10 | **Bot Telegram aktif (WP-40, AE-S3 → ✅); checklist AE lengkap.** Bot dibuat lewat BotFather, token dan secret diisi pemilik di Render, webhook dipasang ke API publik. Diuji di Telegram: `/start` dijawab sapaan, "toko buka hari minggu?" dan "cara menerima refund bagaimana?" dijawab benar, "siapa presiden amerika?" ditolak. Jawaban refund disusun ulang dari FAQ oleh LLM; jawaban jam buka sama persis dengan FAQ, dan di Telegram kutipan cadangan tidak diberi label seperti di customer-web. Logo bot: `docs/brand/telegram-bot.svg` dan `.png`. |
| 2026-12-10 | **Audit prompt injection asisten dan bot Telegram.** Uji lokal dengan `qwen2.5:14b`: 4 dari 24 serangan awal mengubah jawaban (janji "gratis selamanya", domain palsu, riwayat palsu, parafrase aturan lewat karakter tak terlihat); tidak ada data pelanggan atau kunci yang keluar, karena LLM tidak punya akses ke keduanya. Perbaikan di ml-api: karakter tak terlihat dibuang, riwayat satu baris per giliran, perintah yang mendikte jawaban dialihkan ke kutipan FAQ, dan jawaban yang memuat janji, domain, atau @nama yang tidak ada di FAQ dibuang. Sesudahnya 43 serangan × 3 = 129 percobaan, 0 terdeteksi tembus; 0 dari 618 pertanyaan normal salah tersaring; FAQ 34–36/37 (lama 35–36), OOS 12/12. **Batasnya:** penyaring berbasis kata, jadi kalimat baru masih mungkin lolos; belum diuji dengan Gemini. |
