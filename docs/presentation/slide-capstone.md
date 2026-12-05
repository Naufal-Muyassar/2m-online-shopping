# Slide Presentasi Capstone A26-CS213 — 2M Sembako

Kerangka isi slide mengikuti lima bagian wajib: latar belakang, solusi, hasil pengembangan dan demo, pengujian dan keterbatasan, kesimpulan. Tiap slide berisi poin yang tampil di layar, visual yang disarankan, dan catatan pembicara.

Angka diambil dari repo per 5 Des 2026 (`README.md`, `services/ml-api/eval/*.md`, `docs/reports/`). Bagian bertanda **[ISI]** belum ada datanya di repo dan perlu dilengkapi tim sebelum presentasi.

Target durasi: ±10 menit + demo ±3–4 menit.

---

## Slide 0 — Judul

- **2M Sembako: Pemesanan Online, Kurir Mandiri, dan Asisten AI untuk UMKM Sembako**
- Tim A26-CS213 — Asah 2026
- Full-Stack: Alga Firmansyah, Zoelkiflie Ahmadhani · AI Engineer: Mohammad Hafizh Ayatillah (Project Lead), Naufal Muyassar · Data Science: Dian Anggun Sari, Ida Masruroh

**Visual:** logo/nama 2M + mockup tiga layar (customer, kurir, admin) berjajar.

---

# Bagian 1 — Latar belakang dan masalah UMKM

## Slide 1 — Konteks: toko sembako 2M

- 2M adalah toko sembako dengan **beberapa cabang** yang melayani rumah tangga dan pelanggan UMKM (warung, katering, usaha kecil).
- Pesanan selama ini masuk lewat chat dan telepon, lalu diantar kurir milik toko sendiri.
- **[ISI]** satu angka konteks UMKM nasional (mis. jumlah UMKM atau tingkat adopsi digital), dengan sumber resmi (Kemenkop UKM / BPS).

**Visual:** foto toko/cabang atau ilustrasi alur lama: pelanggan → chat WA → admin catat manual → kurir.

## Slide 2 — Masalah yang ditemukan

| Pihak | Masalah |
|---|---|
| Pelanggan | Sulit memesan online dengan **alamat yang jelas**; tidak tahu status dan posisi pesanan |
| Toko / admin | Belum punya sistem untuk **mengatur kurir sendiri**, mencatat pengiriman, stok kurang saat disiapkan, dan refund |
| Kurir | Upah, saldo, dan **penarikan** dicatat manual, rawan selisih |
| Admin chat | Pertanyaan berulang (ongkir, cara bayar, jam buka, retur) menyita waktu |

**Catatan pembicara:** tekankan bahwa masalahnya bukan cuma "belum punya toko online", tapi operasional kurir mandiri dan beban menjawab pertanyaan yang sama berulang kali.

---

# Bagian 2 — Solusi, fitur utama, dan manfaat bagi UMKM

## Slide 3 — Solusi: satu platform, tiga aplikasi + asisten AI

- **Customer Web** — katalog, keranjang, alamat dengan peta, checkout, pembayaran (mode simulasi), status dan pelacakan kurir, chat dengan admin (termasuk foto untuk retur), **Asisten AI**.
- **Courier PWA** — daftar tugas, proses pengiriman, foto bukti, mode offline, pelacakan posisi, saldo dan penarikan.
- **Admin Web** — pengaturan cabang, kurir, papan pesanan langsung (live board), kekurangan barang (short-pick), refund, rekonsiliasi kas, chat pelanggan, dasbor metrik.
- **Asisten AI** — menjawab FAQ pelanggan 24 jam berbasis pengetahuan toko (RAG) + klasifikasi maksud pesan.

**Visual:** diagram arsitektur sederhana:

```
Customer Web ─┐
Courier PWA ──┼─► API Express (Node) ──► Postgres (Supabase), Redis (Upstash), S3 (foto bukti)
Admin Web ────┘            │
                           └─(X-Internal-Key)─► ml-api FastAPI ──► LLM (Gemini Flash) + FAISS
```

## Slide 4 — Fitur AI: Asisten 2M

- **Klasifikasi intent** (6 kelas): `cek_pesanan`, `tanya_ongkir`, `tanya_produk`, `info_umum`, `komplain`, `di_luar_konteks`.
- **Chatbot RAG**: pertanyaan → cari potongan dari knowledge toko (5 topik: layanan, ongkir, pembayaran, pesanan, refund) → embedding + FAISS → LLM merangkai jawaban **hanya dari sumber**, lengkap dengan rujukan sumbernya.
- **Aman dan hemat**:
  - ml-api internal, hanya bisa dipanggil backend (frontend tidak memegang kunci LLM).
  - Data pribadi (nama, telepon, alamat, kode pesanan) **disamarkan** sebelum sampai ke LLM.
  - Batas harian 20 pertanyaan/pengguna dan 500 global, biaya Rp0 (free tier Gemini).
  - Bila LLM gagal: *circuit breaker* + jawaban ringkas langsung dari FAQ.
  - Pertanyaan di luar layanan (resep, cuaca, PR) dan upaya *prompt injection* ditolak dengan sopan dan diarahkan ke admin.

**Visual:** screenshot tombol asisten (robot) di customer-web + satu percakapan dengan label sumber.

## Slide 5 — Manfaat bagi UMKM

| Manfaat | Dari fitur |
|---|---|
| Pesanan masuk rapi dengan alamat di peta, tidak salah kirim | Alamat + peta, checkout |
| Toko bisa menjalankan **kurir sendiri** tanpa biaya platform ekspedisi | Courier PWA, dispatch, saldo kurir |
| Pelanggan tahu status dan posisi pesanan, chat admin berkurang | Status + pelacakan |
| Pertanyaan berulang dijawab otomatis 24 jam | Asisten AI |
| Uang kurir dan kas lebih transparan | Saldo, penarikan, rekonsiliasi kas |
| Banyak cabang dikelola dari satu sistem | Admin multi-cabang |

**Catatan pembicara:** hubungkan tiap manfaat ke masalah di Slide 2.

---

# Bagian 3 — Hasil pengembangan dan demo penggunaan

## Slide 6 — Yang sudah dibangun

- Monorepo pnpm: 3 aplikasi web (React + Vite), API Express (24 modul: pesanan, pembayaran, dispatch, routing, refund, saldo, chat, ai-gateway, dll.), ml-api FastAPI (Python).
- Deploy: Render (API, ml-api, situs statis) + Supabase + Upstash Redis + penyimpanan S3.
  - Customer Web: `https://twom-customer-web.onrender.com`
  - Admin Web: `https://twom-online-shopping-admin-web.onrender.com`
  - Courier PWA: `https://twom-online-shopping-pwa.onrender.com`
  - API (web service): `https://twom-online-shopping.onrender.com`
  - ml-api (internal, hanya dipanggil API): `https://twom-ml-api.onrender.com`
- Pengembangan AI: LLM lokal (`qwen2.5:14b` di RTX 5060 Ti via Ollama, embedding `bge-m3`); saat deploy pindah ke **Gemini Flash-Lite** + `gemini-embedding-001` lewat antarmuka provider yang sama.

**Visual:** tangkapan halaman Render (layanan hidup) atau diagram stack.

## Slide 7 — Alur demo (skrip)

1. **Pelanggan** (ponsel): buka katalog → tambah ke keranjang → pilih alamat di peta → checkout → bayar simulasi.
2. **Admin**: pesanan muncul di live board → tugaskan kurir.
3. **Kurir** (PWA di ponsel): terima tugas → antar → unggah foto bukti → saldo bertambah.
4. **Pelanggan**: lihat status berubah dan posisi kurir.
5. **Asisten AI**: tanya
   - "ongkir ke rumah saya berapa?" → dijawab dari knowledge `ongkir`
   - "ada cod gak min" → dijawab bahwa 2M tidak menerima COD
   - "jam buka?" lalu "minggu juga?" → pertanyaan lanjutan nyambung
   - "resep rendang dong" → ditolak sopan, diarahkan ke admin

**Visual:** screenshot berurutan tiap langkah (atau video demo pendek). Siapkan cadangan rekaman bila Render sedang *cold start*.

**Catatan pembicara:** buka `/health` ml-api dan API beberapa menit sebelum presentasi supaya instance free tier sudah bangun.

---

# Bagian 4 — Hasil pengujian dan keterbatasan

## Slide 8 — Pengujian perangkat lunak

- Otomatis di CI: `pnpm typecheck`, `pnpm lint`, `pnpm test` (Vitest) dan `pytest` untuk ml-api.
- Per 1 Des 2026: **241 tes API lulus**, **45 tes pytest ml-api lulus**; smoke test demo 19 langkah lulus (baseline 8 Nov).
- Pengujian dilakukan di stack Docker lokal terisolasi sebelum deploy, bukan di database produksi.
- **[ISI]** jalankan ulang `pnpm test` dan `pytest` sebelum presentasi dan perbarui angkanya.

## Slide 9 — Pengujian model AI

**Klasifikasi intent** (data `intent_v1`, 339 train / 154 test beku):

| Kandidat | CV macro-F1 | Test macro-F1 |
|---|---|---|
| **TF-IDF karakter + Logistic Regression (dipilih)** | 0,809 | **0,800** |
| TF-IDF kata + LinearSVC | 0,793 | 0,767 |
| Embedding + Logistic Regression | 0,583 | 0,617 |

Dipilih karena tahan typo/singkatan, memberi skor keyakinan, dan ringan untuk Render free.

**Mutu jawaban chatbot** (Ragas + DeepEval, golden set 60 kasus buatan tim):

| Metrik | Skor |
|---|---|
| Faithfulness (jawaban didukung sumber) | 0,91 (Ragas) / 0,93 (DeepEval) |
| Answer relevancy | 0,73 (Ragas) |
| Potongan benar ikut terambil (recall) | 0,93 |
| FAQ dijawab LLM, bukan fallback | 32/32 |
| Latensi median | ±1,6 dtk (lokal); 0,8–1,6 dtk (Gemini) |
| Pertanyaan di luar konteks ditolak (uji retrieval) | 12/12 |

**Visual:** grafik batang perbandingan 3 kandidat intent + tabel metrik RAG.

**Catatan pembicara:** evaluasi menemukan 7 masalah nyata (COD tidak terjawab, pesanan orang lain, penolakan yang menyuruh mengulang, pertanyaan lanjutan); 4 sudah diperbaiki dan diuji ulang.

## Slide 10 — Keterbatasan

- **Data**: dataset intent dan golden set masih **sintetis/buatan tim**; akurasi di pesan pelanggan asli bisa lebih rendah. Kelas terlemah `info_umum` (F1 0,57).
- **Juri evaluasi**: juri LLM lokal 14B kadang salah membaca Bahasa Indonesia, jadi skor dipakai untuk membandingkan konfigurasi, bukan nilai mutlak.
- **Batas aman**: pass rate OOS + safety masih 9/18 sebelum perbaikan; skor belum diukur ulang setelah perbaikan.
- Beberapa jawaban masih menambah detail yang tidak ada di sumber (restok, letak menu Chat) dan "cara daftar" masih ditolak.
- **Infrastruktur**: Render free tier tidur saat sepi (*cold start* 30–60 dtk); kuota Gemini gratis terbatas.
- **Pembayaran** masih mode simulasi; integrasi Xendit ditunda.
- **Belum dikerjakan**: kanal Telegram, model ETA pengiriman (DS), aplikasi Android kurir (Capacitor).

---

# Bagian 5 — Kesimpulan

## Slide 11 — Kesimpulan

- 2M Sembako menjawab masalah utama UMKM sembako: **pesanan online yang rapi, kurir mandiri yang tercatat, dan beban pertanyaan berulang**.
- Tiga aplikasi + API sudah berjalan dan dapat diakses publik; asisten AI menjawab FAQ dengan faithfulness ±0,9 dan menolak pertanyaan di luar layanan.
- AI dibangun hemat dan aman: biaya Rp0, data pribadi disamarkan, ml-api internal, fallback saat LLM gagal.
- **Langkah berikutnya**: data chat asli dari 2M untuk melatih ulang intent, kanal Telegram, model ETA, pembayaran sungguhan, aplikasi Android kurir.

## Slide 12 — Terima kasih / tanya jawab

- Repo: `github.com/Naufal-Muyassar/2m-online-shopping`
- Coba sekarang: `https://twom-customer-web.onrender.com` (+ QR code ke URL ini)
- Kurir: `https://twom-online-shopping-pwa.onrender.com` · Admin: `https://twom-online-shopping-admin-web.onrender.com`

---

## Daftar screenshot yang perlu disiapkan

| # | Untuk slide | Layar |
|---|---|---|
| 1 | 3, 7 | Customer: katalog dan keranjang |
| 2 | 7 | Customer: pilih alamat di peta |
| 3 | 7 | Customer: status + pelacakan kurir |
| 4 | 4, 7 | Customer: Asisten AI dengan label sumber |
| 5 | 7 | Admin: live board pesanan |
| 6 | 3 | Admin: refund / short-pick / rekonsiliasi kas |
| 7 | 7 | Kurir: daftar tugas dan foto bukti |
| 8 | 3, 5 | Kurir: saldo dan penarikan |
| 9 | 9 | Grafik perbandingan model intent |
