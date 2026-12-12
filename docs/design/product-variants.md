# Desain varian ukuran & ecer (`/gas 13`)

Dibuat 2026-12-08. Dokumen ini hanya desain; implementasinya di langkah 14 (`/gas 14`, Sonnet 5.5 Medium), **setelah** pertanyaan terbuka di bagian 9 disepakati FS (Alga) dan pemilik toko.

## 0. Ringkasan

- **Varian tetap SKU penuh.** Setiap ukuran ("Minyak Goreng 1 L", "Minyak Goreng 2 L") tetap satu baris `products` dengan harga cabang, stok, dan berat sendiri. Varian hanya **pengelompokan untuk tampilan**: tabel baru `product_groups` dan tiga kolom di `products` (`group_id`, `variant_label`, `variant_sort`).
- **Ecer adalah varian juga**, yaitu SKU tersendiri yang dibungkus atau dipecah toko dari kemasan besar ("Gula Pasir ½ kg"), ditandai `products.is_ecer`. Jumlah beli tetap bilangan bulat, jadi tidak ada `qty` pecahan.
- **Stok ecer berdiri sendiri.** Toko membungkus lebih dulu dan mencatat jumlah bungkusnya sebagai stok SKU ecer. Tidak ada konversi otomatis dari stok utuh (bagian 3).
- **Keranjang, pesanan, reservasi stok, penghitung Redis, pricing, dan picking kurir tidak berubah**, karena semuanya sudah bekerja per SKU dan berat per SKU.
- Perubahan yang terlihat: tombol "Ukuran" di halaman produk, label "Ecer", kelola grup di katalog super_admin, dan penangan `tanya_produk` yang bisa menjawab "minyak ada ukuran apa saja?" dan "gula bisa beli ½ kg?" dengan template, tanpa LLM.

## 1. Keadaan sekarang

| Bagian | Berkas | Sifat yang relevan |
|---|---|---|
| Produk | `products` (migrasi 001, 012) | `sku` unik, `name` sudah memuat ukuran, `unit` teks bebas (`pak`, `kg`, `pouch`), `weight_kg` per SKU, isi halaman (`description`, `images`, `specs`) dipakai semua cabang |
| Harga & tampil per cabang | `branch_products` | `price` integer, `is_active`, `display_order`, `stock_buffer` |
| Stok | `stock_snapshots`, `stock_reservations`, `inventory/counters.ts` | Semua `qty integer`, kunci `branch_id + product_id`; `StockProvider` adalah pengganti API stok pusat |
| Keranjang | `cart/service.ts` | `qty` integer 1–999, `max_qty_per_sku`, berat = Σ `weight_kg × qty` |
| Pesanan | `order_items` | Salinan `sku`, `name`, `unit_price`, `weight_kg`; `qty integer CHECK (qty > 0)`; `picked_qty` integer untuk picking |
| Pencarian | `catalog/repo.ts` `searchProducts` | Per SKU; angka harus berdiri sendiri ("5" tidak cocok dengan "500 g") |
| Chatbot stok | `ai-gateway/stock-answer.ts` | Membuang kata tanya, mencari maksimal 3 SKU, menjawab status tanpa jumlah |
| Kelola katalog | `branch-config/repo.ts` `insertCatalogProduct`/`updateCatalogProduct` | super_admin membuat produk; admin cabang mengatur harga dan aktif |

Pasangan ukuran yang sudah ada di seed demo (`db/seeds/demo/constants.ts`): Minyak Goreng 1 L/2 L, Beras Premium 5 kg/Medium 10 kg, Telur Ayam 1 kg/1 Tray. Belum ada SKU ecer.

## 2. Model data

### Keputusan: `product_groups` + kolom varian di `products`

```sql
CREATE TABLE product_groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE CHECK (btrim(name) <> ''),   -- "Minyak Goreng"
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE product_groups ENABLE ROW LEVEL SECURITY;          -- sama dengan migrasi 018

ALTER TABLE products
  ADD COLUMN group_id      uuid REFERENCES product_groups(id),
  ADD COLUMN variant_label text,                                -- "2 L", "½ kg", "1 tray"
  ADD COLUMN variant_sort  integer NOT NULL DEFAULT 0,          -- urutan tombol, kecil ke besar
  ADD COLUMN is_ecer       boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT products_variant_label_with_group CHECK ((group_id IS NULL) = (variant_label IS NULL)),
  ADD CONSTRAINT products_variant_label_len CHECK (variant_label IS NULL OR char_length(variant_label) BETWEEN 1 AND 24);
CREATE UNIQUE INDEX products_group_label_uq ON products (group_id, lower(variant_label)) WHERE group_id IS NOT NULL;
```

Migrasi di langkah 14 memakai nomor berikutnya (sekarang `1761000000024_product_variants.sql`; periksa lagi sebelum menulis).

- **`products.name` tetap nama lengkap dengan ukuran.** `order_items.name`, daftar picking kurir, faktur, ulasan, dan pencarian semuanya membaca `name`; bila nama dipotong menjadi "Minyak Goreng", semua tempat itu kehilangan ukurannya. Nama grup dan label varian hanya dipakai di tombol dan jawaban chatbot. Ada sedikit pengulangan ("Minyak Goreng 2 L" = grup + label), tetapi tidak ada konsumen lama yang perlu diubah.
- **Kategori tetap di `products`.** Service menolak memasukkan produk ke grup yang anggotanya berkategori lain (`409 VARIANT_CATEGORY_MISMATCH`).
- **Isi halaman (deskripsi, foto, spesifikasi) tetap per SKU.** Foto 1 L dan 2 L memang berbeda. Grup tidak punya foto.
- **Satu dimensi saja.** Label boleh memuat mutu ("Premium 5 kg", "Medium 10 kg"), tetapi tidak ada matriks ukuran × rasa. Rasa ("Mie Goreng" vs "Mie Kuah") tetap produk terpisah tanpa grup (pertanyaan terbuka F4).
- **Ketersediaan per cabang tetap lewat `branch_products`.** Varian yang tidak aktif di cabang tidak muncul sebagai tombol. Grup yang di cabang itu hanya punya satu varian aktif tampil seperti produk biasa.

### Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Atribut di `products` saja (`base_name`, `size_value`, `size_unit`), grup diturunkan dari `base_name` yang sama | Pengelompokan bergantung pada ejaan nama yang persis sama; salah ketik memecah grup diam-diam. Tidak ada tempat untuk nama grup yang dipakai chatbot. |
| Varian sebagai baris anak di bawah satu "produk induk" (induk tanpa SKU, anak punya SKU) | Setiap tabel yang mereferensikan `products(id)` (keranjang, `order_items`, reservasi, snapshot, ulasan) harus memilih induk atau anak. Mengubah kunci di seluruh sistem untuk keuntungan tampilan. |
| Kolom ukuran terstruktur (`net_amount`, `net_unit`) untuk dicocokkan chatbot | Label seperti "1 tray", "isi 12", "10 butir" tidak selalu bisa dinyatakan dalam gram atau ml. Chatbot cukup mengurai label dengan pengurai yang sama dengan pertanyaan (bagian 6.2). Bila pengurai sering gagal, kolom ini bisa ditambahkan belakangan tanpa mengubah yang lain. |

## 3. Ecer

### Arti "ecer" di dokumen ini

SKU yang **dibungkus, ditimbang, atau dipecah oleh toko** dari kemasan yang lebih besar, bukan kemasan pabrik: gula pasir ½ kg dari karung, bawang merah 250 g, telur per 10 butir dari tray. Mie per bungkus atau sabun per batang **bukan** ecer menurut definisi ini, karena kemasan pabriknya memang satuan itu. Perlu dikonfirmasi ke pemilik toko (T1), karena di toko "ecer" juga bisa berarti lawan "grosir/dus".

### Keputusan: SKU ecer tersendiri dengan `is_ecer = true`

"Gula Pasir ½ kg" adalah produk baru dengan `sku` sendiri (mis. `GLP-500`), `unit` `pak`, `weight_kg` 0,5 (isi + plastik), harga cabang sendiri, dan masuk grup "Gula Pasir" dengan label "½ kg". Jumlah beli tetap bilangan bulat: dua bungkus ½ kg = `qty 2`.

### Stok ecer: berdiri sendiri (B1)

Stok SKU ecer dicatat terpisah di `stock_snapshots`, sama seperti SKU lain. Artinya toko **membungkus lebih dulu** sejumlah bungkus ecer dan stok itulah yang dijual.

| Pilihan | Untung | Rugi | Keputusan |
|---|---|---|---|
| **B1. Stok ecer berdiri sendiri** | Tidak ada perubahan di reservasi, penghitung Redis, kunci baris, atau `StockProvider`. Cocok bila POS toko mencatat bungkus ecer sebagai barang sendiri. | Bila toko menimbang **saat ada pesanan** dari stok yang sama dengan kemasan utuh, satu karung bisa terjual dua kali. Toko perlu menyetel jumlah bungkus ecer (atau `stock_buffer`) dengan sadar. | **Dipakai** |
| B2. Stok ecer diturunkan dari stok induk (`parent_product_id`, `units_per_parent`) | Satu sumber stok, tidak bisa terjual dua kali. | Reservasi harus dihitung dalam satuan dasar (gram) atau pecahan; `computeSellable`, `lockAndComputeSellable`, penghitung Redis, urutan kunci multi-SKU, dan `StockProvider.commit` semuanya berubah. Terlalu besar dan berisiko untuk sisa waktu (D8). | Ditolak untuk capstone; dicatat sebagai pengembangan lanjut |
| C. `qty` pecahan pada SKU yang ada (beli 0,5 × "Gula Pasir 1 kg") | Tidak ada SKU baru. | `qty integer` ada di `cart_items`, `order_items` (+ `CHECK`), `stock_snapshots`, `stock_reservations`, `picked_qty`, kontrak zod (`.int()`), penghitung Redis, `max_qty_per_sku`; harga × 0,5 perlu aturan pembulatan; harga ecer per kg biasanya lebih mahal dari harga kemasan, jadi tetap perlu harga sendiri. | Ditolak |

Penanda `is_ecer` dipakai untuk: label "Ecer" di tombol varian dan keranjang, jawaban chatbot ("bisa dibeli ecer"), dan catatan picking ("dibungkus toko") bila pemilik toko menginginkannya (T4). Penanda ini tidak memengaruhi stok, harga, atau berat.

## 4. Dampak per bagian

| Bagian | Perubahan | Tidak berubah |
|---|---|---|
| **Katalog (daftar)** | `productSchema` mendapat `group_id` (nullable), `variant_label` (nullable), `is_ecer`, `variant_count` (jumlah varian aktif di cabang ini, 1 bila tanpa grup). Kartu produk menampilkan keterangan kecil "2 ukuran" bila `variant_count > 1` dan label "Ecer" bila `is_ecer`. | **Satu kartu per SKU tetap**, tidak dilipat per grup (lihat F1). Pencarian, urutan, dan paginasi tetap. |
| **Halaman produk** | `productDetailSchema` mendapat `variants: [{ id, variant_label, price, stock_status, is_ecer }]`, varian aktif di cabang ini urut `variant_sort`, lalu `weight_kg`; kosong bila tanpa grup. Baris tombol "Ukuran": `btn btn-secondary btn-sm` dengan `aria-pressed` untuk varian yang sedang dibuka; menekan tombol berpindah ke `/b/:branchId/p/<id varian>` (URL bisa dibagikan, tombol "Tambah ke keranjang" otomatis memakai varian itu). Varian habis tetap tampil, dengan keterangan "Habis". | Deskripsi, foto, spesifikasi tetap milik SKU yang dibuka. |
| **Keranjang** | Hanya tampilan: label "Ecer" di baris ecer. | `cart_items`, `qty` integer, `max_qty_per_sku` per SKU, batas berat, `assertStock`. |
| **Pricing** | Tidak ada. Berat ongkir = Σ `weight_kg × qty` dan setiap varian punya `weight_kg` sendiri, jadi surcharge berat otomatis benar. SKU ecer wajib diisi berat isi + kemasan. | `pricing/calc.ts`, `routeDistanceKm`. |
| **Stok** | Tidak ada (B1). | `stock_snapshots`, reservasi, penghitung Redis, live stock SSE, `StockProvider`. |
| **Pesanan & picking** | Daftar picking kurir menampilkan "Ecer · dibungkus toko" (T4, 2026-12-10). | `order_items` menyalin `name` lengkap, jadi riwayat pesanan tetap terbaca walau grup diubah atau dihapus. |
| **Admin super_admin (katalog)** | Kelola grup: buat, ganti nama, hapus (hanya bila kosong). Di form produk: pilih grup, isi label, urutan, centang "Ecer". Semua aksi berupa tombol `.btn` (CLAUDE.md). Endpoint baru di bawah rute katalog super_admin yang sudah ada; error `VARIANT_LABEL_TAKEN`, `VARIANT_CATEGORY_MISMATCH`, `GROUP_NOT_EMPTY` dipetakan di `lib/api.ts` admin-web. | Admin cabang tetap hanya mengatur harga dan aktif per SKU, termasuk SKU ecer. |
| **Ulasan, ETA, sentimen** | Tidak ada. | |

## 5. Data awal

### `data-science/dashboard/data/master_sku.csv`: dipakai sebagai acuan, **tidak diimpor**

Isinya 40 SKU (`sku_id`, `sku_nama`, `kategori`, `harga_satuan_rp`, `hpp_satuan_rp`, `sumber_data`), semuanya `SINTETIS_SIMULASI`. Tidak ada kolom satuan, berat, grup, atau ecer, dan harganya berbeda dengan seed demo (mis. Minyak 2 L Rp35.000 di CSV, Rp38.000 di seed). Mengimpornya berarti menduplikasi produk seed dengan harga lain dan mengarang berat. Yang berguna dari CSV hanya daftar pasangan ukuran yang dipakai DS: Beras medium 5/10 kg, Minyak 1/2 L, Telur 1 kg/10 butir.

### Seed yang diusulkan untuk langkah 14 (sumber `team_written`, D9)

Di `db/seeds/demo/constants.ts`, ditambah daftar `PRODUCT_GROUPS`:

| Grup | Varian (label → SKU) | SKU baru |
|---|---|---|
| Minyak Goreng | 1 L → `MYK-1L`, 2 L → `MYK-2L` | – |
| Beras | Premium 5 kg → `BRS-5KG`, Medium 10 kg → `BRS-10KG` | – |
| Telur Ayam | 10 butir → `TLR-10` (ecer), 1 kg → `TLR-1KG`, 1 tray → `TLR-TRAY` | `TLR-10` "Telur Ayam 10 butir", `pak`, 0,65 kg, Rp19.000 |
| Gula Pasir | ½ kg → `GLP-500` (ecer), 1 kg → `GLP-1KG` | `GLP-500` "Gula Pasir ½ kg", `pak`, 0,51 kg, Rp9.000 |
| Bawang Merah | 250 g → `BWM-250` (ecer), 500 g → `BWM-500` | `BWM-250` "Bawang Merah 250 g", `pak`, 0,26 kg, Rp11.500 |

Harga SKU baru adalah angka tim, bukan data asli 2M. Ketiga SKU baru ikut mendapat stok awal seed seperti SKU lain. Mie Goreng/Kuah tidak digrup (beda rasa). Bila pemilik toko memberi daftar asli (T2), seed ini diganti.

Pertanyaan dataset intent yang menjadi sasaran: INT-003 ("gula pasir kiloan atau cuma kemasan 1 kg"), INT-031 ("bawang merah … per setengah kilo"), INT-352/362/370 (beras dan gula per ukuran).

## 6. Jawaban chatbot (`tanya_produk`)

Tetap di `ai-gateway/stock-answer.ts`, template di Node tanpa LLM, kanal `app` saja (Telegram tidak tahu cabang, sama dengan langkah 6). Tidak pernah menyebut jumlah stok. Teks yang dikirim tetap teks tersamar.

### 6.1 Alur

1. **Ambil ukuran dari pertanyaan lebih dulu**, sebelum `productQuery`. Tanpa langkah ini "gula bisa beli setengah kilo?" menyisakan "gula setengah" dan pencarian gagal, sedangkan "gula ½ kg" menyisakan angka yang tidak cocok dengan nama apa pun. Hasil: `{ text, size?: Size, asksSizes: boolean, asksEcer: boolean }`.
   - `asksSizes`: ada kata `ukuran`, `ukurannya`, `varian`, `kemasan apa`, `ada apa saja`/`apa aja` setelah nama produk.
   - `asksEcer`: ada kata `ecer`, `eceran`, `ketengan`, `kiloan`, `literan`, `per butir`, `setengah`, atau ukuran pecahan.
2. `searchProducts(pool, branchId, text, 3)` seperti sekarang.
3. Ambil semua varian aktif di cabang ini dari grup SKU yang ditemukan (maksimal 2 grup), lalu `stockProvider.statusFor` untuk semuanya dalam satu panggilan.
4. Pilih template (6.3). SKU tanpa grup dan pertanyaan tanpa ukuran/ecer tetap memakai jawaban langkah 6 apa adanya.

### 6.2 Pengurai ukuran (dipakai bersama untuk pertanyaan dan label varian)

`parseSize(text): { amount: number; unit: "g" | "ml" | "pcs" } | null`, di `packages/shared` supaya admin-web bisa memberi peringatan bila label tidak terbaca (hanya peringatan, label tetap boleh disimpan).

| Masukan | Hasil |
|---|---|
| `½ kg`, `1/2 kg`, `0,5 kg`, `setengah kilo`, `500 gr`, `500 gram` | 500 g |
| `seperempat kilo`, `1/4 kg`, `250 g` | 250 g |
| `sekilo`, `1 kg`, `1 kilo` | 1000 g |
| `2 L`, `2 liter`, `2000 ml` | 2000 ml |
| `10 butir`, `isi 10` | 10 pcs |
| `1 tray`, `Premium 5 kg` | `null` untuk tray; 5000 g untuk "Premium 5 kg" (kata lain diabaikan) |

Dua ukuran sama bila satuannya sama dan selisihnya ≤ 2% (agar "1/3 kg" tidak dipaksa cocok dengan 330 g, tetapi "0,5 kg" cocok dengan "500 g"). Pastikan `mask.ts` tidak menyamarkan "1/2" atau "500"; tambahkan tesnya.

### 6.3 Template

`<Grup>` = `product_groups.name`; daftar varian ditulis `label (status)`, status dari `SAID` yang sudah ada (tersedia / sisa sedikit / habis), varian ecer diberi akhiran "ecer".

| Kasus | Contoh teks |
|---|---|
| Tanya ukuran, grup ditemukan | *"Minyak Goreng di cabang ini ada 2 ukuran: 1 L (tersedia), 2 L (habis)."* |
| Ukuran diminta dan ada | *"Gula Pasir ½ kg ada di cabang ini (tersedia), ecer dibungkus toko."* |
| Ukuran diminta, ada tetapi habis | *"Gula Pasir ½ kg sedang habis di cabang ini. Ukuran lain: 1 kg (tersedia)."* |
| Ukuran diminta dan tidak dijual | *"Gula Pasir belum dijual ukuran ¼ kg di cabang ini. Yang ada: ½ kg ecer (tersedia), 1 kg (tersedia)."* |
| Tanya ecer, grup punya varian ecer | *"Gula Pasir bisa dibeli ecer: ½ kg (tersedia). Kemasan utuh: 1 kg (tersedia)."* |
| Tanya ecer, grup tanpa varian ecer | *"Minyak Goreng belum dijual ecer di cabang ini. Yang ada: 1 L (tersedia), 2 L (habis)."* |
| Tanya ukuran/ecer, produk tanpa grup | Jawaban langkah 6 apa adanya, ditambah *"Saat ini hanya ada ukuran ini."* bila `asksSizes` atau `asksEcer`. |
| Produk tidak ditemukan | `null`, jatuh ke chat (sama dengan langkah 6). |

Ukuran hasil pengurai ditulis ulang dari label varian, bukan dari teks pelanggan, supaya teks bebas pelanggan tidak dipantulkan ke jawaban.

### 6.4 Kartu

Kartu `stock` yang ada diperluas secara aditif: setiap item mendapat `variant_label` (nullable) dan `is_ecer`, ditambah `group_name` (nullable) di tingkat kartu. `AssistantCard.tsx` menampilkan label di samping nama; tombol tiap item tetap membuka halaman produk varian itu. Klien lama yang mengabaikan field baru tetap berfungsi.

## 7. Rencana tes langkah 14

- **Migrasi:** `CHECK` grup ⇔ label, label unik per grup tanpa beda huruf besar, RLS aktif di `product_groups`; blok SQL Supabase idempoten diuji dua kali di DB lokal.
- **Katalog:** `variant_count` benar per cabang (varian nonaktif tidak terhitung); `variants` di detail urut dan hanya yang aktif; produk tanpa grup memberi `variants: []`.
- **Admin:** tolak kategori campur, label ganda, hapus grup berisi; admin cabang tidak bisa mengubah grup (403).
- **Keranjang/pricing:** tes yang ada tetap hijau tanpa diubah (bukti bahwa varian tidak menyentuhnya); satu tes berat ongkir dengan SKU ecer.
- **Chatbot:** tabel pertanyaan → jawaban untuk setiap baris 6.3, termasuk "setengah kilo", "1/2 kg", "½ kg", "sekilo", "minyak ukuran apa aja", "telur bisa ecer?", kanal `telegram` → `null`; `parseSize` diuji sendiri; tambahkan 5–8 baris ke golden set routing langkah 10 dan jalankan ulang `eval:routing`.
- **Browser (stack lokal, desktop dan 375 px):** tombol ukuran berpindah varian, varian habis terlihat, tambah ke keranjang memakai varian yang dibuka, label "Ecer" di keranjang, kelola grup di admin.

## 8. Di luar cakupan

- Stok ecer yang diturunkan dari stok utuh (B2) dan jumlah beli pecahan (C).
- Varian dua dimensi (rasa × ukuran) dan foto per grup.
- Melipat daftar katalog menjadi satu kartu per grup (F1).
- Harga per kg yang dihitung otomatis dari harga kemasan.

## 9. Pertanyaan terbuka

**Disepakati (dikonfirmasi Hafizh, 2026-12-08):** F1–F5 dan T1–T3 mengikuti usulan di dokumen ini. T4 tidak dikerjakan di langkah 14; pada 2026-12-10 Hafizh meminta tandanya, jadi daftar picking kurir menampilkan "Ecer · dibungkus toko". Daftar produk ecer asli (T2) belum ada, jadi seed memakai angka tim.

### Untuk FS (Alga)

- **F1.** Daftar katalog tetap satu kartu per SKU (usulan, perubahan kecil) atau dilipat menjadi satu kartu per grup dengan varian bawaan? Melipat berarti `DISTINCT ON (COALESCE(group_id, id))` di `queryProducts` dan memengaruhi paginasi dan peringkat pencarian.
- **F2.** Pindah varian di halaman produk dengan navigasi ke `/b/:branchId/p/<id varian>` (usulan) atau ganti isi di tempat tanpa mengubah URL?
- **F3.** Nama field kontrak: `group_id`, `variant_label`, `variant_count`, `variants[]`, `is_ecer` (JSON snake_case). Setuju, atau ada konvensi lain di customer-web?
- **F4.** Rasa/jenis (Mie Goreng vs Kuah, Beras Premium vs Medium) masuk grup yang sama dengan label bebas, atau hanya ukuran yang boleh menjadi varian? Usulan: label bebas, satu dimensi; Beras Premium 5 kg dan Medium 10 kg satu grup "Beras".
- **F5.** Letak kelola grup di admin-web: di halaman katalog super_admin yang ada (usulan) atau halaman baru?

### Untuk pemilik toko (lewat Hafizh)

- **T1.** Arti "ecer" di toko: hanya barang yang dibungkus/ditimbang toko (gula, beras, bawang, telur per butir), atau juga satuan dari dus (mie per bungkus, rokok ketengan)?
- **T2.** Produk mana yang benar-benar dijual ecer, dengan ukuran apa (½ kg, ¼ kg, 10 butir) dan harga berapa? Apakah harga ecer per kg sama dengan harga kemasan atau lebih mahal?
- **T3.** Apakah bungkus ecer disiapkan lebih dulu dan dihitung sebagai stok sendiri di sistem stok/POS toko (cocok dengan B1), atau ditimbang saat ada pesanan dari stok karung yang sama (perlu `stock_buffer` atau B2)?
- **T4.** Apakah kurir/petugas picking perlu tanda khusus untuk barang ecer (mis. "dibungkus toko, cek berat")?
