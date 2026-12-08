# Desain router intent asisten (`/gas 2`)

Dibuat 2026-12-07 untuk langkah 3–10 di `docs/plans/ds-ae-integration.md`. Dokumen ini adalah sumber kebenaran untuk langkah-langkah itu. Bila isinya berbeda dengan blok langkah di plan, ikuti dokumen ini (bagian 11 mencatat semua perbedaannya). Dokumen ini tidak memuat kode, hanya keputusan, bentuk data, dan rencana tes.

Model intent yang dipakai sebagai acuan: `intent-v1-a-45ada3d9` (TF-IDF karakter + Logistic Regression, test macro-F1 0,800). Angka ambang di bawah diukur pada `test_beku` (154 baris) dengan model itu pada 2026-12-07.

## 0. Ringkasan

- Node memanggil `POST /v1/intent` lebih dulu, lalu memilih penangan. Empat penangan menjawab dengan **template di Node tanpa LLM**: `cek_pesanan`, `tanya_produk`, `tanya_ongkir`, dan `komplain`. `info_umum` dan `di_luar_konteks` diteruskan ke `/v1/chat` seperti sekarang.
- Setiap intent punya ambang confidence sendiri. Di bawah ambang, pesan **jatuh ke `/v1/chat`**. Bila `/v1/intent` gagal, perilakunya sama persis dengan sekarang.
- Respons `/assistant/ask` mendapat field opsional `card` (`order_status | stock | shipping | handoff`). Field `answer` tetap wajib.
- Jawaban template dicatat di `llm_usage` dengan `model = 'template'` dan tidak memotong kuota LLM. Kuota template punya batas harian sendiri.
- Telegram hanya mendapat jawaban publik. `cek_pesanan` dijawab dengan arahan untuk membuka aplikasi, tanpa memanggil LLM.

## 1. Alur

### Keputusan: intent dulu, lalu penangan

Urutan `ask()` di `apps/api/src/modules/ai-gateway/service.ts`:

1. Cek panjang pesan mentah (413 `AI_INPUT_TOO_LONG`), lalu `mlConfigured()` (503). Sama dengan sekarang.
2. **Ekstraksi kode pesanan dari pesan mentah** (bagian 5).
3. `maskPii(pesan, knownPii)`. Sejak titik ini, hanya teks tersamar yang dipakai.
4. Router aktif (`ASSISTANT_ROUTER_ENABLED`, default `true`): panggil `mlIntent(teksTersamar)` dengan timeout 1.500 ms dan tanpa retry. Gagal, timeout, atau `model_version` tidak dikenal berarti langsung ke langkah 7.
5. `decide(intent, kanal, kode)` memilih penangan menurut tabel di bagian 2.
6. Penangan template mengembalikan `{ answer, card }` atau `null`. `null` berarti tidak berlaku, misalnya produk tidak ditemukan, sehingga pesan jatuh ke langkah 7. Bila ada jawaban, satu baris `llm_usage` ditulis (bagian 6) lalu respons dikembalikan.
7. Jalur chat: `run()` → `mlChat` persis seperti sekarang, termasuk `reserve`, history, dan `branch_id`. Setelah itu tambahkan **kartu lunak** (bagian 2) bila berlaku.

Bila penangan template melempar error (misalnya DB), catat `logger.warn` lalu jatuh ke langkah 7. Asisten tidak boleh menjadi lebih rapuh daripada sekarang.

`ASSISTANT_ROUTER_ENABLED=false` mengembalikan perilaku hari ini persis (tanpa panggilan `/v1/intent`). Ini tombol darurat untuk demo.

### Perbandingan dengan alternatif

Alternatifnya: `/v1/chat` sudah mengembalikan `intent`, lalu Node menimpa jawaban.

| | Intent dulu (dipilih) | Chat dulu, Node menimpa |
|---|---|---|
| Latensi intent data | 1 round trip Node↔ml-api + inferensi TF-IDF (< 10 ms), lalu query DB. Tidak ada LLM. | Generasi LLM penuh (timeout LLM 4 s, tenggat 6,5 s di `chat.py`), lalu jawabannya dibuang |
| Latensi intent RAG | Ditambah 1 round trip (belum diukur di Render; langkah 3 mencatat `intent_ms` di log) | Tidak ada tambahan |
| Kuota LLM | Intent data tidak memakai kuota atau token | Setiap pertanyaan pesanan atau ongkir menghabiskan 1 slot dan token Gemini free tier |
| Cold start Render | `wake()` di `mlPost` berjalan sekali untuk panggilan pertama. Panggilan kedua menemukan instans yang sudah bangun | Sama |
| Ketika retrieval tidak menemukan apa pun | Tidak relevan untuk intent data | ml-api menolak sebelum Node bisa menimpa ("Maaf, di luar…"), jadi Node harus membedakan penolakan dari jawaban |
| Kopling | Node memegang keputusan, ml-api tetap tanpa status | Node bergantung pada urutan internal `answer()` |

Alasan satu baris: intent data adalah demo utama ("pesanan saya sampai kapan?"), dan jalur ini menjawabnya tanpa LLM. Biayanya hanya satu round trip untuk pertanyaan FAQ.

`/v1/chat` tetap mengklasifikasikan ulang secara internal. Biayanya diabaikan saja (TF-IDF), jadi kontrak ml-api tidak perlu diubah.

## 2. Tabel penangan dan ambang

### Data ambang (`test_beku`, model `intent-v1-a-45ada3d9`)

Confidence model ini rendah: median per kelas 0,31–0,51, maksimum 0,75. Probabilitas Logistic Regression untuk 6 kelas memang tersebar. Jadi ambang dipilih per kelas, bukan satu angka 0,6.

| Intent prediksi | ≥ 0,30 | ≥ 0,35 | ≥ 0,40 | Margin ≥ 0,10 |
|---|---|---|---|---|
| `cek_pesanan` | 20/23 | 17/20 | 16/19 | 18/22 |
| `tanya_produk` | 22/22 | 20/20 | 12/12 | 22/22 |
| `tanya_ongkir` | 19/20 | 17/17 | 15/15 | 19/19 |
| `komplain` | 15/18 | 7/9 | 3/3 | 11/12 |
| `di_luar_konteks` | 11/11 | 7/7 | 6/6 | 11/11 |
| `info_umum` | 9/15 | 4/6 | 2/3 | 7/10 |

Format sel: benar / jumlah yang lolos ambang. Margin = confidence teratas dikurangi confidence kedua.

Simulasi kebijakan di bawah pada `test_beku`: 71 pesan dijawab template, 67 di antaranya benar (94%). 34 dari 104 pesan intent data jatuh ke chat dan tetap mendapat jawaban RAG. Ketiga salah rute `komplain → cek_pesanan` (confidence 0,51–0,57) tidak bisa dipisahkan oleh ambang. Kartu pesanan menangani kasus ini dengan tombol "Chat admin".

### Tabel

| Intent | Kanal `app` | Kanal `telegram` | Gerbang | Alasan |
|---|---|---|---|---|
| `cek_pesanan` | Penangan pesanan (bagian 4) | Template `ORDER_IN_APP` (sudah ada di `telegram/service.ts`), tanpa LLM | conf ≥ 0,35 | Presisi 17/20; ketiga yang salah adalah keluhan tentang pesanan, dan kartunya tetap menawarkan admin |
| `tanya_produk` | Penangan stok; `null` bila tidak ada `branch_id` atau tidak ada produk yang cocok | Chat (tanpa cabang, tanpa stok) | conf ≥ 0,30 | 22/22 |
| `tanya_ongkir` | Penangan ongkir (bagian 8); `null` bila tidak ada `branch_id` | Chat (`knowledge/ongkir.md`) | conf ≥ 0,35 | 17/17. Ongkir yang salah lebih merugikan daripada jatuh ke FAQ |
| `komplain` | Template empati + `card: handoff` | Template empati + `COMPLAINT_NOTE`, tanpa kartu | conf ≥ 0,30 **dan** margin ≥ 0,10 | 11/12 (gabungan); tanpa margin hanya 15/18 |
| `info_umum` | Chat | Chat | – | Inti RAG |
| `di_luar_konteks` | Chat | Chat | – | Lihat catatan di bawah |

**Aturan deterministik.** Didahulukan sebelum ambang dan berlaku hanya di kanal `app`: bila teks tersamar, setelah spasi dan tanda baca dibuang, **hanya** berisi `[kode_pesanan]` (satu atau lebih), maka intentnya `cek_pesanan` dengan confidence 1. Alasan: model memberi "[kode_pesanan]" saja 0,38 vs `komplain` 0,35. Itu terlalu tipis, padahal pelanggan sering membalas dengan kode saja.

**Gerbang khusus ukuran dan ecer** (ditambahkan di langkah 14): bila intent teratas `tanya_produk` dan teksnya menanyakan ukuran, varian, ecer, atau pecahan kemasan (`asksVariant` di `stock-answer.ts`), ambangnya 0,25, bukan 0,30. Alasan: "gula bisa beli setengah kilo?" hanya mendapat 0,29 dan "telur bisa dibeli eceran?" 0,27. Salah arah murah, karena penangan mengembalikan `null` bila tidak ada produk yang cocok. Di golden set, `tanya_produk` yang sampai naik dari 15/18 ke 18/18 tanpa salah penangan baru; angka 0,25 dipilih dari contoh-contoh ini, jadi bukan hasil kalibrasi pada data terpisah.

**Mengapa `di_luar_konteks` tidak ditolak di Node** (berbeda dengan plan): "halo" mendapat `di_luar_konteks` 0,28 dan "makasih ya" 0,21. Sapaan ditangani `small_talk()` di ml-api, dan penolakan di sana tidak memanggil LLM selama retrieval tidak menemukan bagian yang cocok. Penolakan di Node akan merusak sapaan tanpa menghemat token.

**Kartu lunak `komplain`** (hanya kanal `app`): bila intent teratas `komplain` tetapi gerbangnya tidak lolos, pesan tetap ke chat, lalu respons chat ditambah `card: handoff`. Kesalahannya murah: hanya ada tombol tambahan, dan thread tidak pernah dibuat otomatis.

**Versi model.** Ambang terikat pada `model_version` `intent-v1-a-45ada3d9` (konstanta di `router.ts`). Bila `/v1/intent` mengembalikan versi lain, router mencatat `logger.warn` sekali per proses dan semua pesan jatuh ke chat sampai ambang dikalibrasi ulang (langkah 10). Alasannya: model baru bisa punya sebaran confidence yang lain sama sekali, dan ambang lama bisa terlalu longgar.

## 3. Bentuk respons

Tambahan pada `assistantAskResponseSchema` (`packages/shared/src/contracts/assistant.ts`): field **`card` opsional**. Bila tidak ada kartu, field itu tidak dikirim. Klien lama mengabaikannya. `answer` tetap wajib dan selalu bisa berdiri sendiri, sehingga Telegram, riwayat, dan pembaca layar tidak bergantung pada kartu.

Kartu adalah union berdiskriminasi pada `type`. Semua uang berupa integer rupiah dan semua waktu berupa ISO 8601.

| `type` | Field | Catatan |
|---|---|---|
| `order_status` | `orders`: 1–3 item `{ order_id: uuid, branch_id: uuid, code: string, status: OrderStatus, eta: { from, to, source: "model" \| "route" } \| null, tracking_available: boolean }`; `more`: int ≥ 0 | Label status diambil dari peta label yang sudah ada di customer-web. Tombol per item: "Lihat pesanan" (`btn btn-secondary btn-sm`). Satu tombol "Chat admin" di kartu, ke cabang pesanan pertama |
| `stock` | `branch_id: uuid`; `items`: 1–3 `{ product_id: uuid, name: string, status: "available" \| "low" \| "out" }` | Status saja, sama dengan katalog. Tidak ada angka stok. Tombol "Lihat produk" |
| `shipping` | `branch_id: uuid`; `basis: "address" \| "rules"`; `fee: int \| null` (basis `address`); `distance_km: number \| null`; `address_label: string \| null`; `examples`: 0–3 `{ distance_km, fee }` (basis `rules`); `weight_threshold_kg: number` | `address_label` hanya ada di kartu, tidak pernah di `answer` (bagian 6) |
| `handoff` | `branch_id: uuid \| null`; `order_id: uuid \| null` | Tombol "Chat admin" memanggil `POST /chat/threads` `{ channel: "customer_admin", branch_id, order_id }` yang sudah ada. Thread dibuat hanya oleh tombol |

Riwayat (`/assistant/history`) **tidak** menyimpan kartu. Kartu dibentuk dari data hidup, jadi menampilkannya ulang dari riwayat bisa menunjukkan status yang sudah basi. Riwayat cukup menampilkan `answer`.

Kanal tidak menjadi field request publik. `/assistant/ask` selalu `app`, sedangkan Telegram memanggil `askFromChat` di server. Klien tidak boleh bisa mengaku sebagai kanal lain.

Perubahan kontrak untuk FS (Alga): hanya field opsional `card` pada respons `ask`. Tidak ada field yang dihapus atau berubah arti.

## 4. Penangan pesanan (`cek_pesanan`)

### Pemilihan pesanan

Semua query memakai `o.customer_id = $userId`. Nama kolomnya `customer_id`, bukan `user_id` seperti di plan. Fungsi baru diletakkan di `apps/api/src/modules/orders/customer.ts`, misalnya `assistantOrders(userId, { codes })`, supaya SQL pesanan tetap di modul `orders`. Kolom yang diambil: `id`, `code`, `status`, `created_at`, `eta_predicted_minutes`, `eta_predicted_at`, `eta_range_low`, `eta_range_high`, `branch_id`.

1. **Ada kode di pesan** (maksimal 3 pertama): satu query `WHERE o.code = ANY($codes) AND o.customer_id = $userId`.
   - Ditemukan: tampilkan pesanan itu.
   - Tidak ditemukan, entah karena kodenya tidak ada atau milik orang lain: jawaban tunggal *"Pesanan dengan kode itu tidak ada di akunmu. Cek lagi kodenya di menu Pesanan."* tanpa `card`. Kedua kasus memakai jalur query yang sama, jadi teks, status HTTP, dan waktu tanggapnya sama. Kode tidak diulang di jawaban.
   - Sebagian ditemukan: tampilkan yang ditemukan saja, tanpa menyebut yang tidak.
2. **Tanpa kode:** pesanan aktif (`status NOT IN TERMINAL_STATUSES` dan bukan `CREATED`), terbaru dulu, ambil 4 untuk menghitung `more`.
   - 1 aktif: jawaban lengkap untuk pesanan itu.
   - 2–3 aktif: satu kalimat per pesanan, semuanya di satu kartu. Tidak perlu bertanya "yang mana?", sehingga tidak ada giliran tambahan.
   - Lebih dari 3: tampilkan 3 terbaru, lalu `more = n − 3` dan kalimat "…dan n lainnya di menu Pesanan."
   - 0 aktif: pesanan terakhir bila dibuat ≤ 7 hari lalu (misalnya untuk "sudah sampai belum?"). Bila tidak ada, jawab *"Kamu belum punya pesanan yang sedang berjalan."* tanpa kartu.

### Template per status

Template berupa satu kalimat. Kode pesanan ada di kartu, sedangkan teks memakai "Pesananmu" (bila beberapa: "Pesanan ke-1 …", diikuti status).

| Status | Kalimat |
|---|---|
| `PENDING_PAYMENT` | menunggu pembayaran; selesaikan sebelum batas waktu di halaman pesanan |
| `PAID`, `ACCEPTED` | sudah dibayar dan sedang disiapkan toko |
| `PICKING`, `READY`, `ASSIGNED` | sedang disiapkan untuk diantar + ETA bila ada |
| `ON_DELIVERY` | sedang diantar kurir + ETA |
| `DELIVERED` | sudah diterima (+ jam diterima dari transisi terakhir) |
| `FAILED` | pengantaran gagal; hubungi admin lewat tombol di bawah |
| `CANCELLED` | dibatalkan |

### ETA

- Prediksi model (`source: "model"`), untuk status `PICKING`, `READY`, `ASSIGNED`, dan `ON_DELIVERY` bila `eta_predicted_at` terisi: `from = eta_predicted_at + eta_range_low`, `to = eta_predicted_at + eta_range_high`, dengan rumus yang sama seperti `getTracking`. Teks: *"perkiraan tiba 14.10–14.25 WIB"* (format `HH.MM`, zona `Asia/Jakarta`).
- Cadangan rute (`source: "route"`): hanya untuk `ON_DELIVERY` tanpa prediksi. Ambil `eta_minutes` dari `getTracking(userId, orderId)`, lalu `from = to = now + eta_minutes`, dibulatkan ke 5 menit. Teks: *"perkiraan tiba sekitar 14.20 WIB"*.
- Bila `to` sudah lewat dan status belum `DELIVERED`: *"sedikit melewati perkiraan, kurir masih dalam perjalanan"*, tanpa jam.
- Status lain tidak mendapat ETA (`eta: null`).

## 5. Masking dan kode pesanan

- **Urutan:** ekstraksi kode **sebelum** `maskPii`. Kode diambil dari pesan mentah, lalu `maskPii` tetap mengganti setiap kode dengan `[kode_pesanan]`. Dengan begitu kode tidak pernah sampai ke ml-api, LLM, atau `llm_usage`, dan router tetap tahu kode mana yang dimaksud. Alasan: masking adalah gerbang privasi. Melonggarkannya demi ekstraksi akan membuka kebocoran ke LLM.
- **Satu regex:** ekspor `ORDER_CODE` dari `mask.ts` dan pakai untuk ekstraksi, supaya yang disamarkan dan yang diekstrak selalu sama. Normalisasi hasilnya: huruf besar, pemisah spasi atau tanpa pemisah menjadi `-`, sehingga `ord 241205 ab12` menjadi `ORD-241205-AB12`. Format resmi dari `newCode()` adalah `ORD-YYMMDD-XXXX`.
- Kode mentah hanya hidup di memori selama satu request. Kode tidak dicatat di log dan tidak disimpan.
- Pelatihan memakai placeholder `<KODE_PESANAN>`, sedangkan runtime mengirim `[kode_pesanan]`. Probe 2026-12-07: "pesanan [kode_pesanan] sudah sampai mana?" → `cek_pesanan` 0,69, sedangkan versi `<KODE_PESANAN>` → 0,71. Selisihnya bisa diabaikan.

## 6. Kuota dan log

### `llm_usage` untuk jawaban template

- Satu baris per jawaban template: `feature = 'chat'`, `model = 'template'`, `prompt_version = 'router-v1'`, `intent` = intent hasil rute, `status = 'ok'`, token 0, `cached = false`, `fallback_used = false`, `latency_ms` dihitung dari awal `ask()`.
- `input_text` adalah teks tersamar, seperti sekarang. `output_text` adalah `maskPii(answer, knownPii)` sebagai pengaman. Template memang dirancang tanpa nama, alamat, label alamat, nama kurir, atau kode pesanan. Label alamat dan kode hanya ada di kartu, dan kartu tidak disimpan.
- Riwayat dan konteks percakapan (`recentExchanges`, `recentChatExchanges`) tetap membaca baris template. Teksnya sudah tersamar, jadi aman dikirim sebagai history ke `/v1/chat`.

### Kuota

- **Kuota LLM** (`reserve`): hitungan `mine` dan `total` menambah `AND model IS DISTINCT FROM 'template'`. Jawaban template tidak memotong kuota LLM. Baris `pending` (model masih `NULL`) tetap dihitung, seperti sekarang. Alasan: kuota menjaga biaya LLM, sedangkan template tidak berbiaya.
- **Kuota template:** env baru `ASSISTANT_DAILY_TEMPLATE_LIMIT` (default 60), dihitung per pemilik yang sama dengan `owner()` (akun di `app`, thread di `telegram`). Bila habis: 429 `AI_BUDGET_EXCEEDED` dengan `scope: "user"`. Hitungan ini tidak perlu kunci advisory, karena melewati batas satu atau dua kali tidak merugikan. Alasan: tanpa batas, satu akun bisa membuat query DB dan baris log tanpa henti.
- `remaining_today` pada jawaban template berisi sisa kuota LLM yang dibaca tanpa reservasi (fungsi baca baru di `repo.ts`), supaya angka di UI tidak berubah arti.
- Saat kuota LLM habis, `cek_pesanan` tetap terjawab, karena jalur template diperiksa sebelum `reserve`. Ini disengaja.

### Log aplikasi

Satu baris `logger.info` per pertanyaan: `route` (`template:<intent>`, `chat`, `chat:below_threshold`, `chat:intent_failed`, `chat:handler_null`, `chat:handler_error`, `chat:model_mismatch`, `off`), `intent`, `confidence` dan `margin` (2 desimal), `model_version`, `intent_ms`, `total_ms`, `channel`. **Dilarang** mencatat teks pesan (mentah maupun tersamar), kode pesanan, `user_id`, `order_id`, dan `thread_id` Telegram.

## 7. Kanal

| | `app` (`/assistant/ask`) | `telegram` (`askFromChat`) |
|---|---|---|
| Identitas | `userId` dari JWT | Tidak ada; `thread_id` = HMAC chat |
| Cabang | `branch_id` dari request bila valid | Tidak ada |
| `cek_pesanan` | Penangan pesanan | `ORDER_IN_APP`, tanpa lookup meski ada kode, tanpa LLM |
| `tanya_produk`, `tanya_ongkir` | Penangan template | Chat |
| `komplain` | Template + `card: handoff` | Template + `COMPLAINT_NOTE`, tanpa kartu |
| Aturan deterministik "hanya kode" | Ya | Tidak (dijawab `ORDER_IN_APP` lewat gerbang biasa) |
| Kartu | Ya | Tidak pernah; `shapeForTelegram` tetap dipakai untuk jalur chat |

Nilai kanal tetap `app` dan `telegram`, sesuai `CHECK` di `llm_usage` dan `UsageStart.channel`. Plan menyebut `web`, tetapi tidak perlu migrasi. Penangan menerima kanal sebagai parameter internal dan menolak sendiri bila dipanggil di kanal yang salah. Ini lapis kedua setelah tabel `decide`.

## 8. Ongkir

- **Sumber angka:** aturan pricing cabang (`branch_pricing_config` lewat `requireBranchConfig`) dan `computeShipping` di `pricing/calc.ts`, yaitu fungsi yang sama dengan checkout. `grid_jarak_hasil.csv` dan `model_biaya.py` hanya bahan analisis DS. Keduanya tidak boleh dibaca oleh kode dan tidak boleh disebut ke pelanggan, karena angkanya tidak mengikuti konfigurasi cabang yang berlaku.
- **Basis `address`** (`app`, ada `branch_id`, pelanggan punya alamat): pakai alamat yang terakhir dipakai untuk pesanan di cabang itu; bila belum ada, alamat yang terakhir dibuat. Jarak dihitung dengan rumus `quote()` (haversine × `circuity_factor`, dibulatkan 2 desimal). Rumus itu dipindah ke helper bersama di `pricing/`, supaya chatbot dan checkout tidak bisa berbeda. Lalu `computeShipping(cfg, jarak, 0)`. Teks: *"Ongkir ke alamat tersimpanmu Rp7.500 (3,2 km), belum termasuk tambahan berat di atas 10 kg."* Bila `assertInCoverage` gagal: *"Alamat tersimpanmu di luar jangkauan cabang ini."* tanpa angka.
- **Basis `rules`** (ada `branch_id`, tidak ada alamat): `examples` untuk jarak 1, 3, dan 5 km dari `computeShipping(cfg, d, 0)`. Cara ini berlaku untuk model `ds_v2`, `tiered`, dan linear tanpa logika khusus. Teks menyebut ketiga contoh dan menyarankan menambah alamat agar angkanya pasti.
- Tanpa `branch_id`: `null`, jatuh ke chat.
- Langkah 7 juga memeriksa `services/ml-api/knowledge/ongkir.md` terhadap aturan yang sebenarnya.

## 9. Penangan stok dan komplain (ringkas untuk langkah 6 dan 8)

- **Stok:** buang kata tanya dari teks tersamar (daftar kecil di `router.ts`: ada, stok, stoknya, masih, ready, tersedia, nggak, gak, ga, ya, kak, min, dong, apakah, berapa, harga, beli, mau), lalu panggil `searchProducts(db, branchId, sisa, 3)` dari langkah 5, lalu `stockProvider.statusFor(branchId, ids)`. Teks: *"Di cabang ini: Beras Premium 5 kg tersedia, Gula Pasir 1 kg sisa sedikit."* Bila sisa teks kosong atau tidak ada hasil: `null`, jatuh ke chat. Penangan ini bergantung pada langkah 5. Sebelum langkah 5 selesai, penangan ini selalu mengembalikan `null`.
- **Komplain:** teks *"Maaf atas kendalanya. Admin cabang bisa membantu langsung: tekan Chat admin, lalu ceritakan masalahnya."* `order_id` hanya diisi bila pesan memuat kode yang terbukti milik pelanggan (query bagian 4). `branch_id` diambil dari pesanan itu bila ada, lalu dari `branch_id` request, lalu `null` (tombol membuka daftar chat). Tidak ada thread yang dibuat oleh router.

## 10. Rencana tes

Semua tes memakai ml-api palsu (seperti `client.test.ts`) yang bisa diatur untuk mengembalikan intent, confidence, alternatif, dan `model_version`, atau gagal dan timeout. Tes DB memakai stack lokal `2m-local`.

| Area | Kasus |
|---|---|
| Router | Tiap intent tepat di ambang dan sedikit di bawahnya; `komplain` dengan margin < 0,10; aturan "hanya kode"; `model_version` lain → chat; `ASSISTANT_ROUTER_ENABLED=false` → tidak ada panggilan `/v1/intent` |
| Fallback | `/v1/intent` 500, timeout, dan respons di luar kontrak → jawaban chat, satu panggilan `/v1/chat`, tanpa retry intent; penangan melempar error → chat; penangan mengembalikan `null` → chat |
| Pesanan | Satu aktif dengan ETA model; ETA kosong + `ON_DELIVERY` → ETA rute; ETA terlewat; dua aktif; lima aktif (`more = 2`); tidak ada pesanan; hanya pesanan selesai ≤ 7 hari; setiap status di tabel template |
| IDOR | Kode milik pelanggan lain → teks, status, dan bentuk respons identik dengan kode yang tidak ada; campuran kode sendiri dan kode orang lain → hanya milik sendiri; `order_id` di `card: handoff` tidak pernah milik orang lain |
| Masking | Kode tidak ada di body `/v1/intent` maupun `/v1/chat`; `llm_usage.input_text` dan `output_text` tidak memuat kode, nama, atau label alamat; log tidak memuat teks pesan |
| Kanal | Telegram + `cek_pesanan` (dengan dan tanpa kode) → `ORDER_IN_APP`, tanpa query pesanan dan tanpa `/v1/chat`; Telegram tidak pernah menerima `card`; Telegram `komplain` → `COMPLAINT_NOTE` |
| Kuota | Template tidak mengurangi `remaining_today`; kuota LLM habis → `cek_pesanan` tetap terjawab, `info_umum` 429; kuota template habis → 429; baris template tercatat dengan `model = 'template'` |
| Ongkir | Angka chatbot = `quote().breakdown.final_shipping_cost` untuk alamat dan cabang yang sama dengan berat keranjang ≤ ambang; di luar jangkauan; basis `rules` untuk ketiga model pricing |
| Stok | Cocok, tidak cocok → chat, habis → `out`, cabang tanpa snapshot |
| Kontrak | Respons tanpa kartu tetap lolos skema lama; setiap tipe kartu lolos skema baru |

Langkah 10 menambah evaluasi offline: skrip yang menjalankan `test_beku` lewat kebijakan ini dan melaporkan presisi template per intent serta jumlah yang jatuh ke chat. Skrip ini dijalankan ulang setiap kali model intent dilatih ulang.

## 11. Perbedaan dengan blok langkah di plan

1. `di_luar_konteks` diteruskan ke chat, tidak ditolak di Node (bagian 2). Akibatnya, langkah 3 membuat semua penangan memanggil `mlChat`, tanpa pengecualian.
2. Kanal bernilai `app` dan `telegram`, bukan `web`, dan bukan field request publik (bagian 3 dan 7).
3. Kolom pemilik pesanan adalah `orders.customer_id`, bukan `user_id`.
4. Untuk beberapa pesanan aktif, semuanya ditampilkan dalam satu kartu, bukan daftar untuk dipilih (bagian 4).
5. Ada kartu lunak `handoff` untuk `komplain` di bawah ambang, dan kuota template punya batas sendiri (`ASSISTANT_DAILY_TEMPLATE_LIMIT`). Keduanya tidak disebut di plan.
6. Ditambahkan saat langkah 4 (penangan pesanan):
   - `FAILED` menyarankan "menu Chat", bukan "tombol di bawah", karena tombolnya baru ada di langkah 9.
   - Perkiraan yang terlewat tidak dikirim di kartu (`eta: null`), dan frasa "kurir masih dalam perjalanan" hanya untuk `ON_DELIVERY`.
   - `DELIVERED` menyebut tanggal bila diterima bukan hari ini.
   - Pesanan `CREATED` tidak ditampilkan, juga bila kodenya disebut.

7. Ditambahkan saat langkah 6 (penangan stok):
   - Daftar kata tanya ada di `ai-gateway/stock-answer.ts`, bukan di `router.ts`, dan lebih panjang daripada di bagian 9.
   - Sisa teks yang hanya berisi angka atau satuan ("5 kg") dianggap tidak menyebut produk.
   - Pertanyaan tentang beberapa produk sekaligus ("gula sama tepung") jatuh ke chat. Ini bahan evaluasi langkah 10.

8. Ditambahkan saat langkah 8 (penangan komplain):
   - Penangan ada di `ai-gateway/complaint-handoff.ts`. Di Telegram teksnya *"Maaf atas kendalanya."* + `COMPLAINT_NOTE`, karena tidak ada tombol di sana.
   - `POST /chat/threads` mengabaikan `order_id` untuk pelanggan: thread admin satu per cabang. Bila langkah 9 ingin admin tahu pesanan mana, modul `chat` perlu diubah atau pelanggan yang menyebutnya.
9. Ditambahkan saat langkah 9 (tampilan):
   - Halaman asisten sebelumnya tidak mengirim `branch_id`, sehingga penangan stok dan ongkir tidak pernah jalan dari aplikasi. Kini cabang yang terakhir dibuka ikut dikirim.
   - Kartu `shipping` juga dirender, dengan tombol "Tambah alamat" atau "Ubah alamat". Jam di kartu pesanan selalu WIB, sama dengan teks jawaban.
   - Kotak "tanyakan ke admin" milik halaman disembunyikan bila kartu sudah memuat tombol admin.

## 12. Temuan sampingan (tidak dikerjakan di sini)

- Ambang `t_oos = 0,6` di ml-api (`rag.py`, `DEFAULT_T_OOS`) tidak pernah tercapai oleh model ini: confidence `di_luar_konteks` tertinggi di `test_beku` hanya 0,50. Akibatnya, penolakan berbasis intent di `/v1/chat` praktis tidak aktif, dan gerbang retrieval yang bekerja sendirian. Perlu dikalibrasi ulang bersama langkah 10.
- Ambang di dokumen ini diukur pada data sintetis kecil (154 baris uji). Angkanya awal, bukan final. Begitu ada log nyata, langkah 10 mengulang pengukuran dengan baris `llm_usage` (intent, rute) yang ditinjau manual.
