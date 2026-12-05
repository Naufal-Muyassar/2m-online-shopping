# Panduan Langkah Akhir Sebelum Deploy (perapian folder, uji Streamlit asli, checklist)

Asumsi: paket diekstrak ke folder `dashboard_streamlit_v2/` sehingga ada `dashboard_streamlit_v2/dashboard/app.py`. Semua perintah dijalankan dari **`dashboard_streamlit_v2/`** (folder yang berisi `dashboard/`), bukan dari dalam `dashboard/`.

## 1. Merapikan folder: satu sumber data uji
Sumber tunggal data uji adalah **`dashboard_streamlit_v2/dashboard/uji_data/`**. Salinan lain (mis. hasil mengekstrak `paket_uji_dasbor.zip` ke folder `uji_dasbor/` atau `uji_data/` di luar `dashboard/`) berlebihan dan berisiko membuat penguji memakai berkas yang berbeda.

**Langkah (jangan langsung menghapus; bandingkan dulu).** Ganti `uji_dasbor` dengan nama folder duplikat yang sebenarnya pada komputer Anda.

macOS / Linux:
```bash
diff -rq uji_dasbor dashboard_streamlit_v2/dashboard/uji_data     # tidak ada keluaran = isi identik
rm -r uji_dasbor                                                   # hapus HANYA bila diff tidak menampilkan apa pun
rm -f paket_uji_dasbor.zip                                         # zip ini juga hanya salinan uji_data
```
Windows (PowerShell):
```powershell
$a = Get-ChildItem -Recurse -File .\uji_dasbor | ForEach-Object { (Get-FileHash $_.FullName).Hash + " " + $_.Name } | Sort-Object
$b = Get-ChildItem -Recurse -File .\dashboard_streamlit_v2\dashboard\uji_data | ForEach-Object { (Get-FileHash $_.FullName).Hash + " " + $_.Name } | Sort-Object
Compare-Object $a $b                                               # tidak ada keluaran = isi identik
Remove-Item -Recurse -Force .\uji_dasbor                           # hapus HANYA bila Compare-Object kosong
Remove-Item .\paket_uji_dasbor.zip
```
Bila ada perbedaan, **jangan hapus**: salinan di luar `dashboard/` mungkin sudah Anda ubah. Salin perubahan itu ke `dashboard/uji_data/` atau buang dengan sadar. Bila `uji_data` rusak, buat ulang dengan `python dashboard/buat_paket_uji.py`.

Hasil akhir yang benar: tidak ada folder `uji_*` di luar `dashboard/`, dan `dashboard/uji_data/` berisi `harapan_filter.csv` ditambah berkas `uji_*.csv`.

## 2. Urutan perintah: uji, lalu jalankan di Streamlit asli
macOS / Linux:
```bash
cd dashboard_streamlit_v2
python3 -m venv .venv && source .venv/bin/activate
pip install -r dashboard/requirements.txt
pip show streamlit | grep Version                 # harus 1.35.x sampai 1.55.x (dipin di bawah 1.56)
python dashboard/test_logic.py                    # harapan: semua lolos, kode keluar 0
python dashboard/test_app_stub.py                 # harapan: semua lolos (stub Streamlit)
python dashboard/verifikasi_harapan.py            # harapan: 9 cocok, 0 beda
python dashboard/uji_apptest_streamlit_asli.py    # PERTAMA KALI di Streamlit ASLI (lihat catatan)
streamlit run dashboard/app.py                    # buka http://localhost:8501
```
Windows (PowerShell): ganti dua baris awal dengan
```powershell
cd dashboard_streamlit_v2
py -m venv .venv ; .\.venv\Scripts\Activate.ps1
pip install -r dashboard\requirements.txt
pip show streamlit | Select-String Version
```
lalu jalankan perintah `python dashboard/...` yang sama.

**Catatan `uji_apptest_streamlit_asli.py`:** skrip ini belum pernah dijalankan oleh pembuat. Bila ada pemeriksaan GAGAL, baca pesannya: bisa jadi API `AppTest` berbeda antar versi (bukan bug aplikasi). Simpan seluruh keluarannya; itu bahan perbaikan.

**Setelah `streamlit run`**, di peramban: (1) halaman terbuka tanpa kotak merah "Dasbor gagal dimuat"; (2) 6 kartu angka tampil, Total order = 3.000; (3) ubah Cabang, Periode, Kategori, SKU; (4) tab Keuangan 2M menampilkan tiga kelas jarak; (5) di sidebar, unggah berkas dari `dashboard/uji_data/` dan cocokkan dengan Berita Acara skenario 2.

## 3. Checklist verifikasi akhir sebelum deploy ke Streamlit Community Cloud
**A. Lokal (wajib hijau semua)**
- [ ] `test_logic.py`, `test_app_stub.py`, `verifikasi_harapan.py` lolos tanpa gagal.
- [ ] `uji_apptest_streamlit_asli.py` dijalankan; setiap GAGAL sudah dijelaskan atau diperbaiki.
- [ ] `streamlit run dashboard/app.py` berjalan; 4 filter dan unggah CSV dicoba manual.
- [ ] Versi Streamlit terpasang sesuai pin (1.35 sampai di bawah 1.56) dan dicatat di Berita Acara.

**B. Repo dan rahasia**
- [ ] Tidak ada data asli, token, atau `DASH_JWT_SECRET` di repo (cek riwayat commit juga).
- [ ] `requirements.txt` ada di folder yang sama dengan `app.py` (atau akar repo); isinya tetap `streamlit>=1.35,<1.56`.
- [ ] Bila `.streamlit/config.toml` dipakai: salin ke akar repo (Cloud membacanya dari akar).
- [ ] Folder duplikat uji sudah dibersihkan (bagian 1).

**C. Pengaturan Cloud**
- [ ] *Main file path* = `dashboard/app.py` (sesuaikan bila `app.py` ada di akar repo).
- [ ] Python dipilih sama dengan lokal bila opsi tersedia (lokal Anda: 3.12).
- [ ] Secrets: `DASH_JWT_SECRET` (acak, minimal 32 karakter) bila akan ditanam di admin-web; **tanpa ini dasbor berjalan MODE DEMO tanpa autentikasi** (hanya aman untuk data sintetis).

**D. Setelah deploy**
- [ ] Log build menunjukkan versi Streamlit sesuai pin dan tanpa galat impor.
- [ ] URL terbuka; Total order 3.000; filter dan unggah bekerja seperti lokal.
- [ ] Tanpa token (bila secret aktif): tampil "Akses ditolak", bukan data.
- [ ] Putuskan sikap tim soal hibernasi (lihat `embed/PANDUAN_EMBED_ADMIN_WEB.md`, bagian 5).

**E. Embed di admin-web (Full-Stack)**
- [ ] Endpoint penerbit token berjalan; `branch_id` di token sama dengan nilai `cabang_id` pada data.
- [ ] CSP `frame-src` mengizinkan URL dasbor; uji bahwa pembingkaian tidak diblokir.
- [ ] Berita Acara skenario 1, 2, 3 diisi dengan bukti nyata sebelum dinyatakan lolos.
