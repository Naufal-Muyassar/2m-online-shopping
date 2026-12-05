#!/usr/bin/env python3
"""
align_ulasan.py  (Modul PP7 - Sentimen Ulasan)
Menyelaraskan `rating` & `sentimen` dengan isi `teks_ulasan` + aturan Kamus Data PP7:
    rating >= 4 -> positif | rating <= 2 -> negatif | rating == 3 -> netral
Polaritas tiap teks (250 teks unik) dinilai manual (tabel POLARITAS di bawah, urut alfabet
teks): PP=sangat positif, P=positif, M=netral/campuran/saran, N=negatif, NN=sangat negatif.
Rating dipertahankan bila sudah sesuai kelasnya; bila tidak, diganti: PP=5, P=4, M=3, N=2, NN=1.

Keluaran (folder yang sama dengan input):
  dataset_ulasan_mentah.csv        urutan asli (acak), rating+sentimen selaras
  dataset_ulasan_clean.csv         urut rating 5->1, ulasan_id naik; 3 kelas (positif/netral/negatif)
  dataset_ulasan_clean_biner.csv   tanpa netral (rating 3) untuk klasifikasi biner
  ulasan_alignment_changelog.csv   jejak audit perubahan (rating/sentimen lama -> baru)
"""
import sys, os
import pandas as pd

SRC = sys.argv[1] if len(sys.argv) > 1 else "dataset_ulasan_mentah.csv"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(SRC))

POLARITAS_BARIS = """
N N N N N P P P NN N
N P N N P N P N N PP
P P N N N N N N N N
N P PP PP P P PP P N P
P P P P N P P P P P
P P P PP P N P P N N
M P P P P N N N NN N
P P N P N N N N N N
N N N P P NN N N N P
PP NN N N P PP N N P P
P N P P N N N N N N
N N P N P P P PP P PP
N N PP P NN N N P N N
N P N P P N PP M M P
N PP PP N N P N P PP P
P M P M PP NN N PP P P
N P NN P N N PP NN N PP
P NN P NN M N N N N N
N N N N N P P P P N
P N P N PP P N P P NN
PP N NN PP PP PP PP PP PP PP
P P NN P P P P NN N P
N P N P P N P P N P
P N M N P P N P N P
PP N N N N N N N P N
""".strip().splitlines()
assert len(POLARITAS_BARIS) == 25 and all(len(b.split()) == 10 for b in POLARITAS_BARIS), "tiap baris harus 10 token"
POLARITAS = " ".join(POLARITAS_BARIS).split()

def sentimen_dari_rating(r):
    return "positif" if r >= 4 else ("negatif" if r <= 2 else "netral")

RATING_BARU = {"PP": 5, "P": 4, "M": 3, "N": 2, "NN": 1}
def kelas_rating(r): return "P" if r >= 4 else ("N" if r <= 2 else "M")

raw = pd.read_csv(os.path.join(OUT, SRC) if not os.path.isabs(SRC) and not os.path.exists(SRC) else SRC)
texts = sorted(raw.teks_ulasan.unique())
assert len(texts) == 250 and len(POLARITAS) == 250, f"polaritas={len(POLARITAS)} teks={len(texts)}"
# jangkar anti-geser indeks
assert texts[0].startswith("Ada barang yang kurang dan") and texts[60].startswith("Harga dan ongkir")
assert texts[232].startswith("Tarif ongkir berubah") and texts[249].startswith("Waktu tunggu terlalu lama")
pol = dict(zip(texts, POLARITAS))
pd.DataFrame({"teks_ulasan": texts, "polaritas": POLARITAS}).to_csv(
    os.path.join(OUT, "ulasan_polaritas_manual.csv"), index=False, encoding="utf-8")

def realign(df):
    df = df.copy()
    df["rating_lama"], df["sentimen_lama"] = df["rating"], df["sentimen"]
    new = []
    for t, r in zip(df.teks_ulasan, df.rating):
        p = pol[t]
        new.append(int(r) if kelas_rating(int(r)) == kelas_rating(RATING_BARU[p]) else RATING_BARU[p])
    df["rating"] = new
    df["sentimen"] = df.rating.map(sentimen_dari_rating)
    return df

COLS = ["ulasan_id", "cabang", "teks_ulasan", "rating", "sentimen", "sumber_data"]
mentah = realign(raw)

# validasi aturan kamus data
assert ((mentah.rating >= 4) == (mentah.sentimen == "positif")).all()
assert ((mentah.rating <= 2) == (mentah.sentimen == "negatif")).all()
assert ((mentah.rating == 3) == (mentah.sentimen == "netral")).all()
assert mentah[COLS].isna().sum().sum() == 0 and (mentah.sumber_data == "data_ulasan").all()
assert len(mentah) == 250 and mentah.ulasan_id.is_unique

mentah[COLS].to_csv(os.path.join(OUT, "dataset_ulasan_mentah.csv"), index=False, encoding="utf-8")
clean = mentah.sort_values(["rating", "ulasan_id"], ascending=[False, True]).reset_index(drop=True)
clean[COLS].to_csv(os.path.join(OUT, "dataset_ulasan_clean.csv"), index=False, encoding="utf-8")
clean[clean.sentimen != "netral"][COLS].to_csv(os.path.join(OUT, "dataset_ulasan_clean_biner.csv"), index=False, encoding="utf-8")
chg = mentah[(mentah.rating != mentah.rating_lama) | (mentah.sentimen != mentah.sentimen_lama)]
chg[["ulasan_id", "teks_ulasan", "rating_lama", "sentimen_lama", "rating", "sentimen"]].rename(
    columns={"rating": "rating_baru", "sentimen": "sentimen_baru"}).to_csv(
    os.path.join(OUT, "ulasan_alignment_changelog.csv"), index=False, encoding="utf-8")

print("Sentimen lama yang SALAH terhadap teks :", int((raw.sentimen != mentah.sentimen).sum()), "/ 250")
print("Baris berubah (rating/sentimen)         :", len(chg))
print("Distribusi rating baru:\n", clean.rating.value_counts().sort_index(ascending=False).to_string())
print("Distribusi sentimen baru:\n", clean.sentimen.value_counts().to_string())
print("Biner:", int((clean.sentimen != 'netral').sum()), "baris")
