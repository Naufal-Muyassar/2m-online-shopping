# Plan: hasil kerja DS ke fitur AE (`/gas`)

Dibuat 2026-12-05. Setiap langkah dijalankan di sesi terpisah dengan `/gas <n>`. Skill membaca **hanya blok langkah itu** dan bagian 1 dokumen ini, bukan seluruh dokumen.

Sumber DS: `folder-ds/data-science-*.zip` dan `folder-ds/dashboard-*.zip` (drop 2026-12-05), plus `data-science/` yang sudah ada di repo.

## 1. Aturan bersama untuk semua langkah

- **Cabang:** satu cabang per langkah, `feat/gas-<nn>-<slug>`, dibuat dari `main` terbaru. Jika `feat/wp-45-eta` belum di-merge ke `main`, langkah 3 ke atas berhenti dan melapor, karena kolom `eta_*` belum ada di `main`.
- **Prasyarat:** langkah bergantung hanya pada langkah yang disebut di baris "Butuh". Jika langkah itu belum ditandai `[x]` di bagian 3, berhenti dan laporkan. Jangan mengerjakannya diam-diam.
- **Desain dulu.** Langkah 2 menghasilkan `docs/design/ds-ae-router.md`. Langkah 3–8 mengikuti dokumen itu. Jika dokumen itu bertentangan dengan blok langkah di sini, ikuti dokumen desain dan catat perbedaannya.
- **Arsitektur:** router intent ada di **Node (`apps/api/src/modules/ai-gateway`)**, karena Node memegang `userId`, DB, dan kuota. ml-api tetap internal dan **tidak** membaca Postgres. Jawaban yang berasal dari data (pesanan, stok, ongkir) dibuat dengan **template di Node, tanpa LLM**, supaya kode pesanan, alamat, dan nama tidak pernah sampai ke LLM.
- **Kepemilikan data:** pelanggan hanya boleh melihat pesanannya sendiri. Setiap query memakai `user_id = $userId`. Tes IDOR wajib ada.
- **Kanal:** Telegram (WP-40, belum dibuat) hanya mendapat intent publik. Router menerima `channel` dan menolak `cek_pesanan` di luar aplikasi dengan arahan untuk membuka aplikasi.
- **Uji lokal:** stack `2m-local` (`pnpm local:up`, `local:api`, `local:web`). `DATABASE_URL` harus menunjuk DB lokal. Jangan pernah menjalankan `db:reset*` dengan `.env` root.
- **Migrasi:** berkas berikutnya `1761000000018_*` (cek nomor terakhir dulu). Sertakan blok SQL Supabase idempoten di laporan akhir, sesuai CLAUDE.md. Migrasi lokal dijalankan lewat `psql` via `docker exec`, karena hook Blast Radius menahan `db.ts migrate`.
- **UI:** ikuti skill `2m-design`. Setiap aksi berupa tombol `.btn`, tidak boleh teks tautan.
- **Selesai berarti:** `pnpm typecheck && pnpm test && pnpm lint` hijau. Untuk langkah ml-api, `pytest` di `services/ml-api` juga hijau. Commit conventional dengan `docs/SOURCES.md` pada commit yang sama bila ada sumber baru. Langkah ditandai `[x]` di bagian 3 beserta tanggal. PR tidak di-merge oleh model.
- **Laporan akhir:** paling banyak 10 baris: berkas berubah, hasil tes, yang belum terverifikasi, dan langkah berikutnya.

## 2. Ringkasan langkah dan model

| # | Langkah | Model | Effort | Butuh | Catatan |
|---|---|---|---|---|---|
| 1 | Impor artefak DS yang belum masuk repo | Haiku 5.5 | Low | – | Mekanis; tinjau hasilnya |
| 2 | Desain router intent (tanpa kode) | **Opus 5.5** | High | 1 | Menentukan kontrak; tinjau manual sebelum langkah 3 |
| 3 | Kerangka router di ai-gateway | Sonnet 5.5 | Medium | 2 | Perubahan kontrak ditandai ke FS |
| 4 | Cek status pesanan + ETA | Sonnet 5.5 | Medium | 3 | Lanjutkan dengan `/security-audit ai-gateway` |
| 5 | Catalog Search (WP-51) | Sonnet 5.5 | Medium | – | Bisa paralel dengan 2–4 |
| 6 | Info stok lewat chatbot | Sonnet 5.5 | Medium | 3, 5 | |
| 7 | Ongkir dari aturan pricing, bukan grid DS | Sonnet 5.5 | Medium | 3 | |
| 8 | Komplain diteruskan ke admin | Sonnet 5.5 | Medium | 3 | |
| 9 | Tampilan jawaban terstruktur di customer-web | Sonnet 5.5 | Medium | 4 | Skill `2m-design`; uji di ponsel |
| 10 | Evaluasi routing per intent | Sonnet 5.5 | Low | 4, 6, 7, 8 | |
| 11 | Model sentimen di ml-api (WP-52a) | Sonnet 5.5 | Medium | 1 | Bisa paralel dengan 2–10 |
| 12 | Fitur ulasan + ringkasan sentimen admin (WP-52b) | Sonnet 5.5 | Medium | 11 | Ada migrasi |
| 13 | Desain varian ukuran & ecer | **Opus 5.5** | High | – | Perlu kesepakatan FS (Alga) |
| 14 | Implementasi varian & ecer + jawaban chatbot | Sonnet 5.5 | Medium | 13, 6 | Ada migrasi |
| 15 | Penutup: plan, README, SOURCES | Haiku 5.5 | Low | semua yang dikerjakan | |

Naik ke Opus 5.5 High (Prompt F playbook) bila satu langkah Sonnet buntu dua kali.

Urutan saran: 1 → 2 → 3 → 4 → 9 (demo pertama: "pesanan saya sampai kapan?"), lalu 5 → 6, 7, 8 → 10. Langkah 11–12 dan 13–14 adalah jalur terpisah.

## 3. Langkah

### Langkah 1 — Impor artefak DS yang belum masuk repo
- [x] Selesai (2026-12-07). Berkasnya sudah masuk `main` lewat PR #33 (WP-45), identik dengan commit `484d8a0`; SOURCES sudah memuat baris `wrangling_dan_analisis/data/`.
- **Model:** Haiku 5.5, Low. **Butuh:** –. **Cabang:** `feat/gas-01-ds-import`.
- **Tujuan:** repo memuat bahan DS yang dirujuk langkah lain, tanpa CSV mentah yang besar.
- **Kerjakan:**
  1. Ekstrak `folder-ds/data-science-*.zip` ke direktori sementara di scratchpad, **bukan** ke repo.
  2. Salin ke `data-science/wrangling_dan_analisis/` hanya: `README.md`, `docs/*.md`, `data/clean/kamus_data.csv`, `data/clean/grid_jarak_hasil.csv`, `data/clean/parameter_model_bersih.csv`, `data/clean/motor_klaster_bersih.csv`, `src/model_biaya.py`, `src/config.py`. Jangan salin `data/raw/`, `order_log_*`, `.xlsx`, atau `.png`.
  3. Bandingkan `intent/`, `sentiment/`, dan `eta_pp6/` di zip dengan versi repo. Laporkan perbedaannya saja, jangan menimpa.
  4. Bila `folder-ds/dashboard-*.zip` lebih baru daripada `data-science/dashboard/`, laporkan perbedaannya. Dasbor milik DS (WP-44), jadi jangan diubah.
  5. Catat sumber di `docs/SOURCES.md` (data sintetis, `sumber_data = SINTETIS_SIMULASI`).
- **Selesai bila:** berkas di atas ada di repo, SOURCES diperbarui, dan laporan perbedaan diberikan.

### Langkah 2 — Desain router intent (tanpa kode)
- [x] Selesai (2026-12-07). Hasil: `docs/design/ds-ae-router.md`; perbedaan dengan blok langkah ada di bagian 11 dokumen itu.
- **Model:** Opus 5.5, High. **Butuh:** 1. **Cabang:** `docs/gas-02-router-design`.
- **Tujuan:** `docs/design/ds-ae-router.md`, dokumen yang cukup jelas untuk dikerjakan Sonnet tanpa menebak.
- **Baca:** `apps/api/src/modules/ai-gateway/{service,client,repo,routes}.ts`, `services/ml-api/app/services/chat.py` (bagian alur `answer`), `services/ml-api/app/schemas/intent.py`, `docs/design/wp-14-llm-rag.md`, `packages/shared/src/contracts` (asisten), `apps/api/src/modules/orders/{customer,eta-prediction,tracking}.ts`, `apps/api/src/modules/catalog/stock.ts`, `apps/api/src/modules/pricing/service.ts`, dan `data-science/wrangling_dan_analisis/docs/03_*.md`.
- **Putuskan dan tulis:**
  1. **Alur:** Node memanggil `/v1/intent` dulu, lalu memilih penangan. Bandingkan dengan alternatif "ml-api mengembalikan intent di `/v1/chat`, lalu Node menimpa jawabannya", dari sisi latensi, kuota, dan cold start Render.
  2. **Tabel penangan:** `cek_pesanan` → pesanan; `tanya_produk` → stok (atau RAG bila produk tidak cocok); `tanya_ongkir` → pricing; `komplain` → serah ke admin; `info_umum` → RAG; `di_luar_konteks` → tolak. Tetapkan ambang confidence: di bawah ambang, jatuh ke `/v1/chat`.
  3. **Bentuk respons:** tambahan opsional pada kontrak asisten, misalnya `card` bertipe `order_status | stock | shipping | handoff`, dengan field per tipe. Jawaban teks tetap wajib agar Telegram dan riwayat lama tetap jalan.
  4. **Pemilihan pesanan:** kode pesanan disebut atau tidak; bila tidak, ambil pesanan aktif terbaru; bila ada beberapa yang aktif, tampilkan daftar pendek. Kode pesanan orang lain harus ditolak dengan pesan yang sama seperti "tidak ditemukan".
  5. **Masking:** urutan masking terhadap ekstraksi kode pesanan. `maskPii` sekarang berjalan lebih dulu, jadi pastikan kode pesanan tidak ikut tersamarkan.
  6. **Kuota dan log:** apakah jawaban template dihitung ke `llm_usage` (saran: dicatat dengan `model = 'template'`, tidak memotong kuota LLM). Tidak ada PII di log.
  7. **Kanal:** perilaku per `channel` (`web`, `telegram`).
  8. **Ongkir:** sumber angka adalah aturan pricing cabang. `grid_jarak_hasil.csv` hanya bahan analisis dan tidak boleh disebut ke pelanggan.
  9. **Rencana tes:** per penangan, IDOR, kanal, ambang, dan fallback ketika ml-api mati.
- **Selesai bila:** dokumen ada, setiap keputusan punya alasan satu baris, tanpa kode. Ingatkan pengguna untuk meninjau sebelum `/gas 3`.

### Langkah 3 — Kerangka router di ai-gateway
- [x] Selesai (2026-12-07). Kerangka di `ai-gateway/router.ts`; semua penangan masih jatuh ke chat. Jalur pencatatan dan kuota jawaban template (desain bagian 6) sudah ikut dibuat.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 2. **Cabang:** `feat/gas-03-intent-router`.
- **Kerjakan:** sesuai `docs/design/ds-ae-router.md`:
  1. `mlIntent()` di `client.ts` (skema `intentResponseSchema` sudah ada).
  2. `router.ts` berisi tabel penangan. Untuk sementara semua penangan memanggil `mlChat`, kecuali `di_luar_konteks`.
  3. Tambahan kontrak di `packages/shared/src/contracts` (field `card` opsional, `channel`).
  4. Bila `/v1/intent` gagal atau timeout, jatuh ke `mlChat` seperti sekarang. Asisten tidak boleh jadi lebih rapuh.
  5. Tes dengan ml-api palsu: pemilihan penangan, ambang, dan jalur fallback.
- **Selesai bila:** perilaku untuk pengguna tidak berubah, tes hijau, dan perubahan kontrak disebut untuk FS (Alga).

### Langkah 4 — Cek status pesanan + ETA
- [x] Selesai (2026-12-08). Penangan di `ai-gateway/order-status.ts`; diuji lewat API di stack lokal. Audit `ai-gateway`: tidak ada temuan kritis atau tinggi.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 3. **Cabang:** `feat/gas-04-order-status`.
- **Kerjakan:**
  1. Penangan `cek_pesanan`: ekstraksi kode pesanan, query pesanan milik `userId` (status, waktu, `eta_predicted_minutes`, `eta_range_low/high`, `eta_predicted_at`), lalu jawaban template Bahasa Indonesia per status. ETA hanya disebut untuk status pengantaran, sebagai rentang jam ("perkiraan tiba 14.10–14.25"), dengan fallback ke perhitungan `tracking.ts` bila prediksi kosong.
  2. Pakai ulang query dari modul `orders` bila ada; jangan menyalin SQL.
  3. `card: order_status` berisi `order_id` untuk tombol "Lihat pesanan" di langkah 9.
  4. Tes: pesanan sendiri, pesanan orang lain (IDOR, harus terlihat sama dengan "tidak ada"), tanpa pesanan, beberapa pesanan aktif, ETA kosong, dan kanal telegram ditolak.
- **Setelah itu:** jalankan `/security-audit ai-gateway` di sesi yang sama dan perbaiki temuan yang kritis.
- **Selesai bila:** "pesanan saya sampai kapan?" dijawab dengan benar di stack lokal (uji lewat API), tes hijau.

### Langkah 5 — Catalog Search (WP-51)
- [x] Selesai (2026-12-08). `searchProducts` di `catalog/repo.ts`; hasil salah ketik hanya dipakai bila tidak ada yang cocok persis. Migrasi `1761000000022_catalog_search`.
- **Model:** Sonnet 5.5, Medium. **Butuh:** –. **Cabang:** `feat/gas-05-catalog-search`.
- **Kerjakan:** blok WP-51 di `docs/PROJECT_PLAN.md` (Postgres FTS `simple` + `pg_trgm` + tabel `search_synonyms`, tanpa LLM). Sediakan fungsi `searchProducts(db, branchId, text, limit)` yang dipakai katalog dan juga chatbot. Isi sinonim sembako umum (minyak/migor, gula pasir, telur/telor, beras, dll.). Ada migrasi, jadi sertakan blok SQL Supabase.
- **Selesai bila:** pencarian di katalog memakai fungsi ini, tes mencakup salah ketik dan sinonim, WP-51 dicentang di plan.

### Langkah 6 — Info stok lewat chatbot
- [x] Selesai (2026-12-08). Penangan di `ai-gateway/stock-answer.ts`. Pada data seed lokal, sebagian besar pertanyaan produk dataset masih jatuh ke chat (produk atau merek tidak ada di katalog, atau menyebut dua produk); ukur lagi di langkah 10.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 3, 5. **Cabang:** `feat/gas-06-stock-answer`.
- **Kerjakan:** penangan `tanya_produk`: ambil nama produk dari pesan, panggil `searchProducts` di cabang pelanggan, lalu stok jual dari `catalog/stock.ts` (rumus yang sama dengan katalog: snapshot − reservasi − buffer). Jawaban template: tersedia / sisa sedikit / habis. Angka stok tepat tidak perlu disebut kecuali kebijakan katalog sudah menampilkannya. Jika tidak ada produk yang cocok, jatuh ke RAG. `card: stock` berisi daftar ≤3 produk.
- **Selesai bila:** tes untuk cocok, tidak cocok, habis, dan cabang tanpa stok hijau.

### Langkah 7 — Ongkir dari aturan pricing
- [x] Selesai (2026-12-08). Penangan di `ai-gateway/shipping-answer.ts`; rumus jarak dipakai bersama checkout (`routeDistanceKm`). Diuji dengan ml-api palsu; `ongkir.md` diperbaiki, evaluasi RAG belum diulang.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 3. **Cabang:** `feat/gas-07-shipping-answer`.
- **Kerjakan:** penangan `tanya_ongkir`. Jika pelanggan punya alamat tersimpan dan cabang dipilih, hitung ongkir dengan logika pricing (tanpa keranjang, tanpa mengunci cart); jika tidak, jawab dari aturan tarif cabang (tarif dasar + per km). Periksa `services/ml-api/knowledge/ongkir.md` terhadap aturan pricing yang sebenarnya dan perbaiki bila berbeda. Jangan memakai angka dari `grid_jarak_hasil.csv`.
- **Selesai bila:** angka chatbot sama dengan angka checkout untuk alamat yang sama (ada tes), dan `ongkir.md` sesuai.

### Langkah 8 — Komplain diteruskan ke admin
- [x] Selesai (2026-12-08). Penangan di `ai-gateway/complaint-handoff.ts`, termasuk kartu lunak di bawah ambang. Tombol memakai kartunya di langkah 9.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 3. **Cabang:** `feat/gas-08-complaint-handoff`.
- **Kerjakan:** penangan `komplain`: jawab dengan empati singkat lewat template, lalu tawarkan `card: handoff` yang membuka thread chat admin cabang (`chat/service.ts` `openThread`). Thread **tidak** dibuat otomatis; pelanggan yang menekan tombol. Bila pesan menyebut pesanan, sertakan `order_id` milik pelanggan.
- **Selesai bila:** tes hijau dan tidak ada thread yang terbuat tanpa aksi pelanggan.

### Langkah 9 — Tampilan jawaban terstruktur di customer-web
- [x] Selesai (2026-12-08). Kartu di `features/assistant/AssistantCard.tsx`, termasuk kartu ongkir; halaman asisten kini mengirim `branch_id` cabang terakhir. Diverifikasi di stack lokal (desktop dan 375 px).
- **Model:** Sonnet 5.5, Medium. **Butuh:** 4 (kartu lain ditambahkan bila langkahnya sudah selesai). **Cabang:** `feat/gas-09-assistant-cards`.
- **Kerjakan:** di `apps/customer-web/src/features/assistant/AssistantMessage.tsx`, render `card`: status pesanan + rentang ETA + tombol "Lihat pesanan"; stok (daftar produk + tombol ke produk); handoff (tombol "Chat admin"). Semua aksi berupa `.btn`. Ikuti skill `2m-design`. Pesan lama tanpa `card` tetap tampil seperti sekarang.
- **Selesai bila:** diverifikasi di browser pane pada stack lokal (desktop + preset mobile) dengan screenshot.

### Langkah 10 — Evaluasi routing per intent
- [x] Selesai (2026-12-08). Laporan di bagian "Evaluasi routing" `intent_report.md` (`pnpm --filter api eval:routing`): akurasi golden set 0,861; presisi template kanal app 30/32. Golden set ditulis Claude, belum ditinjau tim; ambang dan `t_oos` tidak diubah.
- **Model:** Sonnet 5.5, Low. **Butuh:** 4, 6, 7, 8. **Cabang:** `feat/gas-10-routing-eval`.
- **Kerjakan:** golden set routing (≥10 pesan per intent, ditulis tangan, bukan dari dataset latih) di `services/ml-api/eval/golden_set/routing.jsonl`, tes Node yang memastikan setiap pesan sampai ke penangan yang benar (intent dipalsukan sesuai label), dan laporan akurasi intent nyata pada set itu di `services/ml-api/eval/intent_report.md`. Catat keterbatasan: data sintetis.
- **Selesai bila:** laporan ada dan angkanya berasal dari run yang benar-benar dijalankan.

### Langkah 11 — Model sentimen di ml-api (WP-52a)
- [x] Selesai (2026-12-08). `app/sentiment.py`, split beku `datasets/sentiment_v1.csv`; terpilih LinearSVC terkalibrasi (F1 makro test 0,821; image 105 MiB). Slang, negasi, dan sindiran sering salah (4/8 contoh), jadi di langkah 12 rating tetap sumber utama.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 1. **Cabang:** `feat/gas-11-sentiment-model`.
- **Kerjakan:**
  1. Data: `data-science/sentiment/dataset_ulasan_clean_biner.csv` (positif 122 / negatif 121). Kelas `netral` hanya 7 baris, jadi model **biner**. Netral ditentukan dari rating di sisi aplikasi, bukan oleh model.
  2. Latih ≥2 model (mis. TF-IDF + LogisticRegression, TF-IDF + LinearSVC), split bertingkat yang dibekukan, metrik F1 makro + confusion matrix. Pakai ulang `app/preprocess.py`. Tanpa torch.
  3. `POST /v1/sentiment` (internal, `X-Internal-Key`), dimuat saat boot seperti model intent, plus versi model di `/health`.
  4. `services/ml-api/eval/sentiment_report.md`: hasil, perbandingan model, dan keterbatasan (label diturunkan dari rating; data sintetis; 250 baris).
  5. Kontrak di `contracts/ml-api.openapi.json`.
- **Selesai bila:** pytest hijau, laporan dari run nyata, RAM tetap di bawah target.

### Langkah 12 — Fitur ulasan + ringkasan sentimen admin (WP-52b)
- [x] Selesai (2026-12-08). `modules/reviews`, tab admin "Ulasan", migrasi `1761000000023_order_reviews`. Positif/netral/negatif dihitung dari bintang; sentimen model hanya penanda di daftar ulasan negatif. Komentar yang belum dinilai diisi ulang tiap 5 menit.
- **Model:** Sonnet 5.5, Medium. **Butuh:** 11. **Cabang:** `feat/gas-12-reviews`.
- **Kerjakan:**
  1. Migrasi tabel `order_reviews` (satu per pesanan, hanya pesanan `DELIVERED` milik pelanggan, rating 1–5, komentar ≤500, `sentiment`, `sentiment_model_version`). Sertakan blok SQL Supabase.
  2. API pelanggan untuk mengirim ulasan. Sentimen dihitung lewat ml-api secara best effort: bila ml-api mati, ulasan tetap tersimpan dengan `sentiment = null` dan diisi ulang belakangan. Komentar disamarkan dengan `maskPii` sebelum dikirim.
  3. customer-web: form ulasan di detail pesanan yang sudah terkirim.
  4. admin-web: ringkasan per cabang (jumlah positif/negatif/netral-dari-rating, tren, ulasan negatif terbaru) dengan filter cabang dan periode.
- **Selesai bila:** alur ujung ke ujung diverifikasi di stack lokal dengan screenshot, tes IDOR untuk ulasan, dan WP-52 dicentang.

### Langkah 13 — Desain varian ukuran & ecer
- [x] Selesai (2026-12-08). Hasil: `docs/design/product-variants.md`. Varian = SKU penuh yang digrup (`product_groups`), ecer = SKU sendiri dengan `is_ecer` dan stok sendiri; keranjang, stok, dan pricing tidak berubah. Langkah 14 menunggu jawaban F1–F5 (Alga) dan T1–T3 (pemilik toko) di bagian 9.
- **Model:** Opus 5.5, High. **Butuh:** –. **Cabang:** `docs/gas-13-variants-design`.
- **Tujuan:** `docs/design/product-variants.md`, tanpa kode.
- **Putuskan:** model data (`product_groups` + `products.group_id` + label varian, atau atribut di `products`), cara menandai bisa ecer (flag per SKU, atau SKU ecer tersendiri dengan `unit` dan berat sendiri, dan bagaimana stok ecer berhubungan dengan stok utuh), dampak ke katalog, keranjang, pricing (berat), dan stok, sumber data awal (`data-science/dashboard/data/master_sku.csv`? periksa isinya), serta jawaban chatbot ("minyak ada ukuran apa saja?", "gula bisa beli ½ kg?").
- **Selesai bila:** dokumen ada dengan daftar pertanyaan terbuka untuk FS (Alga) dan pemilik toko. Ingatkan pengguna bahwa langkah 14 menunggu kesepakatan itu.

### Langkah 14 — Implementasi varian & ecer + jawaban chatbot
- [x] Selesai (2026-12-08). Migrasi `1761000000024_product_variants`, tombol "Ukuran" di halaman produk, kelola grup di katalog super_admin, penangan `tanya_produk` menjawab ukuran dan ecer. Golden set routing 78 pesan: akurasi 0,872. Pertanyaan ukuran/ecer yang diberi confidence di bawah 0,3 oleh model kini lolos dari 0,25 (`ds-ae-router.md` bagian gerbang khusus).
- **Model:** Sonnet 5.5, Medium. **Butuh:** 13 (disepakati), 6. **Cabang:** `feat/gas-14-variants`.
- **Kerjakan:** sesuai `docs/design/product-variants.md`: migrasi + seed, kontrak, katalog customer-web (pilih varian berupa tombol), admin kelola varian, lalu perluas penangan `tanya_produk` agar menyebut varian dan status ecer. Sertakan blok SQL Supabase.
- **Selesai bila:** tes hijau dan diverifikasi di browser.

### Langkah 15 — Penutup
- [x] Selesai (2026-12-08). Status di `PROJECT_PLAN.md` (AE-P4, FS-I3, DS-P5, WP-51, WP-52) dan satu baris log bagian 9; README ml-api mendapat bagian routing. SOURCES tidak berubah: sumber sentimen (scikit-learn, `sentiment_v1.csv`) dan routing sudah tercatat di langkah sebelumnya.
- **Model:** Haiku 5.5, Low. **Butuh:** langkah yang sudah dikerjakan. **Cabang:** `docs/gas-15-wrap`.
- **Kerjakan:** perbarui status butir di `docs/PROJECT_PLAN.md` (AE-P4, FS-I3, DS-P5, WP-51, WP-52), tambah satu baris log di bagian 9, README ml-api (endpoint sentimen, routing), dan `docs/SOURCES.md`. Jangan mengubah bagian lain.
- **Selesai bila:** diff hanya menyentuh dokumen.
