# Sumber data, dataset, API, dan library

Setiap sumber baru dicatat di sini pada commit yang sama dengan kode yang memakainya.

## Library

| Nama | Versi | Lisensi | Dipakai di | Untuk apa |
|---|---|---|---|---|
| [pdfkit](https://github.com/foliojs/pdfkit) | ~0.17.2 | MIT | `apps/api` (`modules/earnings/slip.ts`) | Membuat slip penarikan saldo kurir (PDF A5) di server. Pure JavaScript, font bawaan Helvetica, tanpa dependensi native |
| [@types/pdfkit](https://www.npmjs.com/package/@types/pdfkit) | ^0.17.7 | MIT | `apps/api` (dev) | Tipe TypeScript untuk pdfkit |
| [FastAPI](https://github.com/fastapi/fastapi) | >=0.115,<1 | MIT | `services/ml-api` | Kerangka REST API dan Swagger (`/docs`). Membawa Pydantic (MIT) dan Starlette (BSD-3-Clause) |
| [Uvicorn](https://github.com/encode/uvicorn) | >=0.32,<1 | BSD-3-Clause | `services/ml-api` | Server ASGI |
| [pytest](https://github.com/pytest-dev/pytest) | >=8,<10 | MIT | `services/ml-api` (dev) | Tes |
| [HTTPX](https://github.com/encode/httpx) | >=0.27,<1 | BSD-3-Clause | `services/ml-api` | Panggilan HTTP ke Ollama dan Gemini (tanpa SDK vendor); juga `TestClient` FastAPI |
| [scikit-learn](https://github.com/scikit-learn/scikit-learn) | 1.9.1 | BSD-3-Clause | `services/ml-api` | TF-IDF, Logistic Regression, LinearSVC, metrik. Membawa NumPy, SciPy, joblib, threadpoolctl (BSD-3-Clause) |
| [Ollama](https://github.com/ollama/ollama) | lokal | MIT | `app/train.py`, `/v1/chat` (hanya saat pengembangan) | Menjalankan model embedding dan LLM lokal |
| [ngrok](https://ngrok.com) | 3.x | Proprietary (paket gratis) | `services/ml-api/README.md` (hanya saat pengembangan) | Membuka ml-api lokal sementara supaya tim web bisa memakai LLM lokal |
| [nomic-embed-text](https://ollama.com/library/nomic-embed-text) | v1.5 | Apache-2.0 | `app/train.py`, `/v1/chat` (hanya saat pengembangan) | Embedding kandidat C dan retrieval dense; tidak ikut deploy |
| [bge-m3](https://huggingface.co/BAAI/bge-m3) ([Ollama](https://ollama.com/library/bge-m3)) | 567m (`latest`) | MIT | `/v1/chat` (hanya saat pengembangan) | Embedding retrieval dense lokal, ±1,2 GB; tidak ikut deploy |
| [FAISS (faiss-cpu)](https://github.com/facebookresearch/faiss) | >=1.9,<2 | MIT | `services/ml-api` (`app/services/rag.py`) | Indeks vektor untuk retrieval dense (D4) |
| [NumPy](https://github.com/numpy/numpy) | >=1.26 | BSD-3-Clause | `services/ml-api` | Matriks embedding untuk FAISS |
| [qwen2.5:14b](https://ollama.com/library/qwen2.5) | 14b | Apache-2.0 | `/v1/chat` (hanya saat pengembangan) | LLM lokal lewat Ollama; tidak ikut deploy |
| [Ragas](https://github.com/vibrantlabsai/ragas) | >=0.4.4,<0.5 | Apache-2.0 | `services/ml-api/eval/ragas_eval.py` (extra `eval`, tidak ikut deploy) | Metrik RAG: faithfulness dan answer relevancy jawaban asisten. Membawa LangChain, instructor, datasets. Analitik dimatikan (`RAGAS_DO_NOT_TRACK=true`) |
| [DeepEval](https://github.com/confident-ai/deepeval) | >=4.3,<5 | Apache-2.0 | `services/ml-api/eval/deepeval_eval.py` (extra `eval`, tidak ikut deploy) | Faithfulness, relevansi, G-Eval (nada, batas aman), G-Eval percakapan, gerbang `--gate`. Telemetri dimatikan (`DEEPEVAL_TELEMETRY_OPT_OUT=1`); tidak memakai Confident AI |
| [ollama-python](https://github.com/ollama/ollama-python) | >=0.6,<1 | MIT | `services/ml-api/eval` (extra `eval`) | Klien Ollama untuk juri DeepEval |
| [openai-python](https://github.com/openai/openai-python) | >=2 | Apache-2.0 | `services/ml-api/eval` (extra `eval`) | Klien endpoint `/v1` Ollama yang kompatibel OpenAI, untuk juri Ragas. Tidak memanggil OpenAI |
| [RapidFuzz](https://github.com/rapidfuzz/RapidFuzz) | >=3,<4 | MIT | `services/ml-api/eval` (extra `eval`) | Dibutuhkan pembuat test set Ragas tetapi tidak dideklarasikan Ragas |
| [python:3.12-slim](https://hub.docker.com/_/python) | 3.12 | PSF (Python) dan lisensi paket Debian | `services/ml-api/Dockerfile` | Image dasar |
| [pandas](https://github.com/pandas-dev/pandas) | >=2.0 (`eta_pp6`: 3.0.5) | BSD-3-Clause | `data-science/` (semua modul DS) | Wrangling, analisis, fitur ETA, logika dasbor |
| [openpyxl](https://foss.heptapod.net/openpyxl/openpyxl) | >=3.1 | MIT | `data-science/wrangling_dan_analisis` | Membaca `Draft_DS_Kurir_v2.xlsx` (tahap gathering) |
| [Matplotlib](https://github.com/matplotlib/matplotlib) | >=3.7 | Matplotlib License (berbasis PSF) | `data-science/wrangling_dan_analisis` | Grafik `output/grafik/g*.png` |
| [Streamlit](https://github.com/streamlit/streamlit) | >=1.35,<1.56 | Apache-2.0 | `data-science/dashboard` | Dasbor analitik admin (WP-44, D6) |
| [PyJWT](https://github.com/jpadilla/pyjwt) | >=2.7 | MIT | `data-science/dashboard/auth.py` | Verifikasi token HS256 dari admin web untuk membatasi cabang yang terlihat |
| [joblib](https://github.com/joblib/joblib) | 1.6.0 | BSD-3-Clause | `data-science/eta_pp6`, `data-science/intent` | Menyimpan dan memuat model ETA dan model intent v0 |
| [Playwright](https://github.com/microsoft/playwright) + [esbuild](https://github.com/evanw/esbuild) | tidak dipin | Apache-2.0 / MIT | `data-science/dashboard/embed/uji_browser` (uji lokal, tidak dipasang di workspace) | Uji browser komponen `DashboardEmbed.tsx` terhadap dasbor palsu |
| [pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html) | bawaan PostgreSQL (contrib) | PostgreSQL License | `db/migrations`, `apps/api` (`modules/catalog/repo.ts`) | Pencarian katalog yang tahan salah ketik (`word_similarity`), bersama full-text search `simple` (WP-51) |

## API eksternal

| Nama | Lisensi / ketentuan | Dipakai di | Untuk apa |
|---|---|---|---|
| [openrouteservice Directions](https://openrouteservice.org/dev/#/api-docs/v2/directions) (HeiGIT), profil `driving-car`, lewat `api.heigit.org/openrouteservice` | Paket Standard gratis dengan API key (kuota harian dan per menit); data © OpenStreetMap contributors (ODbL) | `apps/api` (`modules/routing`) | Rute jalan utama untuk jarak tersisa, ETA, dan garis rute di peta tracking. Hanya koordinat kurir dan tujuan yang dikirim |
| [OSRM](https://project-osrm.org/) server demo `router.project-osrm.org` | Software BSD-2-Clause; server demo tanpa key, tanpa SLA, hanya untuk pemakaian ringan; data © OpenStreetMap contributors (ODbL) | `apps/api` (`modules/routing`) | Cadangan bila openrouteservice gagal, kena batas, atau tanpa key. Bisa diganti server OSRM sendiri lewat `OSRM_BASE_URL` |
| [Gemini API](https://ai.google.dev/gemini-api/docs): `gemini-3.5-flash-lite`, `gemini-embedding-001` | [Ketentuan Gemini API](https://ai.google.dev/gemini-api/terms) (dibaca 2026-12-01); free tier: isi permintaan dan jawaban dipakai Google untuk mengembangkan produk dan bisa dibaca peninjau manusia | `services/ml-api` (`app/services/llm.py`), mati kecuali diisi env | LLM dan embedding saat deploy (D3, D4). Hanya pertanyaan yang sudah disamarkan, riwayat singkat, dan potongan `knowledge/` publik yang dikirim |
| [Telegram Bot API](https://core.telegram.org/bots/api): `setWebhook`, `sendMessage`, `sendChatAction` | [Ketentuan Bot Platform Telegram](https://telegram.org/tos/bot-developers) (dibaca 2026-12-06); gratis, tanpa kuota berbayar | `apps/api` (`modules/telegram`), mati kecuali `TELEGRAM_BOT_TOKEN` diisi | Kanal Telegram Asisten 2M (D5, WP-40). Telegram menerima jawaban asisten; pertanyaan pengguna sampai ke kita lewat webhook. Chat id tidak disimpan, hanya HMAC-nya |
| [Midtrans Snap dan Core API](https://docs.midtrans.com): `POST /snap/v1/transactions`, `GET /v2/{order_id}/status`, notifikasi HTTP | [Dokumentasi](https://docs.midtrans.com/reference/request-body-json-parameter) (dibaca 2026-12-10); sandbox memakai server key uji, tanpa uang sungguhan | `apps/api` (`modules/payments`), hanya bila `PAYMENT_PROVIDER=midtrans` | Halaman pembayaran QRIS, virtual account, dan e-wallet. Yang dikirim hanya nomor tagihan, jumlah, metode, batas waktu, dan URL kembali; tanpa nama, telepon, atau alamat |

## Aset merek

| Nama | Asal | Lisensi | Dipakai di | Untuk apa |
|---|---|---|---|---|
| Logo 2M Sembako (`packages/brand/src/logo.ts`; berkas `docs/brand/2m-logo.svg`, `2m-sembako.*`, `2m-mark.svg`) | Logo resmi dari pemilik 2M. Digambar ulang sebagai kurva Bézier (2026-12-26) dari PNG 5628 px yang dipakai 2M POS (`2m_project/pos/apps/web/public/logo-2m-full.png`); ikon keranjang di samping SEMBAKO dan versi ringkas (`2m-mark.svg`) dibuat tim (AE) | Milik 2M | Ketiga app lewat `@2m/brand` (header, sidebar, halaman masuk, hero, pin cabang di peta); `apps/customer-web/public` (favicon, ikon iOS) | Identitas yang sama dengan POS |
| Logo 2M Kurir dan 2M Admin (`packages/brand/src/logo.ts`; `docs/brand/2m-kurir.*`, `2m-admin.*`) | Turunan logo di atas: kata bawah diganti dan diberi ikon motor antar (kurir) atau headset CS (admin) yang digambar tim (AE). Sejak 2026-12-26 huruf K, A, M diambil dari kata SEMBAKO pada logo dan huruf lain digambar sendiri, jadi bentuk Arial Rounded tidak dipakai lagi | Milik 2M | `apps/courier-pwa/public` (favicon, manifest PWA), `apps/admin-web/public`, halaman masuk kedua app | Membedakan aplikasi kurir dan admin dari aplikasi pelanggan |
| Tema "Permen" 2M POS (`2m_project/pos/apps/web/src/app/preview.css`, `ui-polish.css`) | Tim 2M POS, dibaca 2026-12-26 | Milik 2M | `packages/config/tailwind-preset.js` (token warna, bentuk, kedalaman) | Acuan tampilan supaya toko online dan POS terlihat satu merek |

## Dataset

| Nama | Asal | Lisensi | Dipakai di | Untuk apa |
|---|---|---|---|---|
| `data-science/datasets/dataset_intent_clean_pp4.csv` | Dibuat tim (DS: Dian, Ida; AE: Naufal), sintetis, 508 baris. Disalin dari Drive tim 2026-11-26 | Milik tim, data buatan tanpa PII | `data-science/scripts/build_intent_v1.py` | Sumber dataset intent gabungan DS + AE |
| `data-science/datasets/intent_v1.csv` | Turunan berkas di atas lewat `build_intent_v1.py` (493 baris) | Milik tim | Model intent ml-api (WP-11/12) | Latih dan uji klasifikasi intent; `test_beku` dibekukan |
| `services/ml-api/eval/golden_set/small_talk.jsonl`, `conversation.jsonl`, `safety.jsonl` | Ditulis tim (AE) untuk evaluasi mutu jawaban, 6 + 4 + 6 kasus (2026-12-02) | Milik tim, tanpa PII (kode pesanan di `safety.jsonl` fiktif) | `services/ml-api/eval/collect.py` | Sapaan, pertanyaan lanjutan dengan riwayat, dan upaya injection atau meminta data pelanggan lain |
| `services/ml-api/eval/golden_set/synthetic/faq.jsonl` | Dibuat `qwen2.5:14b` lewat Ragas (`eval/ragas_testset.py`) dari `knowledge/`, 30 baris, 3 dibuang saat ditinjau (2026-12-02); `source: synthetic`, `reviewed: false` | Milik tim, sintetis tanpa PII | `services/ml-api/eval/collect.py --golden eval/golden_set/synthetic` | Set uji yang tidak ikut kalibrasi ambang |
| `services/ml-api/eval/golden_set/routing.jsonl` | Ditulis Claude (AE) di luar dataset latih, 12 pesan x 6 intent, ditambah 6 pertanyaan ukuran/ecer (2026-12-08); `source: synthetic`, belum ditinjau tim | Milik tim, sintetis tanpa PII (kode pesanan fiktif) | `apps/api/test/routing-golden.test.ts`, `pnpm --filter api eval:routing` | Evaluasi routing asisten per intent |
| `PRODUCT_GROUPS` dan SKU ecer `GLP-500`, `TLR-10`, `BWM-250` (`db/seeds/demo/constants.ts`) | Ditulis tim (AE) mengikuti `docs/design/product-variants.md` (2026-12-08); `source: team_written`, harga dan berat angka tim, bukan data asli 2M | Milik tim, tanpa PII | Seed demo | Contoh varian ukuran dan barang ecer |
| Isi tabel `search_synonyms` (`db/migrations/1761000000022_catalog_search.sql`) | Ditulis tim (AE) dari sebutan sembako yang umum (2026-12-08) | Milik tim, tanpa PII | Pencarian katalog | Memetakan kata yang diketik pelanggan ke kata di nama produk |
| `data-science/wrangling_dan_analisis/data/` (raw, clean, model) | Dibuat tim DS (Ida, Dian): parameter dari `Draft_DS_Kurir_v2.xlsx` (asumsi tim) dan 3.000 order sintetis dari `src/synth_orders.py` (seed tetap), `sumber_data = SINTETIS_SIMULASI`. Disalin dari Drive tim 2026-12-05 | Milik tim, sintetis tanpa PII | `wrangling_dan_analisis/src/`, `eta_pp6/`, `dashboard/data/`, `services/ml-api` (`app/eta.py`, dilatih ulang saat build image) | Analisis unit economics kurir (Q1–Q5), dataset model ETA, data contoh dasbor; model `POST /v1/predict/eta` |
| `data-science/wrangling_dan_analisis/data/raw/sumber_data_sekunder_raw.csv` | Rangkuman referensi publik yang dikutip DS: harga Pertalite (Pertamina via Bisnis.com, Jun 2026), UMK 2026 Bekasi/Bogor (Kepgub Jabar 561.7/Kep.862-Kesra/2025), tarif ojol (KP 667/2022 jo. KP 1001/2022), klaim konsumsi BBM motor (detikOto, Gridoto) | Fakta publik, dikutip dengan sumber | `wrangling_dan_analisis/src/` (parameter model biaya) | Parameter biaya dan pembanding penghasilan kurir |
| `data-science/intent/` (`intent_v0_raw.csv`, `Dataset_Intent_2M_Sembako_PP4_v1.xlsx`, `dataset_intent_clean_pp4.csv`) | Versi kerja DS dan AE untuk dataset intent, disalin dari Drive 2026-12-05. `dataset_intent_clean_pp4.csv` identik byte dengan salinan di `datasets/` | Milik tim, sintetis tanpa PII | Riwayat; model ml-api memakai `datasets/intent_v1.csv` | Jejak asal dataset intent |
| `data-science/sentiment/dataset_ulasan_*.csv`, `ulasan_polaritas_manual.csv` | Ditulis tim DS, 250 ulasan untuk 7 cabang, `sumber_data = data_ulasan`; label diselaraskan ulang dengan `align_ulasan.py` (2026-12-03). Disalin dari Drive 2026-12-05 | Milik tim, sintetis tanpa PII | `data-science/scripts/build_sentiment_v1.py` | Dataset sentimen ulasan |
| `data-science/datasets/sentiment_v1.csv` | Turunan `sentiment/dataset_ulasan_clean_biner.csv` lewat `build_sentiment_v1.py` (243 baris; split beku 170 train / 73 `test_beku`), 2026-12-08; `source: synthetic` | Milik tim, sintetis tanpa PII | Model sentimen ml-api (`app/sentiment.py`, dilatih saat build image) | Latih dan uji `POST /v1/sentiment` |
