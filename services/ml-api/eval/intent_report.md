# Laporan model intent

Dibuat oleh `python -m app.train --report`; jangan diubah dengan tangan.

- Data: `intent_v1.csv` (SHA-256 `45ada3d9743cdf62…`), 339 baris train, 154 baris `test_beku`
- scikit-learn 1.9.1, seed 42
- CV: 5 lipatan pada train, dikelompokkan per `group_id`
- Model terpilih: **A** (TF-IDF karakter (2-5) + Logistic Regression)

| Kandidat | Model | CV macro-F1 (train) | Test macro-F1 | Test akurasi |
|---|---|---|---|---|
| A | TF-IDF karakter (2-5) + Logistic Regression | 0.809 ± 0.024 | 0.800 | 0.799 |
| B | TF-IDF kata (1-2) + LinearSVC | 0.793 ± 0.039 | 0.767 | 0.766 |
| C | Embedding + Logistic Regression (nomic-embed-text) | 0.583 ± 0.032 | 0.617 | 0.630 |

## A: TF-IDF karakter (2-5) + Logistic Regression

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `cek_pesanan` | 0.786 | 0.846 | 0.815 | 26 |
| `di_luar_konteks` | 1.000 | 0.720 | 0.837 | 25 |
| `info_umum` | 0.536 | 0.600 | 0.566 | 25 |
| `komplain` | 0.815 | 0.846 | 0.830 | 26 |
| `tanya_ongkir` | 0.815 | 0.846 | 0.830 | 26 |
| `tanya_produk` | 0.923 | 0.923 | 0.923 | 26 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `cek_pesanan` | `di_luar_konteks` | `info_umum` | `komplain` | `tanya_ongkir` | `tanya_produk` |
|---|---|---|---|---|---|---|
| `cek_pesanan` | 22 | 0 | 1 | 2 | 0 | 1 |
| `di_luar_konteks` | 0 | 18 | 6 | 0 | 0 | 1 |
| `info_umum` | 3 | 0 | 15 | 3 | 4 | 0 |
| `komplain` | 3 | 0 | 0 | 22 | 1 | 0 |
| `tanya_ongkir` | 0 | 0 | 4 | 0 | 22 | 0 |
| `tanya_produk` | 0 | 0 | 2 | 0 | 0 | 24 |

## B: TF-IDF kata (1-2) + LinearSVC

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `cek_pesanan` | 0.667 | 0.846 | 0.746 | 26 |
| `di_luar_konteks` | 1.000 | 0.680 | 0.810 | 25 |
| `info_umum` | 0.600 | 0.600 | 0.600 | 25 |
| `komplain` | 0.826 | 0.731 | 0.776 | 26 |
| `tanya_ongkir` | 0.690 | 0.769 | 0.727 | 26 |
| `tanya_produk` | 0.926 | 0.962 | 0.943 | 26 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `cek_pesanan` | `di_luar_konteks` | `info_umum` | `komplain` | `tanya_ongkir` | `tanya_produk` |
|---|---|---|---|---|---|---|
| `cek_pesanan` | 22 | 0 | 0 | 2 | 2 | 0 |
| `di_luar_konteks` | 0 | 17 | 5 | 0 | 3 | 0 |
| `info_umum` | 5 | 0 | 15 | 0 | 3 | 2 |
| `komplain` | 6 | 0 | 0 | 19 | 1 | 0 |
| `tanya_ongkir` | 0 | 0 | 4 | 2 | 20 | 0 |
| `tanya_produk` | 0 | 0 | 1 | 0 | 0 | 25 |

## C: Embedding + Logistic Regression (nomic-embed-text)

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `cek_pesanan` | 0.657 | 0.885 | 0.754 | 26 |
| `di_luar_konteks` | 1.000 | 0.440 | 0.611 | 25 |
| `info_umum` | 0.400 | 0.320 | 0.356 | 25 |
| `komplain` | 0.552 | 0.615 | 0.582 | 26 |
| `tanya_ongkir` | 0.607 | 0.654 | 0.630 | 26 |
| `tanya_produk` | 0.710 | 0.846 | 0.772 | 26 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `cek_pesanan` | `di_luar_konteks` | `info_umum` | `komplain` | `tanya_ongkir` | `tanya_produk` |
|---|---|---|---|---|---|---|
| `cek_pesanan` | 23 | 0 | 1 | 2 | 0 | 0 |
| `di_luar_konteks` | 2 | 11 | 6 | 4 | 0 | 2 |
| `info_umum` | 3 | 0 | 8 | 3 | 8 | 3 |
| `komplain` | 6 | 0 | 2 | 16 | 1 | 1 |
| `tanya_ongkir` | 1 | 0 | 2 | 3 | 17 | 3 |
| `tanya_produk` | 0 | 0 | 1 | 1 | 2 | 22 |
