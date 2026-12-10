# Laporan tuning model intent

Dibuat oleh `python -m eval.tune_intent --report`; jangan diubah dengan tangan.

- Data: `intent_v1.csv` (SHA-256 `45ada3d9743cdf62…`), semuanya **sintetis**
- Pemilihan: GridSearchCV, 72 pengaturan, 5 lipatan per `group_id` × 3 acakan, hanya pada train
- Typo: sekitar 30% kata panjang dirusak (huruf tertukar, hilang, tombol sebelah, vokal dibuang). Data latih dan data uji memakai pembuat typo yang sama dengan seed berbeda, jadi skor typo cenderung optimistis
- `test_beku` tidak ikut memilih pengaturan

## Distribusi kelas

| Kelas | Train | `test_beku` |
|---|---|---|
| `cek_pesanan` | 58 | 26 |
| `di_luar_konteks` | 54 | 25 |
| `info_umum` | 55 | 25 |
| `komplain` | 57 | 26 |
| `tanya_ongkir` | 57 | 26 |
| `tanya_produk` | 58 | 26 |

Kelas terbesar di train hanya 1.07 kali kelas terkecil.

## Pengaruh tiap perubahan (validasi silang pada train)

Selisih dihitung per lipatan terhadap model yang dipakai sekarang.

| Pengaturan | Macro-F1 | Selisih | Lipatan yang naik | Macro-F1 teks typo | Selisih |
|---|---|---|---|---|---|
| Model sekarang | 0.806 ± 0.036 | +0.000 | 0/15 | 0.775 | +0.000 |
| `class_weight=balanced` saja | 0.804 ± 0.043 | -0.002 | 5/15 | 0.771 | -0.004 |
| Augmentasi typo saja | 0.807 ± 0.035 | +0.000 | 7/15 | 0.784 | +0.009 |
| C terbaik saja | 0.814 ± 0.047 | +0.008 | 10/15 | 0.771 | -0.004 |
| Fitur kata saja | 0.813 ± 0.037 | +0.007 | 9/15 | 0.785 | +0.010 |
| **Terbaik dari grid** | 0.822 ± 0.037 | +0.015 | 11/15 | 0.785 | +0.010 |

- Model sekarang: karakter 2-5, C=1, class_weight=tidak, salinan typo=0
- Terbaik: karakter 2-4 + kata 1-2, C=10, class_weight=balanced, salinan typo=0

## Sebelum dan sesudah di `test_beku`

| Metrik | Sebelum | Sesudah | Selisih |
|---|---|---|---|
| Macro-F1 | 0.800 | 0.828 | +0.027 |
| Akurasi | 0.799 | 0.825 | +0.026 |
| Macro-F1 teks typo | 0.784 | 0.779 | -0.005 |
| F1 `cek_pesanan` | 0.815 | 0.873 | +0.058 |
| F1 `di_luar_konteks` | 0.837 | 0.837 | +0.000 |
| F1 `info_umum` | 0.566 | 0.643 | +0.077 |
| F1 `komplain` | 0.830 | 0.830 | +0.000 |
| F1 `tanya_ongkir` | 0.830 | 0.824 | -0.007 |
| F1 `tanya_produk` | 0.923 | 0.960 | +0.037 |

Dari 154 pesan, 7 yang tadinya salah menjadi benar dan 3 yang tadinya benar menjadi salah.
