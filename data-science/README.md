# 2M Sembako Online Shopping — Data Science

> **Capstone Project Asah 2026 led by Dicoding supported by GoTo**
> **Tim A26-CS213** · UMKM mitra: **2M Sembako** (7 cabang ritel & grosir sembako)

Repositori: <https://github.com/Naufal-Muyassar/2m-online-shopping>

---

## 1. Ringkasan Proyek

Platform *Online Shopping* 2M Sembako dibangun lintas learning path (Data Science, Next-Gen AI, AI Full-Stack). **Data Science** mengerjakan empat hal:

1. **Kelayakan bisnis kurir mandiri**: apakah tarif ongkir dan upah kurir saat ini masih layak? (analisis *unit economics* Q1–Q5).
2. **Dataset NLP untuk chatbot dan sentimen**: dataset *intent* (PP4) dan ulasan pelanggan (PP7) untuk layanan `ml-api`.
3. **Dasbor analitik admin**: aplikasi Streamlit dan komponen *embed* React untuk `admin-web`.
4. **Model prediksi waktu tiba (ETA)**: model regresi (PP6) yang di-*serving* lewat `POST /v1/eta`.

### Pernyataan Transparansi Data (Wajib Dibaca)

> Seluruh dataset transaksi, *intent*, dan ulasan dalam repositori ini adalah **data sintetis/simulasi buatan tim**. Produk belum diluncurkan ke operasional toko nyata. Penanda di data: `sumber_data = SINTETIS_SIMULASI`, `SINTETIS_DS_2M`, atau `data_ulasan`.
>
> **Temuan analisis dan metrik evaluasi model adalah hasil pengujian internal berbasis asumsi/simulator.** Hasil ini **belum dapat diklaim sebagai performa operasional lapangan** sebelum dikalibrasi ulang dengan log asli PWA Kurir.

### Pernyataan Keamanan

Repositori ini **tidak memuat** nilai `DASH_JWT_SECRET`, API key, password, maupun data pribadi (PII) pelanggan. Kredensial wajib diatur lewat *environment variable* di lingkungan masing-masing dan tidak boleh di-*commit*.

---

## 2. Anggota Tim

| Learning Path | Nama | ID | Peran |
|---|---|---|---|
| Data Science | Ida Masruroh | `DS466B6X0774` | Anggota |
| Data Science | Dian Anggun Sari | `DS452B6X0447` | Anggota |
| Next-Gen AI | Mohammad Hafizh Ayatillah | `AE452B6Y1029` | Ketua |
| Next-Gen AI | Naufal Muyassar | `AE452B6Y1351` | Anggota |
| AI Full-Stack | Alga Firmansyah | `FS452B6Y0141` | Anggota |
| AI Full-Stack | Zoelkiflie Ahmadhani | `FS452B6Y1838` | Anggota |

---

## 3. Peta Struktur Direktori & Tautan Referensi

```text
data-science/
├── README.md                     ← (dokumen ini)
├── dashboard/                    → dasbor Streamlit + komponen embed React
├── wrangling_dan_analisis/       → wrangling, QA, unit economics Q1–Q5, kamus data
├── intent/                       → dataset intent chatbot (PP4), versi kerja DS
├── sentiment/                    → dataset ulasan + label sentimen (PP7)
├── eta_pp6/                      → model regresi ETA + modul inferensi (PP6)
├── datasets/                     → dataset yang dipakai ml-api (intent_v1.csv), lihat data_dictionary.md
├── scripts/                      → skrip pembangun dataset ml-api (build_intent_v1.py)
└── data_dictionary.md            → kontrak dataset bersama AE dan DS
```

Folder `dashboard/`, `wrangling_dan_analisis/`, `intent/`, `sentiment/`, dan `eta_pp6/` disalin apa adanya dari paket DS di Google Drive (5 Des 2026). Dokumen di dalamnya menulis perintah seperti `python dashboard/test_logic.py`; jalankan perintah itu dari folder `data-science/`. Dataset yang benar-benar dipakai model intent ml-api adalah `datasets/intent_v1.csv`; `intent/train_intent.py` dan `intent/intent_model_v0.joblib` adalah model v0 lama yang sudah digantikan `services/ml-api/app/train.py`.

| Folder | Fungsi | README | Google Drive |
|---|---|---|---|
| `dashboard/` | Aplikasi dasbor interaktif **Streamlit (v3)** dan komponen *embed* React (`DashboardEmbed.tsx`) untuk `admin-web`. | [`dashboard/README.md`](dashboard/README.md) | [`dashboard_v2`](https://drive.google.com/drive/folders/1P-1BylwHRwDL_te8Pt-euPDq9f0uN6tu) |
| `wrangling_dan_analisis/` | Pipeline *wrangling*, QA otomatis (`s05_cek_akurasi.py`), analisis *unit economics* (Q1–Q5), dan kamus data lintas-LP. | [`README.md`](wrangling_dan_analisis/README.md) | [`DataStash`](https://drive.google.com/drive/folders/1HuYHvH5mal2r8WsEJAuyAS74B1VyyMd1) |
| `intent/` | Dataset klasifikasi *intent* chatbot (PP4) untuk endpoint `POST /v1/intent`. | [`README.md`](intent/README.md) | [`Data_Intent`](https://drive.google.com/drive/folders/1-IkZoYoA4MzPnAhuTa2wONIu5q6ES4G5) |
| `sentiment/` | Dataset ulasan pelanggan berlabel sentimen (PP7) untuk endpoint `POST /v1/sentiment`. | [`README.md`](sentiment/README.md) | [`Dataset_ulasan`](https://drive.google.com/drive/folders/1rl0PjJ4xmdFkU4XGoONQMzsZs9pAy1G2) |
| `eta_pp6/` | Eksperimen model regresi, artefak model terbaik, dan modul inferensi ETA (PP6) untuk endpoint `POST /v1/eta`. | [`README.md`](eta_pp6/README.md) | [`eta_pp6_hasil_final`](https://drive.google.com/drive/folders/1Af4MSv_CQvgwAwma2iVwD7n1uLIAOstI) |

**Tautan Google Drive umum:**

* Paket terstruktur siap repo (`Data Science`): <https://drive.google.com/drive/folders/16JAE5QSa_wI6rtsULP4ZjjRnbO60q2ph>
* Arsip utama (`DataStash`): <https://drive.google.com/drive/folders/1HuYHvH5mal2r8WsEJAuyAS74B1VyyMd1>

---

## 4. Ringkasan Hasil Utama & Status Acceptance Criteria

> Semua angka di bawah berasal dari **data sintetis/simulasi** dan merupakan **hasil pengujian internal**, bukan performa lapangan.

### 4.1 Analisis Bisnis (Q1–Q5)

| Temuan | Hasil |
|---|---|
| Titik impas ongkir | Pada jarak **2,25 km** |
| Rata-rata kantong 2M | **−Rp1.022 per order** |
| Proporsi order rugi pada skema upah saat ini | **60%** |
| Penghasilan bersih kurir | Baru mencapai **30,4%** dari UMK Kab. Bekasi 2026 (Rp5.938.885) |
| Rekomendasi | Pilot tarif bertingkat + simulasi *batching* |

### 4.2 QA Pipeline

| Item | Hasil |
|---|---|
| Baris mentah → order bersih | 3.060 → **3.000** order bersih |
| `s05_cek_akurasi.py` | **28 PASS, 0 FAIL** |
| Selisih maksimum Python vs Excel | `1,8e-12` |

### 4.3 Dataset & Model

| Komponen | Hasil |
|---|---|
| Dataset *intent* (PP4) | **270 baris**, 6 kelas seimbang @45, split beku 189/81, **0 kebocoran** |
| Dataset ulasan (PP7) | **250 baris** |
| Model ETA (PP6) | **Ridge (`alpha=100`)**, **MAE 2,905 menit** pada *test* beku (turun 52% dari baseline 6,046 menit) |

### 4.4 Dasbor Streamlit

6 indikator KPI, 4 filter, unggah CSV, dan JWT RBAC. Hasil pengujian:

| Jenis uji | Hasil |
|---|---|
| Uji logika | **38/38** lulus |
| Uji stub | **52/52** lulus |
| Kombinasi filter | **9/9** lulus |
| Uji browser Chromium | **10/10** lulus |

---

## 5. Panduan Cepat Menjalankan Setiap Modul (Quickstart)

Prasyarat: Python 3.10+ (disarankan memakai *virtual environment*).

```bash
# 0. Clone repositori dan siapkan lingkungan (semua perintah di bawah dari folder data-science/)
git clone https://github.com/Naufal-Muyassar/2m-online-shopping.git
cd 2m-online-shopping/data-science
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install pandas numpy scikit-learn openpyxl matplotlib streamlit PyJWT joblib
```

### 5.1 Wrangling & QA otomatis

```bash
cd wrangling_dan_analisis
python -m src.s05_cek_akurasi        # ekspektasi: 28 PASS, 0 FAIL
python run_all.py                    # seluruh pipeline dari nol (gathering → analisis → cek akurasi)
cd ..
```

Urutan skrip lain dan lokasi data ada di [README modul ini](wrangling_dan_analisis/README.md).

### 5.2 Dasbor Streamlit

```bash
pip install -r dashboard/requirements.txt
# Atur kunci JWT lewat environment variable (JANGAN ditulis di kode / di-commit). Tanpa kunci = MODE DEMO.
export DASH_JWT_SECRET="<isi-sendiri-secara-lokal>"      # Windows PowerShell: $env:DASH_JWT_SECRET="..."
streamlit run dashboard/app.py
python dashboard/test_logic.py       # uji logika
python dashboard/test_app_stub.py    # uji alur app.py dengan Streamlit tiruan
```

Di Streamlit Community Cloud, *main file path* = `data-science/dashboard/app.py`.

### 5.3 Uji inferensi ETA

```bash
cd eta_pp6
python uji_eta_inferensi.py          # 21 kasus uji (positif & negatif, termasuk HTTP 422)
```

---

## 6. Sumber Data & Pustaka

### 6.1 Sumber Data

| Sumber | Keterangan | Penanda |
|---|---|---|
| Data transaksi simulasi tim | 3.000 order bersih untuk analisis dan model ETA | `SINTETIS_SIMULASI` |
| Dataset *intent* | 270 kalimat buatan tim | `SINTETIS_DS_2M` |
| Dataset ulasan | 250 ulasan buatan tim di 7 cabang | `data_ulasan` |
| Parameter `Draft_DS_Kurir_v2.xlsx` | Asumsi parameter biaya dan upah kurir | Parameter asumsi |
| UMK Kab. Bekasi 2026 | Referensi publik pembanding penghasilan kurir | Referensi publik |
| Harga Pertalite Pertamina (Nov 2026) | Referensi publik biaya BBM | Referensi publik |

### 6.2 Pustaka Python

| Pustaka | Kegunaan |
|---|---|
| `pandas`, `numpy` | Manipulasi dan komputasi data |
| `scikit-learn` | Pemodelan (Ridge, Random Forest, Gradient Boosting, TF-IDF + Logistic Regression), validasi, metrik |
| `openpyxl` | Baca/tulis berkas Excel |
| `matplotlib` | Visualisasi |
| `streamlit` | Aplikasi dasbor |
| `PyJWT` | Autentikasi/RBAC dasbor |
| `joblib` | Serialisasi model |

---

## 7. Batasan & Catatan Kejujuran

* Data bersifat sintetis. Pola, distribusi, dan metrik belum mewakili perilaku pelanggan atau kurir yang sebenarnya.
* Rekomendasi bisnis (tarif bertingkat, *batching*) adalah **hipotesis untuk pilot**, bukan keputusan final.
* Model ETA harus dilatih ulang dan dikalibrasi dengan log asli PWA Kurir sebelum dijadikan SLA ke pelanggan.