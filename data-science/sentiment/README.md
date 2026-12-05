# Dataset Ulasan & Sentimen — 2M Sembako (PP7)

> Tim **A26-CS213** · Capstone **Asah 2026 led by Dicoding supported by GoTo**

## 1. Tujuan & Kontrak Integrasi

Dataset ulasan pelanggan 2M Sembako ini dipakai untuk **melatih dan mengevaluasi model klasifikasi sentimen** pada:

* endpoint `POST /v1/sentiment` (layanan `ml-api`), dan
* ringkasan sentimen yang ditampilkan di `admin-web`.

> **Transparansi data:** seluruh ulasan adalah **data sintetis/simulasi buatan tim** (`sumber_data = data_ulasan`) karena produk belum diluncurkan ke operasional toko nyata. Metrik model dari data ini adalah **hasil pengujian internal**, bukan performa lapangan. Tidak ada PII pelanggan di dalam dataset.

---

## 2. Daftar Berkas & Alur Penyelarasan Label

| Berkas | Keterangan |
|---|---|
| `dataset_ulasan_mentah.csv` | **250 baris** awal dari **7 cabang**: Pekayon, Kecapi, Villa Nusa Indah, Jatibening, Jonggol, Tambun, Jatibening Baru. |
| `align_ulasan.py` | Skrip penyelarasan rating (skala 1–5) dengan label sentimen. |
| `ulasan_alignment_changelog.csv` | Catatan audit: baris mana yang diselaraskan dan apa yang berubah. |
| `dataset_ulasan_clean.csv` | Dataset bersih, **250 baris, 3 kelas** (`positif`, `netral`, `negatif`). |
| `dataset_ulasan_clean_biner.csv` | Dataset khusus klasifikasi **biner** (`positif` vs `negatif`); baris `netral` dipisahkan. |
| `ulasan_polaritas_manual.csv` | Berkas polaritas manual. |
| `Kamus Data — Dataset Ulasan Dummy PP7 (2M Sembako).docx` | Kamus data lengkap dataset. |

### Aturan Penyelarasan Rating → Sentimen

`align_ulasan.py` memastikan label konsisten dengan rating:

| Rating | Sentimen |
|---|---|
| `rating >= 4` | `positif` |
| `rating == 3` | `netral` |
| `rating <= 2` | `negatif` |

Setiap perubahan dicatat di `ulasan_alignment_changelog.csv` agar dapat diaudit.

**Alur singkat:**

```
dataset_ulasan_mentah.csv
        │  align_ulasan.py  (aturan rating → sentimen)
        ▼
dataset_ulasan_clean.csv  (3 kelas)  ──►  dataset_ulasan_clean_biner.csv  (positif vs negatif)
        │
        └── log perubahan: ulasan_alignment_changelog.csv
```

---

## 3. Skema Kolom

| Kolom | Deskripsi |
|---|---|
| `ulasan_id` | Pengenal unik ulasan |
| `cabang` | Cabang 2M Sembako yang diulas (salah satu dari 7 cabang) |
| `teks_ulasan` | Teks ulasan Bahasa Indonesia |
| `rating` | Skor 1–5 |
| `sentimen` | Label: `positif` / `netral` / `negatif` |
| `sumber_data` | Bernilai `data_ulasan` |

Deskripsi rinci tiap kolom ada di berkas `.docx` kamus data.

---

## 4. Panduan Split 70/30

Dataset ini belum membawa kolom `split`, jadi pembagian dilakukan oleh pengguna. Rekomendasi:

* Gunakan ***stratified split* 70/30** berdasarkan kolom `sentimen`, dengan `random_state` tetap agar dapat direproduksi (≈175 data latih dan ≈75 data uji untuk 250 baris).
* **Cegah kebocoran teks:** pastikan tidak ada `teks_ulasan` yang identik atau hampir identik di kedua split. Hapus atau kelompokkan duplikat sebelum membagi.
* Bekukan `test` (simpan daftar `ulasan_id`) dan jangan dipakai untuk memilih fitur atau *hyperparameter*; gunakan validasi silang pada data latih untuk itu.
* Untuk model biner, bagi `dataset_ulasan_clean_biner.csv` secara terpisah dengan cara yang sama.

Contoh minimal:

```python
import pandas as pd
from sklearn.model_selection import train_test_split

df = pd.read_csv("dataset_ulasan_clean.csv")
df = df.drop_duplicates(subset="teks_ulasan")      # cegah kebocoran teks identik
train, test = train_test_split(
    df, test_size=0.30, stratify=df["sentimen"], random_state=42
)
```

---

## 5. Pustaka yang Digunakan

`pandas`, `numpy`, `scikit-learn`, `openpyxl`.

```bash
pip install pandas numpy scikit-learn openpyxl
```

---

## 6. Keterbatasan Data

* **Simulasi buatan tim:** gaya bahasa dan distribusi sentimen belum mencerminkan ulasan pelanggan nyata (slang, singkatan, emoji, sarkasme).
* **Ukuran kecil** (250 baris) sehingga metrik evaluasi punya ketidakpastian tinggi.
* **Label turunan rating:** sentimen diselaraskan dari rating, sehingga sebagian ulasan bisa tidak sesuai dengan nada teksnya. Berkas `ulasan_polaritas_manual.csv` membantu pengecekan.
* **Kelas `netral`** cenderung sulit dipisahkan, karena itu tersedia versi biner.
* **Tindak lanjut:** evaluasi ulang dengan ulasan asli setelah platform beroperasi, dengan anonimisasi.