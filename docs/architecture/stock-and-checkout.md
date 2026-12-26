# Stok, checkout dan pembayaran: invarian dan kontrol

Dokumen acuan untuk skill `race-conditions`, `idempotency` dan `api-idempotency-keys`. Setiap kontrol di bawah
menyebut invarian yang dijaga, record yang diperebutkan, dan test yang membuktikannya (`apps/api/test/race/`).

## Invarian

1. **Tidak pernah oversell.** Untuk setiap (cabang, produk): `snapshot − buffer − Σ reservasi ACTIVE+COMMITTED ≥ 0`.
2. **Satu tekan "Bayar" = paling banyak satu pesanan**, berapa kali pun request itu dikirim ulang.
3. **Pesanan yang dibayar selalu masih memegang stoknya.** Reservasi tidak pernah dilepas selama hasil pembayaran belum pasti.
4. **Angka stok di halaman produk adalah petunjuk**, bukan janji. Jaminan ada di reservasi saat checkout.

## Alur checkout (`POST /api/v1/orders`)

```text
Klien: Idempotency-Key (UUID v4) dibuat sekali per niat, dipakai ulang di setiap retry
  │
Baca pengaturan cabang, alamat, biaya bayar (bersamaan, sebelum transaksi; belum dinilai di sini)
  │
Tx1 (satu transaksi Postgres)
  1. INSERT checkout_requests … ON CONFLICT DO NOTHING      ← klaim atomik (PK customer_id + key)
     · konflik → baca klaim; hash beda → 422 IDEMPOTENCY_KEY_REUSED; sama → replay
     · salinan paralel menunggu di PK sampai pemilik COMMIT/ROLLBACK (tanpa SELECT-lalu-INSERT)
  2. kunci keranjang, lalu quote dari pengaturan tadi + isi keranjang
  3. INSERT orders (id = order_id klaim; FK klaim DEFERRABLE) + order_items
  4. Redis Lua: cek-dan-kurangi semua SKU sekaligus (gerbang cepat, menyerap lonjakan)
  5. INSERT stock_reservations ACTIVE
  6. Kunci baris stock_snapshots (urut product_id) → hitung ulang sellable di Postgres
     · < 0 → 409 OUT_OF_STOCK, Redis dikembalikan, counter di-refresh dari Postgres
  7. kosongkan keranjang → COMMIT
  │
Tx2: buat invoice di provider (di luar transaksi), CREATED → PENDING_PAYMENT
```

- Redis adalah **admission control**: 1000 pembeli untuk 5 unit → 995 ditolak di Redis tanpa menyentuh kunci baris
  Postgres. Postgres adalah **otoritas**: yang lolos Redis (≤ jumlah stok) diserialisasi per produk oleh kunci baris
  snapshot, jadi counter Redis yang melenceng ke atas (eviction, restart, restore saat flush) tidak bisa menjual lebih.
- Klaim, pesanan dan reservasi commit atau rollback bersama. Checkout yang ditolak (stok habis, keranjang kosong) tidak
  meninggalkan klaim, jadi retry dengan key yang sama dievaluasi ulang.
- Replay: pesanan sudah PENDING_PAYMENT atau lebih → jawaban asli (200, header `Idempotent-Replayed: true`).
  Masih CREATED (Tx2 berjalan, atau prosesnya mati di antara Tx1 dan Tx2) → 409 `CHECKOUT_IN_PROGRESS` dengan
  `order_id`; replay tidak pernah memulai pembayaran kedua, rekonsiliasi yang menyelesaikannya.
  Pembayaran gagal dimulai → 502 `PAYMENT_INIT_FAILED` yang sama setiap kali (keranjang sudah dikembalikan).
- Klien (customer-web) me-retry otomatis hanya untuk tanpa respons, 503, atau `CHECKOUT_IN_PROGRESS`, selalu dengan
  key yang sama. Jawaban final mengakhiri key; request berbeda (alamat/metode) memakai key baru.
- Retensi key 24 jam (`expires_at`), dihapus oleh loop sweeper. Setelah kedaluwarsa, key yang sama dianggap checkout
  baru; keranjang yang sudah kosong membuatnya `CART_EMPTY`.

## Siklus reservasi

```text
ACTIVE ──PAYMENT_SUCCESS (outbox)──────────▶ COMMITTED ──CANCELLED──▶ RELEASED
ACTIVE ──PAYMENT_EXPIRED / CANCELLED / FAILED──▶ RELEASED
COMMITTED ──FAILED + admin "Konfirmasi barang kembali"──▶ RELEASED
COMMITTED ──pesanan DELIVERED (sweeper, tiap 60 detik)──▶ SETTLED, snapshot berkurang sebanyak qty yang sama
```

- **SETTLED = barang sudah keluar dari toko.** Reservasi berhenti dihitung sebagai stok tertahan dan
  `stock_snapshots.qty` turun sebanyak itu dalam satu transaksi, jadi sellable dan counter Redis tidak berubah. Tanpa
  langkah ini setiap pembacaan katalog menjumlah seluruh riwayat penjualan. Sweeper mengerjakan paling banyak 10.000
  baris per putaran, jadi pesanan lama terselesaikan bertahap. Memegang kunci rebuild (shared), jadi tidak berpapasan
  dengan admin yang sedang mengubah stok. Snapshot yang lebih kecil dari yang tertahan dibiarkan COMMITTED.

- **Gagal antar: stok kembali saat admin mengonfirmasi barang sudah di toko**, bukan saat kurir menandai gagal.
  Dikerjakan dalam transaksi konfirmasi yang sama, jadi konfirmasi kedua (409) tidak menambah stok lagi. Yang kembali
  adalah `picked_qty`; sisa yang memang kurang saat picking dikurangkan dari snapshot karena barangnya tidak ada.
  Barang yang kembali dalam keadaan rusak dikurangi admin di Produk. Pesanan yang sudah dikonfirmasi sebelum aturan
  ini ada tidak diubah.

- Rilis/commit idempoten: hanya baris yang benar-benar berpindah status yang dikembalikan ke Redis.
- **Rilis mengubah Postgres dan Redis di bawah kunci rebuild (shared) yang sama**, lewat satu pintu `releaseStock`.
  Ubah stok oleh admin, refresh dan rebuild memegang kunci itu secara eksklusif, jadi mereka melihat kedua sisi sebelum
  rilis atau sesudahnya, tidak pernah di antaranya (dulu unit bisa terhitung dua kali di Redis, atau hilang). Redis
  diisi dulu, COMMIT terakhir: counter yang terlalu tinggi ditolak Postgres saat checkout lalu diperbaiki, sedangkan
  yang terlalu rendah akan menyembunyikan stok. Bila COMMIT gagal, counter dibaca ulang dari Postgres.
- **Sweeper tidak melepas reservasi pesanan CREATED/PENDING_PAYMENT**, walau `expires_at` lewat. Hasil pembayaran
  (webhook atau rekonsiliasi ke provider) yang memutuskan. Kegagalan rekonsiliasi berarti stok tertahan lebih lama,
  bukan pesanan dibayar tanpa stok. Sweeper hanya: melepas milik pesanan CANCELLED/FAILED yang handler-nya hilang,
  meng-commit milik pesanan yang sudah dibayar tapi belum di-commit, dan menyelesaikan (SETTLED) milik pesanan yang
  sudah diantar.
- Webhook: event disimpan dulu, status diambil ulang dari provider, `settleInTx` mengunci baris pesanan dan memeriksa
  status, jadi webhook ganda/terlambat dan rekonsiliasi aman dijalankan berulang.
- Selama pelanggan membuka pesanan yang belum dibayar, customer-web memanggil `POST /orders/:id/payment/check`. API
  menanyakan transaksinya ke provider lewat jalur yang sama, paling banyak sekali per 4 detik per pesanan.

## Refund (`apps/api/src/modules/refunds`)

```text
NEEDS_DESTINATION ──customer isi rekening/e-wallet──▶ READY ──admin transfer + unggah struk + no. ref──▶ COMPLETED
```

- **Dibuka otomatis di transaksi penyebabnya** (kunci `dedupe_key`, unik per pesanan):
  pesanan yang sudah dibayar dibatalkan (`auto:cancelled`, penuh), barang kurang saat picking
  (`auto:shortage`, Σ (qty − picked_qty) × harga), pembayaran masuk ke pesanan yang sudah batal
  (`auto:late:<invoice>`). Replay event menemukan refund yang sama. Refund manual admin memakai
  `manual:<idempotency_key>` dari dialog (sama key + isi beda → 422).
- **Σ refund per pesanan ≤ grand_total**: setiap insert membaca jumlah di bawah kunci baris `orders`.
- **Selesai hanya dari READY** dalam satu `UPDATE … WHERE status = 'READY'`; mengulang dengan struk yang sama
  mengembalikan refund yang sudah selesai, struk lain → 409. Struk wajib ada di storage (`refunds/<id>/<uuid>.jpg`).
  Constraint DB: COMPLETED ⇔ ada struk, no. ref, dan waktu selesai; READY/COMPLETED ⇒ ada rekening.
- Customer melihat nomor rekening tersamar (4 digit terakhir), no. ref, waktu, dan foto struk (URL bertanda tangan
  5 menit). Admin melihat nomor lengkap. Customer bisa mengubah rekening sampai refund selesai.
- Belum: refund lewat API gateway (Midtrans), notifikasi push/WA, pembatalan refund yang salah dibuat.

## Stok live (`GET /api/v1/branches/:id/stock/stream?product_ids=…`, SSE, publik)

- Setiap penulisan counter mem-publish key yang berubah ke channel Redis `stock:changed`; semua instance API mendengar.
- Hub per instance (`inventory/live.ts`) menggabungkan lonjakan (satu push per 250 ms per produk), membaca nilai
  sendiri (Redis, fallback Postgres), dan hanya mengirim produk yang berubah. Resync tiap 15 detik menutup pesan yang
  hilang. Heartbeat 20 detik. Maksimal 2000 stream per instance (503 `LIVE_STOCK_BUSY`). Tidak memegang koneksi DB.
- Klien menutup stream saat tab tersembunyi, membuka lagi (dengan snapshot) saat kembali, dan jatuh ke polling
  20 detik bila stream gagal ("Diperbarui berkala").

## Batas yang diketahui

- Rewrite `/api/*` di static site Render **menahan seluruh respons sampai selesai**, jadi stream SSE tidak pernah
  sampai lewat jalur itu (terbukti 16 Nov 2026: 25 detik tanpa satu byte pun, sementara langsung ke API snapshot
  datang seketika). Karena itu browser membuka stream langsung ke origin API: `GET /meta/config` memberi
  `live_stock_origin` dari `PUBLIC_API_URL` atau `RENDER_EXTERNAL_URL` (diisi Render otomatis), dan route stream
  mengirim `Access-Control-Allow-Origin: *` (publik, read-only, tanpa kredensial). Bila snapshot pertama tidak datang
  dalam 5 detik, klien menutup stream, polling 20 detik ("Diperbarui berkala"), lalu mencoba lagi (3 s, 15 s, 60 s).
- Rate limit per IP untuk checkout belum ada; key + kunci keranjang mencegah duplikat dari satu pelanggan.

## Test

`apps/api/test/race/stock-reservation.test.ts` dan `checkout-idempotency.test.ts`: 50 checkout paralel untuk 1 unit,
20 salinan paralel satu key, key dipakai ulang dengan body lain, counter Redis sengaja dinaikkan (Postgres tetap
menolak), pembayaran terlambat setelah reservasi lewat waktu, pesanan dibayar yang belum di-commit, penyelesaian stok
pesanan terkirim bersamaan dengan checkout, admin mengubah stok tepat di tengah rilis.

File test berjalan paralel di satu database dan satu outbox, jadi event milik sebuah test bisa sedang dikerjakan proses
file lain. Tunggu event pesanan itu dengan `handleEventsOf(pool, orderId)`; antrean yang tampak kosong bukan bukti bahwa
event-nya sudah selesai. Jangan pula menghapus counter Redis milik cabang lain.
Jalankan terhadap stack lokal (lihat CLAUDE.md), jangan terhadap `.env` root.
