# Hasil Verifikasi Kesiapan Deploy Dasbor (Tugas No. 13)

## Kesimpulan singkat
Kode **siap dijalankan**, tetapi **belum terbukti pada Streamlit asli**: Streamlit tidak terpasang di lingkungan pemeriksa dan tidak ada akses internet. Pemeriksaan dilakukan lewat tinjauan kode, pencarian dokumentasi, dan uji pada Streamlit tiruan (stub). Kode yang Anda unggah identik dengan versi yang sudah saya uji (dicek per byte); setelah itu saya memperbaiki 8 masalah (di bawah), lalu 4 celah tambahan pada audit lanjutan (bagian Pembaruan v3).

## Masalah yang ditemukan dan diperbaiki
| No | Masalah | Dampak | Perbaikan |
|---|---|---|---|
| 1 | `components.html` (pengirim sinyal ke admin-web) berstatus usang sejak Streamlit 1.56 dan akan dihapus; `requirements.txt` tanpa batas versi, sehingga Cloud memasang rilis terbaru | Dasbor bisa gagal total saat deploy | `streamlit>=1.35,<1.56`; `st.html(unsafe_allow_javascript)` dicoba dulu, lalu `components.html`; kegagalan sinyal tidak menjatuhkan dasbor |
| 2 | `use_container_width` pada `st.dataframe` berstatus usang | Peringatan, lalu galat di rilis mendatang | Dihapus (4 tempat) |
| 3 | Filter **Kategori tidak memfilter apa pun**, hanya mempersempit daftar SKU | Kriteria 4 filter tidak terpenuhi | Kategori tanpa SKU = semua SKU dalam kategori itu |
| 4 | Data bawaan dicari di `data/` saja; bila berkas sejajar dengan `app.py` (seperti unggahan) aplikasi gagal memuat | Layar Dasbor gagal dimuat | Dicari di `data/` lalu di folder app; template juga |
| 5 | Unggahan dengan banyak baris bermasalah diterima diam-diam (baris dibuang) | Tidak sesuai kriteria menolak data salah | Lebih dari 10% baris bermasalah: seluruh unggahan ditolak, pesan menyebut kolom dan nomor baris CSV |
| 6 | Pesan galat (bisa berasal dari berkas unggahan) disisipkan ke skrip sinyal tanpa escape | Celah injeksi skrip di halaman dasbor | Pesan di-JSON-kan, `< > &` di-escape; diuji dengan `</script><img onerror=...>` |
| 7 | Pesan galat CSV kosong teknis ("Could not determine delimiter") | Tidak jelas bagi pengguna | Pesan jelas berbahasa Indonesia + detail teknis |
| 8 | `DashboardEmbed.tsx` memanggil `setPesan` di dalam updater `setStatus` | Praktik buruk di React Strict Mode | Dipisah menjadi dua pembaruan; ditambah prop `modeSinyal` |

## Bukti uji
| Rangkaian | Hasil | Catatan |
|---|---|---|
| `test_logic.py` (logika + auth) | 38 dari 38 lolos | mandiri; termasuk seluruh berkas `uji_data/`, sel kosong, HPP parsial, kelas jarak kosong |
| `test_app_stub.py` (alur `app.py` pada stub) | 52 dari 52 lolos | mandiri; filter, unggah, auth, tata letak datar, sinyal, sel kosong, HPP parsial, seluruh `uji_data/` |
| `verifikasi_harapan.py` (angka layar vs harapan independen dari CSV mentah) | 9 dari 9 kombinasi cocok | 6 indikator tiap kombinasi |
| `uji_browser` (komponen embed, Chromium) | 10 dari 10 lolos | terhadap dasbor palsu |
| `order_log_bersih.csv` melalui validasi | lolos: 3.000 order, tanpa peringatan | sama dengan `order_contoh.csv` |

## Yang belum terverifikasi (wajib dijalankan manusia)
1. `streamlit run app.py` pada Streamlit asli, klik semua filter. Skrip bantu: `python dashboard/uji_apptest_streamlit_asli.py` (**belum pernah dijalankan**).
2. Deploy ke Community Cloud dan Secrets terbaca; apakah versi yang terpasang sesuai pin.
3. Jalur `st.html(unsafe_allow_javascript=True)` untuk sinyal (sumber saling bertentangan tentang pengganti `components.html`).
4. Pembingkaian oleh admin-web diizinkan Cloud; perilaku hibernasi nyata.

## Menjalankan
```bash
pip install -r requirements.txt
streamlit run app.py          # dari folder yang berisi app.py; berkas data boleh di data/ atau sejajar
```
Catatan: berkas `.pyc` (cpython-312) yang Anda unggah menunjukkan kode pernah diimpor di Python 3.12, tetapi itu bukan bukti aplikasi pernah dijalankan di Streamlit.


## Pembaruan v3: audit teknis lanjutan
| No | Masalah | Dampak | Perbaikan |
|---|---|---|---|
| 9 | `cabang_id` kosong: di pandas 3.x tetap NaN di tengah kolom teks, sehingga `sorted(o["cabang_id"].unique())` di `app.py` melempar `TypeError`; di pandas 2.x menjadi teks `NAN` di dropdown | **Seluruh dasbor gagal dimuat** akibat satu sel kosong | Kosong dikelompokkan `(TANPA CABANG)` + peringatan; penanda kosong `nan/none/null/-` ikut dikenali |
| 10 | `status_order` kosong dihitung `berhasil` dengan pesan menyesatkan ("label tidak baku") | % Order gagal bias (3,1% vs 3,4% pada uji) | `tidak_diketahui`, dikeluarkan dari % gagal, peringatan dan keterangan di bawah kartu |
| 11 | Margin `None` bila ada satu pun HPP kosong; **margin per SKU salah diam-diam** (HPP kosong dihitung 0; muncul 65%) | Margin menyesatkan | Margin dari baris HPP valid + cakupan omzet; margin per SKU diperbaiki |
| 12 | Kelas jarak tanpa order menjadi NaN (dan `order` bertipe float) | Tabel/grafik menampilkan NaN | `fillna(0)`, `order` integer |
| 13 | `order_id`, `sku_id`, `kategori`, `sku_nama` kosong mengalami cacat serupa (di luar daftar awal) | `nan` muncul di dropdown Kategori; id kosong dianggap saling duplikat | Ditangani dengan pembantu yang sama |
| 14 | `test_logic.py`/`test_app_stub.py` tidak ada di zip v2 padahal disebut README | Perintah uji tidak bisa dijalankan | Dibuat ulang mandiri dan disertakan |

**Bukti bahwa uji baru bermakna:** dijalankan terhadap kode v2 (sebelum perbaikan), **7 uji logika dan 11 skenario aplikasi gagal**; terhadap kode baru semuanya lolos.
