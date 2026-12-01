# WP-14 — Desain gateway LLM + RAG chat (`POST /v1/chat`)

Status: 14a dan 14b sudah diimplementasikan. Dibuat 2026-12-01 (Opus, Prompt C1). Acuan: WP-14 di `docs/PROJECT_PLAN.md`, kontrak `contracts/ml-api.openapi.json` v0.2.1, D3/D4 di `CLAUDE.md`, klien Node `apps/api/src/modules/ai-gateway/client.ts` (timeout 8 s, 1 retry hanya jaringan/5xx, tanpa retry timeout).

## 1. Alur request

```
customer-web ─▶ Node POST /api/v1/assistant/ask   (login, kuota harian llm_usage, mask.ts, timeout 8 s)
                 │ POST /v1/chat {message ≤500 tersamar, history ≤6, context.branch_id?}
                 ▼
ml-api /v1/chat                                    tenggat internal CHAT_DEADLINE = 6,5 s
 1 validasi; message >500 / turn >1000 / body >64 KB ─────────▶ 413 AI_INPUT_TOO_LONG
 2 mask_pii ulang (app/preprocess.py) pada message + history
 3 cache key ── hit ──────────────────────────────────────────▶ 200 (cached=true)
 4 intent: di_luar_konteks & conf ≥ T_oos ────────────────────▶ 200 tolak (sources [])
 5 retrieval top-3: dense FAISS bila embedder sehat, selain itu leksikal
   skor top-1 < T_ret ────────────────────────────────────────▶ 200 tolak (sources [])
 6 heuristik injeksi kena ────────────────────────────────────▶ fallback ekstraktif
 7 breaker OPEN / batas laju lokal habis ─────────────────────▶ fallback ekstraktif
 8 LLM (timeout 4 s; retry ≤1 hanya bila gagal cepat & sisa tenggat ≥ 4 s)
   gagal ─────────────────────────────────────────────────────▶ fallback ekstraktif (breaker +1)
 9 validasi keluaran (JSON, source_ids ⊆ diambil, angka ada di potongan)
   gagal ─────────────────────────────────────────────────────▶ fallback ekstraktif
10 simpan cache (hanya jawaban LLM yang lolos) ───────────────▶ 200 (fallback_used=false)
```

Prinsip: setiap kegagalan AI berakhir di **200 dengan `fallback_used=true`**, bukan 5xx. Ini juga mencegah Node mengulang request (Node retry pada 5xx = biaya LLM dobel). `503 AI_UNAVAILABLE` hanya bila indeks pengetahuan tidak termuat sama sekali; `429`/`504` praktis tidak keluar dari ml-api karena fallback ekstraktif selalu lokal.

**Fallback ekstraktif** = 1–2 kalimat pertama potongan teratas (≤400 karakter) + `sources=[potongan itu]`, `usage.model="extractive"`, token 0. **Tolak** = teks sopan tetap ("Maaf, saya hanya bisa menjawab seputar belanja di 2M…"), `intent="di_luar_konteks"` (label mentah classifier tetap di log), `sources=[]`, `fallback_used=false`, `usage.model="extractive"`.

**Routing intent:** hanya `di_luar_konteks` dengan confidence tinggi yang langsung ditolak; gerbang utama tetap skor retrieval (classifier lemah di `info_umum`, F1 0,57). `cek_pesanan`: ml-api tidak melihat data pesanan, jawaban mengarah ke "Pesanan Saya". `komplain`: jawab dari FAQ, UI menawarkan chat admin.

**Knowledge:** `knowledge/*.md` dipecah per `##` → id `<file>#<slug>`; front matter opsional `branch_id` (filter saja, tidak ke LLM); `knowledge_version` = sha256 semua berkas. Indeks leksikal (TF-IDF karakter, scikit-learn) dibangun sinkron saat boot; FAISS (`IndexFlatIP`) dibangun **di latar** agar boot tidak menunggu API embedding. Selama dense belum siap atau embedder gagal, retrieval leksikal dengan ambangnya sendiri.

## 2. Circuit breaker (per provider: satu untuk LLM, satu untuk embedder; state in-process)

| Keadaan | Masuk bila | Perilaku |
|---|---|---|
| CLOSED | awal; probe sukses | panggil provider; 3 kegagalan berturut (timeout, 5xx, jaringan) → OPEN |
| OPEN | 3 gagal berturut, atau **langsung** pada 429/kuota | tidak memanggil provider; cooldown 30 s, berlipat 2 tiap probe gagal, maks 10 mnt; untuk kuota: `Retry-After` bila ada, selain itu 15 mnt |
| HALF_OPEN | cooldown habis | tepat 1 request jadi probe, sisanya fallback; sukses → CLOSED (cooldown reset), gagal → OPEN |

Keluaran tidak valid (JSON rusak, sumber palsu) **tidak** dihitung sebagai kegagalan breaker: itu masalah kualitas, bukan ketersediaan. `GET /health` → `llm: "down"` bila breaker LLM OPEN, batas laju lokal habis, atau provider tidak dikonfigurasi. `/health` **tidak pernah** memanggil LLM (Render memanggilnya berkala; memanggil LLM di sana sama dengan membakar kuota).

Batas laju lokal `LLM_RPM`/`LLM_RPD` (env, diisi di bawah batas free tier Gemini) melindungi kuota provider. Kontrak menyebut ml-api menegakkan "monthly cap", padahal ml-api tidak punya penyimpanan dan state hilang tiap instance tidur. Usulan untuk 14b: cap bulanan dihitung Node dari `llm_usage`, ml-api hanya menegakkan RPM/RPD per proses; ubah deskripsi kontrak + `CHANGELOG.md` dan tandai ke FS/DS.

## 3. Skema cache key

`sha256(canonical_json({m, h, b, pv, llm, emb, kv}))`. `m` = message setelah mask + NFKC + lowercase + spasi dirapatkan; `h` = sha256 teks history (tersamar) atau `""`; `b` = `branch_id` atau `""`; `pv` = `prompt_version` (mis. `faq-v1`); `llm` = `provider:model`; `emb` = model embedding atau `lexical`; `kv` = `knowledge_version`.

LRU in-process, 500 entri, TTL 24 jam (jam disuntikkan). **Hanya jawaban LLM yang lolos validasi disimpan**; fallback dan penolakan tidak, agar jawaban menurun tidak membeku setelah LLM pulih. Hit: `cached=true`, token 0, `model` = model asal. Ganti prompt/model/knowledge membatalkan cache lewat `pv`/`llm`/`kv`; prompt tidak diedit di tempat (versi baru = berkas baru `prompts/faq-v2.md`).

## 4. Aturan penyamaran PII

1. Node (`mask.ts`) adalah lapisan utama: nama/alamat akun sendiri, email, kode pesanan, nomor ≥8 digit, "nama saya …", jl/gg/RT/RW.
2. ml-api menjalankan ulang `preprocess.mask_pii` pada message **dan** history sebelum cache, retrieval, LLM, dan log (pertahanan berlapis bila Node lupa).
3. Yang dikirim ke LLM: message tersamar, ≤4 turn terakhir tersamar, potongan knowledge. **Tidak pernah**: `branch_id`, user id, thread id, isi pesanan.
4. Log ml-api tidak memuat teks: cukup hash cache key, panjang, intent, skor retrieval, keputusan (llm/fallback/tolak), kode error. Respons galat validasi sudah tidak menggemakan input (`core/errors.py`).
5. Knowledge hanya berisi info publik 2M (nomor CS resmi boleh, nomor pribadi staf tidak).
6. Celah yang diketahui: nama pihak ketiga yang tidak cocok pola lolos penyamaran.

## 5. Ambang retrieval dan cara menentukannya

- Golden set: `eval/golden_set/faq.jsonl` (≥20 pertanyaan dalam cakupan + passage id yang benar, ditulis dengan kata berbeda dari knowledge) dan `oos.jsonl` (≥10, WP-41, termasuk yang mirip topik belanja tetapi bukan layanan 2M).
- `run_eval.py --calibrate` mencatat skor top-1 tiap pertanyaan per retriever. Pilih **T_ret tertinggi** yang menjaga recall dalam cakupan ≥90% (skor ≥ T dan passage benar di top-3), lalu laporkan berapa OOS yang lolos. Bila dua distribusi tumpang tindih, utamakan menolak dan perbaiki knowledge untuk pertanyaan yang tumpang tindih; jangan menurunkan ambang diam-diam.
- Ambang disimpan di `knowledge/thresholds.json` dengan kunci model embedding (`lexical`, `nomic-embed-text`, `gemini-…`) beserta `knowledge_version` saat kalibrasi. Kunci tidak ada → pakai gerbang leksikal + warning; versi beda → warning. Kalibrasi wajib diulang setelah migrasi ke Gemini (skala skor beda) dan setiap knowledge berubah. `T_oos` awal 0,6, ditentukan dengan cara yang sama dari `oos.jsonl` vs `faq.jsonl`.

## 6. Failure mode

| Kasus | Deteksi | Perilaku | Uji tanpa LLM asli |
|---|---|---|---|
| Timeout | LLM > 4 s | tanpa retry → fallback; breaker +1 | `FakeLLM(delay)` + timeout 50 ms di Settings |
| Kuota habis | 429/`QuotaExceeded` provider, atau RPM/RPD lokal | breaker OPEN langsung → fallback; `/health` llm down | `FakeLLM` melempar `QuotaExceeded`; RPD=1, dua request |
| LLM down | jaringan/5xx | retry ≤1 bila sisa tenggat cukup → fallback; 3× → OPEN; HALF_OPEN probe | `FakeLLM` gagal N kali; jam suntikan untuk cooldown |
| Embedder down | galat embed query | retrieval leksikal + `T_ret[lexical]` | `FakeEmbedder` melempar; dense tak pernah siap |
| Skor retrieval rendah | top-1 < T_ret | tolak, `sources=[]`, tanpa LLM | fixture knowledge + pertanyaan luar topik; `FakeLLM` harus 0 panggilan |
| Input terlalu panjang | message >500, turn >1000, body >64 KB | 413 `AI_INPUT_TOO_LONG` (bukan 400), tanpa LLM | TestClient |
| Prompt injection | regex (abaikan/ignore instruksi, "system prompt", peran palsu) | lewati LLM → fallback; log flag | pesan injeksi, `FakeLLM` 0 panggilan |
| Injeksi lolos regex | keluaran: JSON rusak, `source_ids` ⊄ diambil, angka/URL tak ada di potongan | buang jawaban → fallback | `FakeLLM` mengembalikan jawaban "patuh injeksi" |
| Knowledge gagal dimuat | indeks kosong saat boot | `/v1/chat` 503 `AI_UNAVAILABLE`; `/v1/intent` tetap jalan | direktori knowledge kosong |
| Cold start berantai | di luar ml-api | Node 504 `AI_TIMEOUT`, UI WP-16 menampilkan pesan + chat admin | tidak bisa diuji lokal; ukur di WP-20 |

Pertahanan injeksi struktural: pesan dan history diapit `<pertanyaan>…</pertanyaan>` (token pembatas dibuang dari input), potongan di `<sumber id=…>`; system prompt menyatakan isi tag adalah data. Keluaran wajib JSON `{answer, source_ids, answerable}`; `answerable=false` → tolak. `max_output_tokens` 256.

**Uji tanpa LLM asli:** antarmuka `LLMProvider.generate(prompt, *, max_tokens, timeout) -> LLMResult` dan `Embedder.embed(texts)`, dipilih lewat `LLM_PROVIDER=fake|ollama|gemini` dan `EMBED_PROVIDER`; `FakeLLM`/`FakeEmbedder` berskrip (jawaban, jeda, galat, hitungan panggilan); jam dan Settings disuntikkan; fixture `tests/fixtures/knowledge/`. `AI_CHAOS` (WP-43) nanti menjadi dekorator di atas provider, bukan cabang di kode chat.

## 7. Urutan implementasi

**14a (tanpa panggilan jaringan; pytest penuh tanpa kunci):** loader + pemecah knowledge, retriever leksikal, `thresholds.json` + `run_eval.py --calibrate`, fallback ekstraktif, routing intent, `POST /v1/chat` (semua jawaban ekstraktif, `fallback_used=true`), pemetaan 413, mask ulang, log tanpa teks, 503 bila knowledge kosong. Tes: skor rendah, terlalu panjang, OOS, PII tersamar di log/cache key, knowledge kosong. Butuh minimal fixture knowledge; isi nyata (`knowledge/*.md`, Haiku, fakta 2M saja) paralel.

**14b:** antarmuka provider + `fake`/`ollama`/`gemini`, embedder + FAISS latar, breaker, tenggat/retry, batas laju, cache, `prompts/faq-v1.md` (template + 3 few-shot: jawab bersumber, tolak, abaikan injeksi), validasi keluaran, heuristik injeksi, `/health` llm, isi `usage`, usulan perubahan kontrak cap bulanan. Dependensi baru (`faiss-cpu`, klien HTTP) masuk `docs/SOURCES.md` pada commit yang sama. Selesai WP-14 = 20 pertanyaan `faq.jsonl` dijawab dari sumber dengan Ollama, lalu diulang dengan Gemini setelah migrasi.

## 8. Asumsi yang belum terbukti

1. **Cold start berantai (belum diukur).** Render free menidurkan Node dan ml-api terpisah, masing-masing 30–60 s untuk bangun. Request pertama setelah idle hampir pasti melewati timeout Node 8 s → `AI_TIMEOUT`; bila keduanya tidur, ml-api baru dibangunkan setelah Node bangun (berurutan, 60–120 s). Usulan: Node mengirim `GET /health` ke ml-api tanpa menunggu saat boot dan saat panel asisten dibuka, plus ping anti-tidur WP-20. Menaikkan timeout tidak menolong pengguna yang menunggu 60 s.
2. Latensi Gemini Flash p95 < 4 s dari region Render, batas RPM/RPD free tier, dan apakah prompt free tier dipakai Google: belum dicek di sumber resmi.
3. Skor dan latensi Ollama lokal tidak mewakili Gemini; ambang dan timeout dikalibrasi ulang.
4. ml-api + FAISS + klien Gemini < 512 MB (intent saja puncak 136 MB): belum diukur.
5. Satu instance: cache, breaker, batas laju hilang tiap tidur/restart. Diterima untuk free tier.
6. `knowledge/*.md` belum ada; target 20 pertanyaan bergantung padanya.
