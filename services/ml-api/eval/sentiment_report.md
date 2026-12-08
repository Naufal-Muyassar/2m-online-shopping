# Laporan model sentimen

Dibuat oleh `python -m app.sentiment --report`; jangan diubah dengan tangan.

- Data: `sentiment_v1.csv` (SHA-256 `6588b82711dda80a…`), 170 baris train, 73 baris `test_beku`, dua kelas
- scikit-learn 1.9.1, seed 42
- CV: 5 lipatan pada train, dikelompokkan per `group_id`
- Model terpilih: **B** (TF-IDF kata (1-2) + LinearSVC (terkalibrasi, sigmoid)), dipilih dari CV saja; selisih di bawah 0.01 dianggap seri dan kandidat yang lebih dulu menang

| Kandidat | Model | CV macro-F1 (train) | Test macro-F1 | Test akurasi |
|---|---|---|---|---|
| A | TF-IDF karakter (2-5) + Logistic Regression | 0.799 ± 0.068 | 0.808 | 0.808 |
| B | TF-IDF kata (1-2) + LinearSVC (terkalibrasi, sigmoid) | 0.822 ± 0.082 | 0.821 | 0.822 |

## A: TF-IDF karakter (2-5) + Logistic Regression

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `negatif` | 0.806 | 0.806 | 0.806 | 36 |
| `positif` | 0.811 | 0.811 | 0.811 | 37 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `negatif` | `positif` |
|---|---|---|
| `negatif` | 29 | 7 |
| `positif` | 7 | 30 |

## B: TF-IDF kata (1-2) + LinearSVC (terkalibrasi, sigmoid)

| Kelas | Presisi | Recall | F1 | Jumlah |
|---|---|---|---|---|
| `negatif` | 0.848 | 0.778 | 0.812 | 36 |
| `positif` | 0.800 | 0.865 | 0.831 | 37 |

Matriks konfusi (baris = label asli, kolom = prediksi):

| | `negatif` | `positif` |
|---|---|---|
| `negatif` | 28 | 8 |
| `positif` | 5 | 32 |

## Contoh di luar pola data

Model terpilih pada 8 kalimat buatan tangan (slang, negasi, campuran, sindiran): 4 benar. Ini contoh, bukan metrik.

| Kalimat | Seharusnya | Prediksi | Keyakinan |
|---|---|---|---|
| mantap bgt, cepet nyampe | positif | positif | 0.98 |
| parah, telurnya pecah semua | negatif | positif | 0.60 |
| kurirnya tidak lambat sama sekali | positif | positif | 0.70 |
| berasnya tidak bagus | negatif | positif | 0.50 |
| barang oke tapi kurirnya lama banget | negatif | negatif | 0.80 |
| hebat ya, pesan pagi baru datang besoknya | negatif | positif | 0.60 |
| recommended, bakal order lagi | positif | negatif | 0.78 |
| kecewa, minyaknya bocor | negatif | negatif | 0.52 |

## Keterbatasan

- **Data sintetis** buatan tim DS, bukan ulasan pelanggan; angka di atas hasil uji internal. Kalimatnya rapi dan berpola, jadi metrik test hampir pasti lebih tinggi daripada di lapangan.
- **Label diturunkan dari rating** yang lebih dulu diselaraskan dengan penilaian manual atas teks (`data-science/sentiment/align_ulasan.py`), jadi rating dan label tidak independen.
- **Kecil:** 250 ulasan, 243 setelah 7 netral dibuang. Test hanya 73 baris, sehingga satu kesalahan menggeser akurasi sekitar 1.4 poin persentase.
- **Pemilihan model rapuh:** selisih CV antar kandidat lebih kecil daripada simpangan antar lipatan.
- **Bahasa sehari-hari:** slang, negasi, dan sindiran sering salah, kadang dengan keyakinan tinggi (tabel di atas). Rating pelanggan tetap sumber utama; sentimen hanya pelengkap.
- **Biner:** model selalu menjawab positif atau negatif, juga untuk teks netral atau di luar topik. Netral ditentukan aplikasi dari rating.
