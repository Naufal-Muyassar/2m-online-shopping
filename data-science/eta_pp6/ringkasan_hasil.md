# Ringkasan Hasil PP6 — Model Prediksi ETA Pengiriman (2M Sembako)

> **Sumber data: `SINTETIS_SIMULASI`** — semua angka di bawah berasal dari data simulasi, bukan transaksi asli.
> Versi model: `v1.0-sintetis` · Endpoint ml-api: `POST /v1/eta` (OpenAPI v0.1) · scikit-learn `1.9.1`

## 1. Pembagian data & validasi
- Split temporal sesuai `manifest_split.json`: **train = 2100** order (s.d. 2027-01-11 07:06:00), **test beku = 900** order (mulai 2027-01-11 07:12:00).
- Integritas diverifikasi dengan SHA-256 dataset & daftar `test_ids_beku.txt` (cocok dengan manifest).
- Preprocessor (imputasi median berat → `berat_per_item`, z-score, one-hot) di-fit **hanya pada train** di dalam `Pipeline`, lewat kelas `TambahFitur` di modul `fitur_eta.py` yang juga di-import oleh ml-api. Cek terhadap `preprocessor.json`: **cocok** (median berat train = 11.6 kg).
- Validasi silang untuk tuning dan keputusan fitur: **TimeSeriesSplit(n_splits=5), train diurutkan menurut ditugaskan_at** (expanding window). Test beku tidak dipakai untuk memilih fitur, model, maupun hyperparameter.

| Fold | n latih | n validasi | Latih s.d. | Validasi dari | Validasi s.d. |
|---|---|---|---|---|---|
| 1 | 350 | 350 | 2026-12-07 17:35:00 | 2026-12-07 17:39:00 | 2026-12-14 15:17:00 |
| 2 | 700 | 350 | 2026-12-14 15:17:00 | 2026-12-14 15:23:00 | 2026-12-21 09:52:00 |
| 3 | 1050 | 350 | 2026-12-21 09:52:00 | 2026-12-21 09:52:00 | 2026-12-28 08:48:00 |
| 4 | 1400 | 350 | 2026-12-28 08:48:00 | 2026-12-28 08:54:00 | 2027-01-04 10:30:00 |
| 5 | 1750 | 350 | 2027-01-04 10:30:00 | 2027-01-04 10:36:00 | 2027-01-11 07:06:00 |

## 2. Uji fitur waktu siklikal (`jam_sin`, `jam_cos`, `is_jam_puncak`)
`jam` linear tetap dipakai; ketiga fitur ini diuji sebagai tambahan (rumus sama dengan kamus data, dihitung di `TambahFitur` sehingga payload API cukup mengirim `jam`). Setiap model di-tuning ulang dengan dan tanpa fitur waktu, lalu dibandingkan CV-MAE terbaiknya:

| Model | CV-MAE tanpa fitur waktu | CV-MAE + jam_sin/jam_cos/is_jam_puncak | Selisih |
|---|---|---|---|
| GradientBoosting | 2.935 | 2.933 | -0.002 |
| RandomForest | 2.941 | 2.938 | -0.003 |
| Ridge | 2.907 | 2.897 | -0.010 |

Aturan keputusan (ditetapkan sebelum melihat test beku): pakai fitur waktu bila CV-MAE terbaik lintas model turun. CV-MAE terbaik turun dari 2.907 ke 2.897 menit, sehingga `jam_sin`, `jam_cos`, dan `is_jam_puncak` **dipertahankan** di pipeline final.

## 3. Tabel No. 15 — Sebelum vs sesudah feature engineering (test beku)
Model dan hyperparameter dibuat sama (default: Ridge `alpha=1`), sehingga selisih hanya berasal dari fitur. Fitur kategori (cabang, klaster motor) belum dipakai di sini.

| Model | Skenario | MAE | RMSE | R2 | dMAE_vs_sebelum | dR2_vs_sebelum |
|---|---|---|---|---|---|---|
| Ridge | Sebelum: jarak saja | 2.899 | 4.204 | 0.728 | – | – |
| Ridge | Sesudah: jarak+berat+item+jam+hari+jam siklikal/puncak (rekayasa) | 2.879 | 4.163 | 0.734 | -0.020 | 0.005 |
| GradientBoosting | Sebelum: jarak saja | 2.932 | 4.300 | 0.716 | – | – |
| GradientBoosting | Sesudah: jarak+berat+item+jam+hari+jam siklikal/puncak (rekayasa) | 2.855 | 4.200 | 0.729 | -0.076 | 0.013 |

MAE dan RMSE dalam menit; dMAE negatif = galat turun (lebih baik).

## 4. Tabel No. 16 — Perbandingan model (fitur final + kategori)

| Model | CV_MAE_train | MAE | RMSE | R2 | param_terbaik |
|---|---|---|---|---|---|
| Baseline (tebak rerata) | – | 6.046 | 8.065 | -0.000 | – |
| Ridge | 2.897 | 2.905 | 4.224 | 0.726 | {alpha: 100} |
| RandomForest | 2.938 | 2.850 | 4.168 | 0.733 | {max_depth: 8, min_samples_leaf: 10} |
| GradientBoosting | 2.933 | 2.824 | 4.155 | 0.735 | {learning_rate: 0.03, max_depth: 2, n_estimators: 150} |

- `CV_MAE_train` = rerata MAE pada fold validasi TimeSeriesSplit (dasar pemilihan model). MAE/RMSE/R2 = test beku.
- **Model terpilih: Ridge** (CV-MAE train terendah = 2.897 menit). Pada test beku: MAE 2.905 menit, RMSE 4.224, R² 0.726 — galat turun 52% dibanding baseline tebak rerata (MAE 6.046).
- Model dengan MAE test terendah adalah GradientBoosting (2.824); selisih antarmodel hanya 0.081 menit. Pilihan **tetap** mengikuti CV-MAE train agar test beku tidak ikut dipakai memilih model (menghindari kebocoran seleksi).
- **Mengapa Ridge di Tabel No. 16 (MAE 2.905) tidak lebih baik daripada di Tabel No. 15 (MAE 2.879)?** Ini **bukan** tanda bahwa fitur tambahan merusak model. Ada dua hal yang berbeda sekaligus: (a) `alpha` naik dari 1 ke 100 hasil tuning CV, dan (b) fitur kategori `cabang_id` + `klaster_motor` ikut masuk. Dekomposisinya (Ridge, fitur final):

| alpha | Kategori | CV_MAE_train | MAE | RMSE | R2 |
|---|---|---|---|---|---|
| 1 | tanpa kategori | 2.888 | 2.879 | 4.163 | 0.734 |
| 1 | + cabang & klaster | 2.910 | 2.871 | 4.157 | 0.734 |
| 1 | + klaster saja | 2.888 | 2.878 | 4.163 | 0.734 |
| 100 | tanpa kategori | 2.894 | 2.909 | 4.230 | 0.725 |
| 100 | + cabang & klaster | 2.897 | 2.905 | 4.224 | 0.726 |
| 100 | + klaster saja | 2.894 | 2.909 | 4.230 | 0.725 |

  - Efek `alpha` 100 vs 1 (keduanya tanpa kategori) pada MAE test: **+0.030** menit — inilah penyumbang utama selisih.
  - Efek menambah kategori pada `alpha` 100: **-0.004** menit di test (sedikit membaik), **+0.003** menit di CV; khusus `cabang_id`: **-0.004** menit di test.
  - Kaitannya dengan `cabang_id`: pada `alpha=1`, menambah kategori memperburuk CV-MAE sebesar **+0.022** menit. `cabang_id` (C01..C07) di data sintetis masih kode dummy tanpa variasi kecepatan wilayah yang nyata, sehingga 7 kolom one-hot-nya lebih banyak menambah noise daripada informasi. Tuning CV merespons dengan regularisasi lebih kuat (`alpha` 100), dan regularisasi itu ikut mengecilkan koefisien fitur yang berguna. Jadi selisih Tabel 15 → 16 adalah efek tidak langsung dari kategori dummy lewat `alpha`, bukan karena fitur tambahan merusak prediksi.
  - Sebagai pembanding, Ridge tanpa kategori mencapai CV-MAE 2.888 (vs 2.897 dengan kategori). Kategori **tetap dipertahankan** di pipeline agar kontrak input `POST /v1/eta` sudah siap saat master cabang asli dari IT Pusat terhubung; begitu data cabang asli tersedia, pengaruhnya perlu dievaluasi ulang.
  - Semua selisih di atas paling besar 0.030 menit (≈ 2 detik), jauh di bawah RMSE ±4.2 menit, jadi secara praktis setara.
- Catatan: ada order dengan `ditugaskan_at` sama persis; TimeSeriesSplit membagi menurut urutan baris, sehingga beberapa batas fold bisa jatuh di antara order bermenit sama. Dampaknya kecil karena order tidak saling bergantung.

## 5. Kontrak ml-api `POST /v1/eta`
Inferensi memakai `eta_inferensi.prediksi_eta()` (fungsi yang sama dipakai skrip ini untuk membuat contoh), dengan model dimuat lewat `muat_artefak()`. `fitur_eta.py` wajib ada di ml-api karena `.joblib` merujuk `fitur_eta.TambahFitur`.

| Skenario | Request | Response |
|---|---|---|
| Berat tercatat | `{"order_id": "ORD-99999", "cabang_id": "C03", "klaster_motor": "B", "jarak_rute_km": 2.75, "berat_total_kg": 7.6, "jumlah_item": 6, "jam": 9.5, "hari_minggu": 2}` | `{"order_id": "ORD-99999", "eta_menit": 14.9, "rentang_menit": [10.6, 19.1], "berat_estimasi": 0, "model_versi": "v1.0-sintetis", "sumber_data": "SINTETIS_SIMULASI"}` |
| Berat kosong | `{"order_id": "ORD-99998", "cabang_id": "C03", "klaster_motor": "B", "jarak_rute_km": 2.75, "berat_total_kg": null, "jumlah_item": 6, "jam": 9.5, "hari_minggu": 2}` | `{"order_id": "ORD-99998", "eta_menit": 15.0, "rentang_menit": [10.8, 19.2], "berat_estimasi": 1, "model_versi": "v1.0-sintetis", "sumber_data": "SINTETIS_SIMULASI"}` |

Aturan kasus tepi:
- `berat_total_kg` tidak dikirim, `null`, `""`, atau `<= 0` → dianggap kosong, diimputasi median train (11.6 kg), `berat_estimasi = 1`.
- `jam` dan/atau `hari_minggu` tidak dikirim → diturunkan dari `ditugaskan_at` (ISO 8601). Timestamp ber-zona waktu (mis. `...Z`) dikonversi ke WIB dulu; timestamp tanpa zona dianggap WIB.
- ETA dan batas bawah `rentang_menit` tidak pernah di bawah **1,0 menit**.
- Field wajib hilang, tipe tidak valid, `jarak_rute_km <= 0`, `jumlah_item < 1`, atau `jam`/`hari_minggu` di luar rentang → `PayloadTidakValid` (ml-api membalas HTTP 422). Seluruh kasus ini diuji di `uji_eta_inferensi.py`.
- `rentang_menit` = ETA ± RMSE test beku (perkiraan kasar, bukan interval prediksi terkalibrasi).
- Versi library dikunci di `requirements_ml_api.txt` (scikit-learn `1.9.1`, sama dengan `sklearn_versi` di `model_eta_meta.json`) untuk mencegah `InconsistentVersionWarning` atau perilaku unpickling yang berbeda.

## 6. Keterbatasan data `SINTETIS_SIMULASI`
1. **Bukan data lapangan.** Data dibangkitkan oleh generator simulasi; MAE/RMSE/R² di atas mengukur seberapa baik model mempelajari aturan generator, **bukan** akurasi operasional ETA kurir 2M Sembako. Model wajib dilatih ulang dan dievaluasi ulang dengan log transaksi asli sebelum dipakai untuk keputusan.
2. **Pola buatan generator.** Menurut kamus data, `jumlah_item` hanya berkorelasi dengan berat dan tidak memengaruhi waktu; pola mingguan permintaan (Senin ≈ 2× hari lain) adalah artefak pemindahan order Minggu ke Senin. Pengaruh jam sibuk dalam data ini juga buatan generator. Kontribusi fitur seperti ini tidak boleh ditafsirkan sebagai perilaku nyata.
3. **Rentang waktu pendek.** Data hanya mencakup 2026-12-01 s.d. 2027-01-25 (± 8 minggu); test beku ± 2 minggu terakhir. Musiman (Ramadan, hujan, tanggal gajian) belum terwakili.
4. **Fitur yang sengaja tidak dipakai.** `is_macet` tidak dipakai karena hanya sah bila ada sumber lalu lintas real-time saat prediksi; `kurir_id` tidak dipakai (kurir baru tanpa riwayat). Di lapangan, kemacetan kemungkinan besar penyumbang galat terbesar.
5. **Kode cabang dummy.** `cabang_id` C01..C07 masih dummy (menunggu master cabang IT Pusat); cabang baru di produksi akan di-one-hot sebagai semua nol.
6. **Berat kosong.** 181 dari 3000 order tidak punya berat dan diimputasi median train; ETA untuk order seperti ini ditandai `berat_estimasi = 1`.
