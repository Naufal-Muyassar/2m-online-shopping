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

<!-- routing-eval -->
## Evaluasi routing

Dibuat oleh `pnpm --filter api eval:routing` pada 2026-12-08; jangan diubah dengan tangan. Model `intent-v1-a-45ada3d9`, teks disamarkan seperti di runtime, ambang dari `ai-gateway/router.ts`.

**Keterbatasan: semua data di bawah sintetis.** `test_beku` berasal dari dataset DS buatan, dan golden set routing (`golden_set/routing.jsonl`) ditulis oleh Claude, di luar dataset latih, tanpa melihat prediksi model, dan belum ditinjau tim. Tidak ada pesan pelanggan asli, jadi angka ini bukan perkiraan akurasi di produksi.

### Golden set routing (78 pesan)

Akurasi **0.872** (68/78), macro-F1 **0.862**.

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `cek_pesanan` | 0.889 | 0.667 | 0.762 | 12 |
| `tanya_produk` | 0.900 | 1.000 | 0.947 | 18 |
| `tanya_ongkir` | 0.923 | 1.000 | 0.960 | 12 |
| `komplain` | 0.750 | 0.750 | 0.750 | 12 |
| `info_umum` | 1.000 | 0.833 | 0.909 | 12 |
| `di_luar_konteks` | 0.786 | 0.917 | 0.846 | 12 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `cek_pesanan` | `tanya_produk` | `tanya_ongkir` | `komplain` | `info_umum` | `di_luar_konteks` |
|---|---|---|---|---|---|---|
| `cek_pesanan` | 8 | 0 | 1 | 3 | 0 | 0 |
| `tanya_produk` | 0 | 18 | 0 | 0 | 0 | 0 |
| `tanya_ongkir` | 0 | 0 | 12 | 0 | 0 | 0 |
| `komplain` | 1 | 1 | 0 | 9 | 0 | 1 |
| `info_umum` | 0 | 0 | 0 | 0 | 10 | 2 |
| `di_luar_konteks` | 0 | 1 | 0 | 0 | 0 | 11 |

Kanal `app`: 36 dari 78 pesan ke penangan template, 34 benar (presisi 0.944); 42 ke chat.

| Penangan | Presisi (benar/terpilih) | Pesan intent ini yang sampai | Jatuh ke chat |
|---|---|---|---|
| `cek_pesanan` | 4/4 | 4/12 | 7/12 |
| `tanya_produk` | 15/16 | 15/18 | 3/18 |
| `tanya_ongkir` | 10/10 | 10/12 | 2/12 |
| `komplain` | 5/6 | 5/12 | 7/12 |

Salah penangan: `cek_pesanan` → `komplain` (1), `di_luar_konteks` → `tanya_produk` (1).

Kanal `telegram`: 10 dari 78 pesan ke penangan template, 9 benar (presisi 0.900); 68 ke chat.

| Penangan | Presisi (benar/terpilih) | Pesan intent ini yang sampai | Jatuh ke chat |
|---|---|---|---|
| `cek_pesanan` | 4/4 | 4/12 | 7/12 |
| `tanya_produk` | 0/0 | 0/18 | 18/18 |
| `tanya_ongkir` | 0/0 | 0/12 | 12/12 |
| `komplain` | 5/6 | 5/12 | 7/12 |

Salah penangan: `cek_pesanan` → `komplain` (1).

### `test_beku` (154 pesan)

Akurasi **0.799** (123/154), macro-F1 **0.800**.

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `cek_pesanan` | 0.786 | 0.846 | 0.815 | 26 |
| `tanya_produk` | 0.923 | 0.923 | 0.923 | 26 |
| `tanya_ongkir` | 0.815 | 0.846 | 0.830 | 26 |
| `komplain` | 0.815 | 0.846 | 0.830 | 26 |
| `info_umum` | 0.536 | 0.600 | 0.566 | 25 |
| `di_luar_konteks` | 1.000 | 0.720 | 0.837 | 25 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `cek_pesanan` | `tanya_produk` | `tanya_ongkir` | `komplain` | `info_umum` | `di_luar_konteks` |
|---|---|---|---|---|---|---|
| `cek_pesanan` | 22 | 1 | 0 | 2 | 1 | 0 |
| `tanya_produk` | 0 | 24 | 0 | 0 | 2 | 0 |
| `tanya_ongkir` | 0 | 0 | 22 | 0 | 4 | 0 |
| `komplain` | 3 | 0 | 1 | 22 | 0 | 0 |
| `info_umum` | 3 | 0 | 4 | 3 | 15 | 0 |
| `di_luar_konteks` | 0 | 1 | 0 | 0 | 6 | 18 |

Kanal `app`: 71 dari 154 pesan ke penangan template, 67 benar (presisi 0.944); 83 ke chat.

| Penangan | Presisi (benar/terpilih) | Pesan intent ini yang sampai | Jatuh ke chat |
|---|---|---|---|
| `cek_pesanan` | 17/20 | 17/26 | 9/26 |
| `tanya_produk` | 22/22 | 22/26 | 4/26 |
| `tanya_ongkir` | 17/17 | 17/26 | 9/26 |
| `komplain` | 11/12 | 11/26 | 12/26 |

Salah penangan: `komplain` → `cek_pesanan` (3), `info_umum` → `komplain` (1).

Kanal `telegram`: 32 dari 154 pesan ke penangan template, 28 benar (presisi 0.875); 122 ke chat.

| Penangan | Presisi (benar/terpilih) | Pesan intent ini yang sampai | Jatuh ke chat |
|---|---|---|---|
| `cek_pesanan` | 17/20 | 17/26 | 9/26 |
| `tanya_produk` | 0/0 | 0/26 | 26/26 |
| `tanya_ongkir` | 0/0 | 0/26 | 26/26 |
| `komplain` | 11/12 | 11/26 | 12/26 |

Salah penangan: `komplain` → `cek_pesanan` (3), `info_umum` → `komplain` (1).

### Catatan

Confidence `di_luar_konteks` tertinggi: Golden set routing 0.49, `test_beku` 0.50. Bandingkan dengan `DEFAULT_T_OOS` di `app/services/rag.py`: bila ambang itu lebih tinggi, penolakan berbasis intent di `/v1/chat` tidak pernah terpakai.
