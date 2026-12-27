# Rancangan: foto bukti pengambilan barang

Dibuat dan dikerjakan 2026-12-27 dari permintaan manajer, dengan saran F1 sampai F4 di bawah. **Tidak bergantung pada sambungan POS.** Migrasi: `1761000000028_proof_of_pickup.sql`.

## 0. Ringkasan

- Kurir memotret barang di toko sebelum berangkat. Tanpa foto, pesanan tidak bisa berpindah dari **Siapkan barang** ke **Antar**.
- Foto tampil di admin dan di halaman pesanan pelanggan.
- Alur fotonya memakai yang sudah ada untuk bukti pengantaran (kompres, lokasi, unggah, simpan), jadi kurir tidak belajar cara baru.
- Sebelumnya admin tidak bisa melihat foto apa pun, termasuk bukti pengantaran. Sekarang keduanya ada di panel pesanan admin.

## 1. Keputusan

Belum dikonfirmasi manajer; yang dikerjakan mengikuti kolom kanan.

| ID | Pertanyaan | Yang dipakai |
|---|---|---|
| F1 | Fotonya wajib atau boleh dilewati? | Wajib. Kalau kamera rusak, kurir melepas order supaya diambil kurir lain |
| F2 | Satu foto atau per barang? | Satu foto berisi semua barang. Per barang memperlambat kurir pada pesanan besar |
| F3 | Pelanggan melihatnya mulai kapan? | Sejak kurir berangkat (`ON_DELIVERY`) |
| F4 | Kurir harus berada di dekat toko saat memotret? | Tidak ditolak, karena GPS di dalam toko sering meleset. Admin melihat jaraknya, misalnya "40 m dari toko" |

## 2. Alur kurir

```text
Siapkan barang: centang semua barang
  │
[Mulai antar] → layar "Foto barang": ambil foto, lihat pratinjau, [Kirim foto & berangkat]
  │             kompres (≤ 300 KB) → lokasi → unggah → simpan → status ON_DELIVERY
  │             gagal di tengah: [Coba lagi] melanjutkan dari langkah yang gagal
Antar
```

Tombol "Mulai antar" baru aktif sesudah semua barang dicentang. Petunjuk di layar mengingatkan bahwa pelanggan melihat foto ini, jadi data pesanan lain tidak boleh ikut terfoto.

## 3. Data dan aturan

```sql
CREATE TABLE proof_of_pickup (
  order_id   uuid PRIMARY KEY REFERENCES orders(id),
  branch_id  uuid NOT NULL REFERENCES branches(id),
  courier_id uuid NOT NULL REFERENCES couriers(user_id),
  photo_key  text NOT NULL,
  lat        double precision NOT NULL,
  lng        double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE proof_of_pickup ENABLE ROW LEVEL SECURITY;
```

- **Tabel sendiri, bukan kolom jenis di `proof_of_delivery`.** Tabel lama berisi satu foto per pesanan, dan `hasProof` hanya menanyakan "ada foto atau tidak". Kalau foto pengambilan masuk ke sana, kurir bisa menyelesaikan pesanan dan menerima upah penuh tanpa memotret di alamat pelanggan.
- **Kunci berkas juga dipisah**: `pickups/<order_id>/<uuid>.jpg`. Foto pengambilan jadi tidak bisa didaftarkan ulang sebagai bukti pengantaran.
- **Order dilepas** (`PICKING → ACCEPTED`): baris fotonya dihapus di transaksi yang sama. Kurir berikutnya harus memotret sendiri.
- Foto boleh diganti selama `PICKING`. Sesudah berangkat tidak bisa diubah. Pendaftarannya memegang kunci baris pesanan, jadi foto yang datang terlambat sesudah order dilepas tidak ikut tersimpan.
- Server memeriksa berkasnya benar-benar sudah terunggah, sama dengan bukti pengantaran.

## 4. Perubahan

| Bagian | Perubahan |
|---|---|
| `packages/shared` `constants/order-status.ts` | `PICKING → ON_DELIVERY` ditambah syarat `pickup_proof` |
| `packages/shared` contracts | `pickup_proof` di detail pesanan pelanggan; respons foto untuk admin |
| API kurir | `POST /courier/orders/:id/pickup-proof/upload-url` dan `POST /courier/orders/:id/pickup-proof`, hanya saat `PICKING` dan hanya kurir yang memegang order |
| API admin | `GET /admin/orders/:id/proofs`, dibatasi cabang, berisi foto pengambilan dan pengantaran beserta waktu, jarak, dan nama kurir |
| Kode error baru | `PICKUP_PROOF_REQUIRED` (409): "Foto barang dulu sebelum berangkat." |
| `courier-pwa` | `ProofFlow` dan `useProofSubmit` mendapat mode pengambilan; tombol "Mulai antar" membuka layar foto |
| `admin-web` | Bagian "Foto bukti" di panel pesanan (`OrderPanel`), dimuat saat panel dibuka, bisa diperbesar. Pesanan lama bisa dilihat lewat filter tanggal yang sudah ada |
| `customer-web` | Bagian "Barang diambil dari toko" di atas "Bukti pengantaran", mulai `ON_DELIVERY`, juga tampil bila pengantaran gagal |
| Panduan kurir, admin, pelanggan | Satu kalimat di halaman Panduan masing-masing |
| Skrip dan tes | `smoke-e2e.ts` dan tes yang melewati `ON_DELIVERY` mendaftarkan foto dulu; tes baru di `test/integration/pickup-proof.test.ts` |

API dan aplikasi kurir di-deploy bersamaan. Aplikasi kurir versi lama tidak punya layar fotonya, jadi kurir yang sedang menyiapkan barang perlu memuat ulang aplikasi.

## 5. Hubungan dengan POS

Kurir berangkat adalah saat barang akan dicatat keluar di POS (rancangan sambungan POS, belum dikerjakan). Karena foto wajib ada sebelum berangkat, setiap nota online di POS punya foto barangnya di toko online. Fotonya tidak dikirim ke POS.

## 6. Yang diuji

- Berangkat tanpa foto ditolak, termasuk lewat panggilan API langsung.
- Dengan foto pengambilan saja, pesanan tetap tidak bisa diselesaikan (`PROOF_REQUIRED`).
- Kurir lain, atau pesanan yang bukan `PICKING`, tidak bisa mengunggah.
- Order dilepas lalu diambil kurir lain: foto lama tidak dihitung.
- Koneksi putus saat mengunggah: "Coba lagi" menyelesaikan tanpa memotret ulang.
- Admin cabang lain dan pelanggan lain tidak bisa melihat fotonya.
- Tampilan kurir, admin, dan pelanggan di lebar 375, 768, dan 1440.

## 7. Batas yang diketahui

- `capture="environment"` meminta kamera, tetapi sebagian ponsel tetap membolehkan memilih dari galeri. Sama dengan bukti pengantaran sekarang.
- Setiap pesanan menambah satu berkas sampai 300 KB. Belum ada penghapusan foto lama, jadi 1.000 pesanan menambah paling banyak sekitar 300 MB.
