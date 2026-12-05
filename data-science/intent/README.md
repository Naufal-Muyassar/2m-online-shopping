# Dataset Intent Chatbot — 2M Sembako (PP4)

> Tim **A26-CS213** · Capstone **Asah 2026 led by Dicoding supported by GoTo**

## 1. Tujuan & Kontrak Integrasi

Dataset klasifikasi *intent* ini dipakai untuk melatih dan mengevaluasi *router* asisten chatbot 2M Sembako pada layanan `ml-api`:

```
POST /v1/intent
```

Model memetakan satu kalimat pelanggan (Bahasa Indonesia) ke salah satu dari **6 kelas intent**.

> **Transparansi data:** seluruh kalimat adalah **data sintetis buatan tim** (`sumber_data = SINTETIS_DS_2M`) karena produk belum diluncurkan ke operasional toko nyata. Metrik model yang dihasilkan dari data ini adalah **hasil pengujian internal** dan belum bisa diklaim sebagai performa lapangan.

---

## 2. Struktur Berkas di Folder Ini

### 2.1 Dataset Resmi Data Science (PP4)

| Berkas | Keterangan |
|---|---|
| `dataset_intent_clean_pp4.csv` | Dataset resmi dalam format CSV |
| `Dataset_Intent_2M_Sembako_PP4_v1.xlsx` | Dataset resmi dalam format Excel |

**Karakteristik dataset resmi:**

* **270 baris** kalimat Bahasa Indonesia, terbagi rata ke **6 kelas** (masing-masing **45 baris**):
  `tanya_produk`, `cek_ongkir`, `cek_pesanan`, `info_umum`, `keluhan`, `out_of_context`.
* Sudah dibagi secara *stratified*:

  | Split | Jumlah baris | Proporsi |
  |---|---|---|
  | `train` | **189** | 70% |
  | `test_beku` | **81** | 30% |

* Hasil audit: **0 duplikat internal**, **0 kebocoran kalimat antar-split**, **0 nilai kosong**.
* Label sumber: `sumber_data = SINTETIS_DS_2M`.

### 2.2 Artefak Eksperimen Baseline Model

| Berkas | Keterangan |
|---|---|
| `intent_v0_raw.csv` | Data awal eksperimen |
| `train_intent.py` | Skrip pelatihan *baseline* (TF-IDF + Logistic Regression) |
| `intent_model_v0.joblib` | Model *baseline* awal hasil pelatihan |

> **Penting:** artefak ini memakai **skema kolom awal** (`text, intent, group_id, source, split`), yang **berbeda** dari skema dataset resmi. Ini adalah *baseline* eksperimen, bukan acuan final.
>
> **Evaluasi akhir wajib menggunakan `dataset_intent_clean_pp4.csv`** dengan split `train` / `test_beku` yang sudah dibekukan. Jangan mencampur `intent_v0_raw.csv` ke evaluasi akhir.

---

## 3. Skema Kolom `dataset_intent_clean_pp4.csv`

| Kolom | Deskripsi |
|---|---|
| `intent_id` | Pengenal unik tiap baris kalimat |
| `group_id` | Pengenal kelompok kalimat (dipakai agar variasi dari satu kelompok tidak tersebar ke dua split) |
| `text` | Kalimat Bahasa Indonesia dari pelanggan |
| `intent` | Label kelas: `tanya_produk`, `cek_ongkir`, `cek_pesanan`, `info_umum`, `keluhan`, `out_of_context` |
| `sumber_data` | Asal data. Nilainya `SINTETIS_DS_2M` |
| `split` | Pembagian data: `train` atau `test_beku` |
| `catatan_validasi` | Catatan hasil audit/validasi baris |

---

## 4. Pustaka yang Digunakan

`pandas`, `numpy`, `scikit-learn`, `joblib` (serta `openpyxl` untuk berkas `.xlsx`).

```bash
pip install pandas numpy scikit-learn joblib openpyxl
```

---

## 5. Keterbatasan Data

* **Sintetis:** kalimat dibuat tim, sehingga belum mencakup ragam gaya bahasa, singkatan, salah ketik, atau campuran bahasa daerah yang muncul pada pesan pelanggan nyata.
* **Ukuran kecil:** 270 baris (45 per kelas, 81 baris uji). Metrik pada `test_beku` memiliki ketidakpastian tinggi.
* **Kelas seimbang buatan:** distribusi nyata di lapangan hampir pasti tidak seimbang.
* **Kelas `out_of_context`:** belum mewakili semua topik di luar cakupan toko.
* **Tindak lanjut:** perbarui dan evaluasi ulang dengan percakapan asli setelah chatbot beroperasi, dengan tetap menjaga anonimisasi (tanpa PII pelanggan).