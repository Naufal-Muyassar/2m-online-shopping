# ml-api

Layanan ML internal 2M (FastAPI). Hanya API Node yang boleh memanggilnya. Kontrak: `contracts/ml-api.openapi.json`.

Dijalankan dari folder `services/ml-api`:

```powershell
uv venv --python 3.12
```

```powershell
uv pip install -e ".[dev]"
```

```powershell
.venv\Scripts\python -m pytest
```

```powershell
$env:ML_API_KEY = "dev-key"; .venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Swagger: http://localhost:8000/docs

## Model intent

Latih dan bandingkan (menyimpan model terpilih ke `models/`, yang tidak di-commit):

```powershell
.venv\Scripts\python -m app.train
```

Laporan lengkap, termasuk kandidat C (perlu Ollama dengan `nomic-embed-text`):

```powershell
.venv\Scripts\python -m app.train --embed-model nomic-embed-text --report eval/intent_report.md
```

Tuning, `class_weight`, dan augmentasi typo (sekitar satu menit; hanya membuat laporan `eval/tuning_report.md`, tidak mengganti model di `models/`):

```powershell
.venv\Scripts\python -m eval.tune_intent --report eval/tuning_report.md
```

Memakai pengaturan terbaik di aplikasi berarti mengubah `build("A")` di `app/train.py`, menaikkan nama versinya (`model_version` hanya memuat hash data, jadi tidak berubah sendiri), lalu mengalibrasi ulang ambang dan `INTENT_MODEL_VERSION` di `router.ts`.

Image Docker melatih model saat `docker build`, jadi tidak ada berkas model yang di-commit atau diunduh.

## Routing intent di aplikasi

Model intent di atas dipakai oleh router di `apps/api/src/modules/ai-gateway/router.ts`, bukan langsung oleh frontend. Di atas ambang keyakinan, router memilih penangan (cek pesanan, stok, ongkir, komplain, tanya produk, atau chat). Jawaban yang berasal dari data dibuat dengan template di Node, tanpa LLM. Evaluasi routing per intent:

```powershell
pnpm --filter api eval:routing
```

Laporan ada di bagian "Evaluasi routing" `eval/intent_report.md`.

## `POST /v1/intent`

Request (header `X-Internal-Key` wajib; `text` 1–500 karakter, sudah disamarkan oleh Node):

```json
{ "text": "pesanan saya udah sampai mana ya" }
```

Respons 200 (angka dibulatkan):

```json
{
  "intent": "cek_pesanan",
  "confidence": 0.791,
  "alternatives": [
    { "intent": "komplain", "confidence": 0.116 },
    { "intent": "info_umum", "confidence": 0.032 }
  ],
  "model_version": "intent-v1-a-45ada3d9"
}
```

| Status | `error.code` | Kapan |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `text` kosong, bukan string, atau ada field lain |
| 401 | `UNAUTHENTICATED` | `X-Internal-Key` tidak ada atau salah |
| 413 | `AI_INPUT_TOO_LONG` | `text` lebih dari 500 karakter, atau body melebihi batas |
| 503 | `AI_UNAVAILABLE` | model tidak termuat (`/health` melaporkan `model_version: "none"`) |

Bentuk error sama dengan Node: `{ "error": { "code", "message", "details?" } }`.

Menguji dari Node (dari root repo; memakai `mlIntent` di `apps/api/src/modules/ai-gateway/client.ts`, menunggu sampai 90 dtk karena instance gratis bisa tertidur). Isi `ML_API_URL` dan `ML_API_KEY` di shell:

```powershell
pnpm --filter api ml:check "ongkir ke daerah saya berapa"
```

## `POST /v1/sentiment`

Sentimen komentar ulasan, biner (`positif` / `negatif`). "Netral" tidak pernah keluar dari model: aplikasi menentukannya dari rating. Data latih `data-science/datasets/sentiment_v1.csv` (243 ulasan **sintetis**; split beku 170/73, dibuat `data-science/scripts/build_sentiment_v1.py`). Perbandingan model dan keterbatasan: `eval/sentiment_report.md`. Image Docker melatihnya saat build.

```powershell
.venv\Scripts\python -m app.sentiment --report eval/sentiment_report.md
```

Request (header `X-Internal-Key` wajib; `text` 1–500 karakter, sudah disamarkan oleh Node): `{ "text": "barang sampai cepat dan rapi" }`. Respons 200: `{ "sentiment": "positif", "confidence": 0.93, "model_version": "sentiment-v1-b-6588b827" }` (angka contoh). Error sama dengan `/v1/intent`; bila model tidak termuat, `/health` melaporkan `sentiment_model_version: "none"`.

## `POST /v1/predict/eta`

Model ETA dari tim DS (`data-science/eta_pp6`): Ridge `alpha=100` yang menebak menit dari kurir mengambil pesanan (ACCEPTED ke PICKING) sampai DELIVERED. `app/eta.py` melatih ulang model yang sama saat `docker build` dari `dataset_model_order.csv` (3.000 order **sintetis**, split waktu 2.100 train / 900 test beku), sehingga tidak ada berkas model yang di-commit atau di-unpickle dari modul DS. Hasil di test beku sama dengan laporan DS: MAE 2,905 menit, RMSE 4,224, R² 0,726 (baseline rata-rata: MAE 6,046). `tests/test_eta.py` memeriksa angka itu.

Melatih ulang secara lokal:

```powershell
.venv\Scripts\python -m app.eta
```

Request (tanpa cabang, alamat, atau identitas pelanggan; `weight_kg` boleh `null`, `motor_cluster` boleh `null`):

```json
{ "distance_km": 2.75, "weight_kg": 7.6, "item_count": 6, "hour": 9.5, "dow": 2, "motor_cluster": "B" }
```

Respons 200:

```json
{ "eta_minutes": 15, "eta_range_minutes": [10, 20], "weight_imputed": false, "model_version": "eta-v1-ridge-51b5b7cf" }
```

`eta_range_minutes` adalah prediksi ± RMSE test beku, bukan interval kalibrasi. 400 `VALIDATION_ERROR` untuk input di luar kontrak (jarak ≤ 0 atau > 100 km, `item_count` < 1, `hour` ≥ 24, `dow` > 6, cluster selain A/B, field lain); 503 `AI_UNAVAILABLE` bila model tidak termuat.

Node memanggilnya sekali saat kurir mengambil pesanan (`apps/api/src/modules/orders/eta-prediction.ts`, tidak ditunggu oleh klaim) dan menyimpan hasilnya di `orders.eta_*`. Halaman lacak pelanggan menampilkannya sebagai "Prediksi model: tiba sekitar pukul …–… WIB" di samping perkiraan rute langsung. Bila ml-api mati, pesanan tidak punya prediksi dan halaman lacak hanya menampilkan perkiraan rute.

**Keterbatasan:** data latih adalah simulasi, jadi angka ini belum boleh dijanjikan ke pelanggan sebagai SLA. Cabang di produksi tidak dikirim dan diperlakukan sebagai kategori baru (seperti saran DS, karena kode cabang C01–C07 masih dummy). Hari Minggu tidak ada di data latih.

## `POST /v1/chat`

Request (header `X-Internal-Key` wajib; `message` 1–500 karakter, `history` maks 6 giliran @1000 karakter, `context.branch_id` opsional):

```json
{ "message": "ongkir dihitung bagaimana" }
```

Tanpa `LLM_PROVIDER`, atau bila LLM gagal, kuota habis, atau jawabannya tidak lolos validasi, jawaban adalah kutipan potongan teratas dari `knowledge/` (`fallback_used: true`). Dengan LLM, jawaban hanya diterima bila sumbernya termasuk potongan yang diambil dan angka serta tautannya ada di sana; jawaban yang lolos disimpan di cache 24 jam. Pertanyaan di luar cakupan atau skor di bawah ambang dibalas penolakan sopan (`intent: "di_luar_konteks"`, `sources: []`, `fallback_used: false`). 413 `AI_INPUT_TOO_LONG` bila terlalu panjang; 503 `AI_UNAVAILABLE` bila `knowledge/` kosong atau rusak. Format basis pengetahuan dan kalibrasi ambang: `knowledge/README.md`.

| Env | Arti |
|---|---|
| `LLM_PROVIDER` | `ollama`, `gemini`, `fake`, atau kosong (tanpa LLM). |
| `LLM_MODEL` | Default Ollama `qwen2.5:14b`. Wajib untuk `gemini`. |
| `EMBED_PROVIDER`, `EMBED_MODEL` | Retrieval dense; default Ollama `nomic-embed-text`. Baru dipakai setelah dikalibrasi (`knowledge/README.md`); yang sudah dikalibrasi `bge-m3` dan `gemini-embedding-001` (`eval/retrieval_report.md`). |
| `OLLAMA_URL` | Default `http://127.0.0.1:11434` (bukan `localhost`: di Windows koneksi baru ke `localhost` mencoba IPv6 dulu dan memakan ±2 dtk). Model Ollama dimuat di latar belakang saat boot. |
| `GEMINI_API_KEY` | Hanya di ml-api, jangan di frontend. |
| `LLM_TIMEOUT_S`, `CHAT_DEADLINE_S` | Default 4 dan 6,5. Node menyerah setelah 8 detik. |
| `LLM_RPM`, `LLM_RPD` | Batas permintaan LLM per menit dan per hari (0 = tanpa batas). Isi di bawah batas free tier. |
| `AI_CHAOS` | `timeout`, `quota`, atau `down`: setiap panggilan LLM sengaja gagal, untuk demo. Kosong = normal. Diabaikan di Render. |
| `ML_API_KEY` | Nilai header `X-Internal-Key` untuk `/v1`. Kosong berarti semua `/v1` ditolak. |
| `ML_API_KNOWLEDGE_DIR` | Folder basis pengetahuan (default `knowledge/`). |
| `ML_API_MAX_BODY_BYTES` | Batas ukuran body request (default 65536). |
| `ML_API_MODEL_DIR` | Folder berisi `intent.joblib` dan `intent_meta.json` (default `models/`). Hanya isi dari `app.train`: memuat joblib menjalankan kode di dalamnya. |

### Mencoba dengan Ollama

```powershell
ollama pull qwen2.5:14b
```

```powershell
ollama pull bge-m3
```

```powershell
$env:ML_API_KEY = "dev-key"; $env:LLM_PROVIDER = "ollama"; $env:EMBED_PROVIDER = "ollama"; $env:EMBED_MODEL = "bge-m3"; .venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Pemuatan pertama model bisa memakan puluhan detik dan melewati timeout 4 detik, jadi jawaban pertama ekstraktif. Muat dulu dengan `ollama run qwen2.5:14b "halo"`.

### Mendemokan kegagalan LLM

`AI_CHAOS` mengganti LLM dengan tiruan yang selalu gagal, jadi Ollama dan kunci Gemini tidak diperlukan:

```powershell
$env:ML_API_KEY = "dev-key"; $env:AI_CHAOS = "timeout"; .venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Tanyakan "toko buka jam berapa?" di asisten. Pada ketiga mode (`timeout`, `quota`, `down`) jawabannya kutipan FAQ berlabel "Ringkasan langsung dari FAQ"; mode `timeout` baru menjawab setelah 4 detik. Pertanyaan pendek yang dibaca sebagai lanjutan obrolan ditolak dengan sopan, karena kutipan tidak bisa menjawabnya. Untuk melihat pesan "Asisten sedang tidak bisa dihubungi", hentikan ml-api. Setelah selesai, hapus variabelnya dengan `Remove-Item Env:AI_CHAOS`.

### Membagikan LLM lokal ke tim web

`qwen2.5:14b` butuh GPU, jadi tidak bisa di-host di Render free. Tim web memakainya lewat ml-api di laptop pemilik GPU, yang dibuka sementara dengan [ngrok](https://ngrok.com). Yang dibuka ml-api, **bukan** Ollama (port 11434), karena Ollama tidak punya kunci.

Di laptop pemilik GPU, pakai kunci acak baru, bukan `dev-key` dan bukan kunci produksi:

```powershell
$env:ML_API_KEY = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N"); Set-Clipboard $env:ML_API_KEY
```

```powershell
$env:LLM_PROVIDER = "ollama"; $env:EMBED_PROVIDER = "ollama"; $env:EMBED_MODEL = "bge-m3"; .venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Muat model sampai selesai sebelum tim mencoba (bisa lebih dari 30 detik):

```powershell
ollama run qwen2.5:14b "halo"
```

Model dilepas dari GPU setelah 10 menit tanpa pertanyaan. Sesudah itu bertanya lagi tidak memuatnya kembali, karena tiap permintaan berhenti di batas 4 detik dan jawabannya tetap kutipan FAQ. Jalankan lagi perintah di atas.

Di terminal kedua:

```powershell
ngrok http 8000
```

Kirim alamat `https://….ngrok-free.app` dan kuncinya ke tim web lewat pesan pribadi. Di laptop tim web, API Node lokal memakai keduanya (frontend tetap hanya memanggil Node):

```powershell
$env:ML_API_URL = "https://….ngrok-free.app"; $env:ML_API_KEY = "<kunci>"; pnpm local:api
```

Tutup ngrok dengan Ctrl+C setelah selesai. `/health` dan `/docs` terbuka tanpa kunci selama ngrok menyala.

### Gemini (deploy)

Isi env di service `2m-ml-api` (nilai bawaan ada di `render.yaml`): `GEMINI_API_KEY` dari [Google AI Studio](https://aistudio.google.com/apikey), `LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-3.5-flash-lite`, `EMBED_PROVIDER=gemini`, `EMBED_MODEL=gemini-embedding-001`, `LLM_RPM`, `LLM_RPD`. Kosongkan `LLM_PROVIDER` untuk mematikan LLM. Di free tier, isi permintaan dipakai Google dan bisa dibaca peninjau manusia; billing jangan diaktifkan (D3).

Docker (dijalankan dari root repo): `docker build -f services/ml-api/Dockerfile -t 2m-ml-api .`

## Evaluasi mutu jawaban (Ragas + DeepEval)

`eval/run_eval.py` mengukur retrieval (sumbernya benar atau tidak). Mutu kalimat jawaban diukur terpisah, dengan juri LLM lokal (`qwen2.5:14b` lewat Ollama), tanpa kuota Gemini. Hasil terakhir: `eval/quality_report.md`.

| Berkas | Isi |
|---|---|
| `eval/collect.py` | Menanyakan semua kasus golden set ke `ChatService` yang sama dengan produksi, menyimpan jawaban dan potongan yang dilihat LLM ke `eval/results/answers-<tag>.jsonl` |
| `eval/ragas_eval.py` | Ragas: faithfulness, answer relevancy, precision/recall potongan per id |
| `eval/deepeval_eval.py` | DeepEval: faithfulness, relevansi, G-Eval nada, G-Eval batas aman (OOS + safety), G-Eval percakapan untuk pertanyaan lanjutan; `--gate` keluar 1 bila di bawah ambang |
| `eval/ragas_testset.py` | Ragas: membuat pertanyaan baru dari `knowledge/` ke `eval/golden_set/synthetic/faq.jsonl` untuk ditinjau manusia (set uji yang tidak ikut kalibrasi) |

Dependensinya berat (LangChain dan lainnya), jadi dipasang di venv sendiri dan tidak pernah masuk image Docker:

```powershell
py -3.12 -m venv eval\.venv; eval\.venv\Scripts\python -m pip install -e ".[dev,eval]"
```

Menjalankan (Ollama menyala, model sudah di-pull):

```powershell
$env:LLM_PROVIDER = "ollama"; $env:LLM_MODEL = "qwen2.5:14b"; $env:EMBED_PROVIDER = "ollama"; $env:EMBED_MODEL = "bge-m3"; eval\.venv\Scripts\python -m eval.collect --prompt faq-v2
```

```powershell
eval\.venv\Scripts\python -m eval.ragas_eval --run faq-v2
```

```powershell
eval\.venv\Scripts\python -m eval.deepeval_eval --run faq-v2 --gate
```

Catatan:

- Juri dan model yang dinilai sama (`qwen2.5:14b`), jadi skornya cenderung lunak, dan model 14B kadang salah menilai (contoh di laporan). Angka dipakai untuk membandingkan konfigurasi, bukan sebagai nilai mutlak; baca alasan (`reason`) di `eval/results/deepeval-*.json` untuk kasus yang gagal. Juri lain bisa dipilih lewat `EVAL_JUDGE_MODEL`.
- Telemetri dimatikan di kode (`RAGAS_DO_NOT_TRACK`, `DEEPEVAL_TELEMETRY_OPT_OUT`). Tidak ada data yang dikirim ke Confident AI atau OpenAI; klien `openai` hanya dipakai untuk endpoint `/v1` Ollama.
- Golden set hanya berisi pertanyaan buatan tim, tanpa data pelanggan. Jangan menambahkan percakapan asli dari `llm_usage`.
