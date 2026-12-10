# Midtrans sandbox

Pembayaran uji lewat halaman Midtrans Snap. Tidak ada uang yang dipindahkan.

## Siapkan akun
1. Masuk ke https://dashboard.sandbox.midtrans.com (pastikan Environment: Sandbox).
2. Settings > Access Keys: salin **Server Key**. Simpan di `.env` atau environment Render, jangan di-commit dan jangan dikirim lewat chat.
3. Aktifkan metode yang dipakai (QRIS, VA BCA/BNI/BRI/Mandiri, GoPay, ShopeePay) bila dashboard memintanya.

## Environment API
| Variabel | Isi |
|---|---|
| `PAYMENT_PROVIDER` | `midtrans` |
| `MIDTRANS_SERVER_KEY` | Server Key sandbox |
| `MIDTRANS_IS_PRODUCTION` | `false` |
| `DEMO_MODE` | `true` bila metode "Simulasi (demo)" tetap ditawarkan |
| `CUSTOMER_WEB_URL` | Alamat customer-web, tujuan kembali setelah membayar |

`PAYMENT_PROVIDER=mock` mengembalikan semua metode ke halaman simulasi. Nilai lama `xendit` ditolak saat API menyala.

## URL notifikasi
Di dashboard, isi Payment Notification URL dengan `https://<host-api>/api/v1/webhooks/midtrans`.

Midtrans tidak bisa memanggil `localhost`. Untuk uji lokal, buka port API lewat tunnel (`ngrok http 3000`) dan pakai alamatnya. Tanpa notifikasi, status tetap berubah dalam beberapa detik selama pelanggan membuka halaman pesanan atau halaman kembali: keduanya meminta API mengecek langsung ke Midtrans (`POST /orders/:id/payment/check`). Kalau halamannya sudah ditutup, status baru berubah saat rekonsiliasi, sekitar 15 sampai 20 menit setelah checkout. Jadi URL notifikasi tetap perlu diisi.

## Uji lokal
Variabel dari shell menang atas `infra/docker/local.env`, jadi berkas itu tidak perlu diubah:

```powershell
$env:PAYMENT_PROVIDER = "midtrans"; $env:MIDTRANS_SERVER_KEY = "<server key sandbox>"; pnpm local:api
```

1. Checkout dengan QRIS atau virtual account, lalu tekan Bayar.
2. Bayar lewat https://simulator.sandbox.midtrans.com memakai nomor VA atau gambar QR dari halaman Snap.
3. Status pesanan berubah menjadi "Pembayaran diterima".
4. Buat pesanan lain, tutup halaman Snap tanpa memilih metode, tunggu lewat 15 menit: pesanan dibatalkan dan stok kembali.
