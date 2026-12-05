# Panduan Pemasangan Dasbor di admin-web (untuk tim Full-Stack)
*Tugas No. 14 · Komponen: `DashboardEmbed.tsx` · Status: komponen teruji 10/10 di Chromium terhadap dasbor PALSU; **belum diuji terhadap dasbor Streamlit asli di admin-web***

## 1. Alur
```
admin-web (React, sudah login) --1. minta token--> backend admin-web (JWT HS256, umur 10 menit)
admin-web --2. <iframe src="https://APP.streamlit.app/?embed=true&token=JWT">--> dasbor Streamlit
dasbor: verifikasi JWT, batasi cabang dari klaim, tampilkan data, kirim postMessage "siap" ke admin-web
admin-web: tidak ada sinyal "siap" dalam 20 dtk (atau ada sinyal "galat") --> tampilkan state galat
```

## 2. Prasyarat (centang sebelum memasang)
- [ ] Dasbor sudah di-deploy dan URL-nya diketahui. Versi Streamlit dipin sesuai `requirements.txt` (1.35 sampai di bawah 1.56).
- [ ] `DASH_JWT_SECRET` (acak, minimal 32 karakter) **sama persis** di Secrets Streamlit dan environment backend admin-web. Jangan di repo.
- [ ] Nilai `branch_id` di token sama dengan nilai kolom `cabang_id` pada data (mis. `C01`). Bila ID di basis data berbeda (UUID), buat pemetaan di backend.
- [ ] CSP admin-web mengizinkan `frame-src https://NAMA-APP.streamlit.app`.
- [ ] Belum diverifikasi: apakah Streamlit Community Cloud mengizinkan aplikasi dibingkai oleh domain admin-web. Uji di peramban; bila diblokir, komponen menampilkan state galat (bukan layar kosong).

## 3. Langkah pemasangan
**A. Backend** menerbitkan token. `branch_id` wajib dari sesi login, **bukan** dari parameter request:
```js
import jwt from "jsonwebtoken";
app.post("/admin/dashboard-token", requireAdmin, (req, res) => {
  const klaim = { role: req.user.role, ...(req.user.role === "branch_admin" && { branch_id: req.user.branchId }) };
  res.json({ token: jwt.sign(klaim, process.env.DASH_JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" }) });
});
```
Peran yang diterima dasbor: `super_admin` (semua cabang) dan `branch_admin` (hanya `branch_id`-nya). Peran lain ditolak.

**B. Frontend**: salin `DashboardEmbed.tsx` ke admin-web lalu pakai:
```tsx
const { data, refetch } = useQuery(["dash-token"], () => api.post("/admin/dashboard-token"), { staleTime: 0 });
const DASH = import.meta.env.VITE_DASHBOARD_URL;      // https://nama-app.streamlit.app
return data ? <DashboardEmbed src={`${DASH}/?embed=true&token=${data.token}`} urlTabBaru={DASH} onCobaLagi={() => refetch()} /> : null;
```
| Prop | Fungsi | Bawaan |
|---|---|---|
| `src` | URL dasbor + token | wajib |
| `urlTabBaru` | tautan tanpa token untuk membangunkan aplikasi di tab baru | kosong (tautan disembunyikan) |
| `batasWaktuMs` | batas tunggu sinyal siap | 20000 |
| `onCobaLagi` | dipanggil saat Coba lagi; **terbitkan token baru di sini** karena token berumur pendek | - |
| `modeSinyal` | `"wajib"`: siap hanya bila ada sinyal. `"opsional"`: iframe selesai dimuat dianggap siap (jangan pakai kecuali sinyal tidak bisa dikirim; app tertidur ikut dianggap siap) | `"wajib"` |
| `tinggi` | tinggi area | 900 |

## 4. Tampilan state (fallback UI)
| State | Pemicu | Tampilan | Pengguna dapat |
|---|---|---|---|
| Memuat | awal, atau setelah Coba lagi | Memuat dasbor (jika baru dibangunkan, bisa sampai satu menit) | menunggu |
| Siap | sinyal `2m-dashboard-siap` dari dasbor | iframe tampil | memakai dasbor |
| Galat (tak merespons) | tidak ada sinyal dalam `batasWaktuMs`: app tertidur, mati, URL salah, pembingkaian diblokir | Dasbor tidak dapat dimuat + pesan tidak merespons | Coba lagi; Buka di tab baru |
| Galat (dari dasbor) | sinyal `2m-dashboard-galat` (token kedaluwarsa/tidak valid, data gagal dimuat) | pesan dari dasbor | Coba lagi (token baru) |

Peran ARIA: state galat memakai `role="alert"`, memuat memakai `role="status"`. Tombol dan tautan memakai gaya bawaan peramban; sesuaikan dengan sistem desain admin-web.

## 5. Aplikasi tertidur (hibernasi)
Laporan pengguna di forum Streamlit (bukan dokumentasi resmi): aplikasi Community Cloud tidur setelah sekitar 12 jam tanpa kunjungan dan tombol bangun tidak berfungsi di dalam iframe. Halaman tertidur tetap memicu `onLoad`, itu sebabnya komponen memakai sinyal, bukan `onLoad`. Pilihan tim: (a) terima: state galat + Buka di tab baru; (b) commit kosong berkala (ada laporan tetap tertidur); (c) hosting lain.

## 6. Batasan yang diketahui
- Bila dasbor mati **setelah** tampil normal, admin-web tidak diberi tahu; Streamlit menampilkan pesan koneksinya sendiri di dalam iframe. Sinyal dari sisi klien tidak bisa mendeteksi matinya server.
- Sinyal dikirim lewat `st.html` (Streamlit baru) atau `components.html` (lama; berstatus usang sejak 1.56). Jalur `st.html` belum diuji di Streamlit asli. Jika sinyal gagal terkirim, dasbor tetap tampil tetapi admin-web akan menampilkan galat setelah batas waktu; gunakan `modeSinyal="opsional"` sementara.
- Komponen menerima pesan dari origin dasbor dan dari origin `"null"` (iframe komponen Streamlit tanpa same-origin). Pesan hanya mengubah state tampilan, tidak membawa data.

## 7. Keamanan
Token ada di URL (tercatat di riwayat dan log): umur 10 menit, HTTPS saja, jangan dicatat di log aplikasi, rotasi `DASH_JWT_SECRET` berkala. Tanpa `DASH_JWT_SECRET` dasbor berjalan **MODE DEMO tanpa autentikasi**: jangan dipakai dengan data asli.

## 8. Cara menguji
- Otomatis (komponen vs dasbor palsu): `dashboard/embed/uji_browser/README.md` (10 skenario).
- Manual pada sistem sebenarnya: Berita Acara skenario 3 (K1 sampai K6).
