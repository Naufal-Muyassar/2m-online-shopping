# Beranda toko: banner event dan kolom produk

Status: dibuat 2026-12-27. Menggantikan hero `SignPanel` di katalog customer-web.

## Apa yang tampil

- **Banner event** (kiri, dari `lg`): sampai 5 slide yang aktif hari ini. Satu komponen `PromoBannerView` (`packages/promo`) dipakai toko dan pratinjau admin, jadi hasilnya selalu sama.
- **Kolom produk** (kanan, sama tinggi dengan banner; di bawah `lg` jadi baris geser): produk diskon, terlaris, atau pilihan admin.
- Tanpa banner aktif: sapaan bawaan 2M. Tanpa produk di kolom: banner selebar halaman.

Diatur di admin: **Config › Promo**, per cabang (`branch_admin` cabangnya sendiri, `super_admin` lewat pilihan cabang).

## Keputusan

| Hal | Pilihan | Alasan |
|---|---|---|
| Gaya banner | `photo` (teks di atas foto), `split` (teks di samping foto), `poster` (gambar jadi, tanpa teks tambahan) | Foto toko datang dalam tiga bentuk: suasana, produk berlatar putih, poster bertulisan |
| Rasio | Desktop 2:1, HP 1,6:1, tanpa kolom 2,72:1 | 2:1 sama dengan ukuran banner toko Shopee, jadi posternya bisa dipakai ulang. HP sedikit lebih tinggi supaya label, judul dua baris dan tombol muat |
| Memotong foto | Titik fokus (x, y) + zoom + penuh/utuh, terpisah untuk desktop dan HP | Tetap benar di ukuran layar apa pun, tidak seperti kotak potong tetap |
| Foto utuh | Ruang kosong diisi warna atau salinan buram fotonya | Poster persegi tidak pernah terpotong |
| Keterbacaan | Lapisan gelap awal dihitung dari foto sampai kontras 4,5:1; admin diperingatkan bila kurang | WCAG AA; foto toko sering terang dan ramai |
| Teks panjang | Judul mengecil bertahap sampai muat (`useFit`) | Admin tidak perlu menebak panjang teks |
| Slide otomatis | 7 detik, hanya dengan mouse, berhenti setelah disentuh, ada tombol jeda; mati di HP dan saat gerakan dikurangi | Baymard dan NN/g; WCAG 2.2.2 |
| Harga coret | `branch_products.compare_at_price`, tampilan saja; keranjang dan pesanan tetap memakai `price` | Tidak menyentuh perhitungan uang. Hilang sendiri bila harga naik sampai harga lama |
| Terlaris | Jumlah pesanan `DELIVERED` 30 hari terakhir yang memuat produk, di-cache 10 menit per cabang | Satu pesanan borongan tidak menentukan urutan |
| Foto produk di kolom | Bawaan foto katalog; foto dan bingkai khusus per cabang di `promo_product_photos` | Foto katalog milik semua cabang dan hanya diubah super admin |

Batas: 12 banner tersimpan per cabang, 12 produk di kolom. Tanggal banner memakai hari WIB dan kedua ujungnya ikut dihitung.

## API

- `GET /branches/:id/promo` (publik): banner yang tampil hari ini dan kolom produknya, tanpa produk habis.
- `GET /branches/:id/products?discounted=true`: tujuan "Lihat semua" dan tautan `discount`.
- `/admin/promo`: `GET /`, `POST /image-upload-url`, `POST|PUT|DELETE /banners`, `PUT /banners/order`, `PUT /shelf`, `PUT|DELETE /products/:id/photo`.
- `GET /promo-images/:file` (publik): foto yang diunggah (JPG, PNG, WebP).

Foto dikecilkan di browser (maksimal 2000 px dan 600 KB) lalu diunggah langsung ke penyimpanan. "Hapus latar putih" juga berjalan di browser, tanpa layanan luar.

## Riset (2026-12-27)

Dibuka tanpa login: Klik Indomaret, Alfagift, Blibli, Tokopedia, Lazada, Segari, Astro, Sayurbox (HP), Ocado. Shopee dan Gopuff menolak akses otomatis. Yang diambil: banner membulat dengan slide berikutnya mengintip di HP, produk nyata dengan harga tepat di dekat banner, slide sedikit. Yang dihindari: 7 sampai 14 slide, tulisan kecil di dalam gambar, hitung mundur tanpa tenggat nyata.

- Baymard, homepage carousel: https://baymard.com/blog/homepage-carousel
- NN/g, designing effective carousels: https://www.nngroup.com/articles/designing-effective-carousels/
- Ukuran banner toko Shopee: https://seller.shopee.co.id/edu/article/798
- Shopify, focal point: https://help.shopify.com/en/manual/online-store/images/theme-images
- WCAG 2.2.2 Pause, Stop, Hide: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html
