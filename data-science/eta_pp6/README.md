# Model Prediksi Estimasi Waktu Tiba (ETA) — 2M Sembako (PP6)

> Tim **A26-CS213** · Capstone **Asah 2026 led by Dicoding supported by GoTo**

## 1. Tujuan & Arsitektur Model

Model regresi untuk memprediksi estimasi waktu tiba pengiriman, dengan dua keluaran:

* `eta_menit`: estimasi waktu tiba (menit)
* `rentang_menit`: rentang estimasi

Model di-*serving* pada endpoint berikut di layanan FastAPI `ml-api`:

```
POST /v1/eta
```

**Arsitektur:** *pipeline* scikit-learn (rekayasa fitur kustom `TambahFitur` + model regresi **Ridge, `alpha=100`**) yang disimpan dengan `joblib`. Ridge dipilih karena akurasinya mendekati model berbasis pohon dan ringan untuk RAM 512 MB.

> **Transparansi data:** data latih dan uji adalah **data sintetis/simulasi buatan tim** (`SINTETIS_SIMULASI`). Seluruh metrik di bawah adalah **hasil pengujian internal berbasis simulator** dan **belum dapat diklaim sebagai performa operasional lapangan** sebelum dikalibrasi ulang dengan log asli PWA Kurir.

---

## 2. Metodologi, Split Temporal, & Hasil Evaluasi

### 2.1 Data & Split

* Sumber: `dataset_model_order.csv`, **3.000 baris** `SINTETIS_SIMULASI`.
* Pembagian **kronologis** mengikuti `manifest_split.json`:

  | Bagian | Jumlah baris |
  |---|---|
  | Data latih | **2.100** |
  | Data uji beku (`test_ids_beku.txt`) | **900** |

* Validasi silang pada data latih: `TimeSeriesSplit(n_splits=5)`.
* Integritas split diverifikasi dengan **SHA-256**.

### 2.2 Hasil Evaluasi

Rincian ada di `tabel_no15_feature_engineering.csv` dan `tabel_no16_perbandingan_model.csv`.

| Model | CV-MAE train (menit) | Test beku MAE (menit) | Test beku RMSE (menit) | Test beku R² |
|---|---|---|---|---|
| Baseline (tebak rata-rata) | – | 6,046 | 8,065 | 0,000 |
| **Ridge (`alpha=100`)** ← **terpilih** | 2,897 | **2,905** | **4,224** | **0,726** |
| Random Forest | – | 2,850 | – | – |
| Gradient Boosting | – | 2,824 | – | – |

**Interpretasi:**

* Ridge memangkas galat (MAE) sekitar **52%** dari baseline (6,046 → 2,905 menit).
* Random Forest dan Gradient Boosting hanya sedikit lebih baik di MAE, tetapi lebih berat. Ridge dipilih demi kesederhanaan dan keterbatasan RAM 512 MB.
* Tanda "–" berarti nilai tidak dicantumkan di ringkasan ini. Lihat `tabel_no16_perbandingan_model.csv`.

---

## 3. Cara Menjalankan Ulang Pelatihan (`pp6_eta_model.py`)

> **Catatan penting:** empat berkas input berada di folder **`../wrangling_dan_analisis/data/model/`**, bukan di folder ini:
>
> * `dataset_model_order.csv`
> * `manifest_split.json`
> * `test_ids_beku.txt`
> * `preprocessor.json`
>
> Sebelum menjalankan ulang, **sesuaikan variabel `DATA_DIR` di `pp6_eta_model.py`** agar menunjuk ke folder tersebut.

```bash
cd data-science/eta_pp6
pip install pandas numpy scikit-learn joblib
# 1) Ubah DATA_DIR di pp6_eta_model.py menjadi: "../wrangling_dan_analisis/data/model/"
# 2) Jalankan pelatihan
python pp6_eta_model.py
```

---

## 4. Panduan Integrasi ke `ml-api` (Untuk Tim Gen AI)

### 4.1 Berkas yang Siap Dipakai

| Berkas | Fungsi |
|---|---|
| `model_eta_terbaik.joblib` | Model terlatih (Ridge `alpha=100`) |
| `model_eta_meta.json` | Metadata model |
| `fitur_eta.py` | Mendefinisikan kelas `TambahFitur` |
| `eta_inferensi.py` | Fungsi inferensi `prediksi_eta(payload)` |
| `contoh_payload_ml_api.json` | Contoh *payload* masukan |
| `uji_eta_inferensi.py` | Uji inferensi dan *edge case* |

> **Wajib:** `fitur_eta.py` harus berada di **direktori kerja yang sama** (atau ada di `PYTHONPATH`) saat `joblib.load()` dijalankan. Tanpa itu, kelas `TambahFitur` tidak ditemukan dan pemuatan model gagal. Salin seluruh berkas di atas **bersama-sama** ke layanan `ml-api`.

### 4.2 Contoh Pemanggilan

```python
import json
from eta_inferensi import prediksi_eta

with open("contoh_payload_ml_api.json", encoding="utf-8") as f:
    payload = json.load(f)

hasil = prediksi_eta(payload)
print(hasil)   # berisi eta_menit dan rentang_menit
```

Contoh pemakaian pada handler FastAPI:

```python
from fastapi import FastAPI
from eta_inferensi import prediksi_eta

app = FastAPI()

@app.post("/v1/eta")
def eta(payload: dict):
    return prediksi_eta(payload)
```

Validasi masukan yang tidak valid mengembalikan **HTTP 422**. Sesuaikan penanganan galat di `ml-api` dengan perilaku `eta_inferensi.py`.

### 4.3 Menjalankan Uji Inferensi

```bash
cd data-science/eta_pp6
python uji_eta_inferensi.py
```

Menjalankan **21 kasus uji** (positif dan negatif), termasuk skenario **HTTP 422**.

---

## 5. Keterbatasan Model

* **Fitur `is_macet` sengaja tidak disertakan.** Fitur ini butuh sumber lalu lintas *real-time* saat pemesanan, yang belum tersedia di sistem.
* **Data sintetis:** model belajar dari data simulasi sehingga pola lalu lintas, perilaku kurir, dan kondisi lapangan belum tentu nyata.
* **Belum layak dijadikan SLA:** model **wajib dilatih ulang** menggunakan log asli PWA Kurir sebelum estimasi dijanjikan secara resmi ke pelanggan.
* **Rentang estimasi** (`rentang_menit`) adalah indikasi ketidakpastian dari data simulasi, bukan jaminan.