"""Membuat PAKET UJI untuk Berita Acara No. 18: (1) nilai harapan tiap kombinasi filter, dihitung LANGSUNG dari CSV mentah
(tanpa memakai logic.py/app.py, supaya independen), dan (2) berkas CSV cacat untuk uji unggah.
Keluaran: dashboard/uji_data/ (harapan_filter.csv, berkas uji_*.csv). Jalankan: python dashboard/buat_paket_uji.py (dari folder yang berisi dashboard/)."""
from pathlib import Path

import numpy as np
import pandas as pd

AKAR = Path(__file__).resolve().parents[1]
DASH = Path(__file__).resolve().parent
OUT = DASH / "uji_data"; OUT.mkdir(exist_ok=True)
BIAYA_CABANG = 10000 / 15

log = pd.read_csv(DASH / "data" / "order_contoh.csv", parse_dates=["ditugaskan_at", "tiba_at"])      # MANDIRI: hanya memakai isi folder dashboard/
item = pd.read_csv(DASH / "data" / "item_contoh.csv")
master = pd.read_csv(DASH / "data" / "master_sku.csv")
log["tanggal"] = log["ditugaskan_at"].dt.normalize()
log["eta"] = (log["tiba_at"] - log["ditugaskan_at"]).dt.total_seconds() / 60
log["kantong"] = log["ongkir_diterima_rp"] - log["bayar_kurir_rp"] - BIAYA_CABANG
log["gagal"] = (log["status_order"] == "gagal_pelanggan_tidak_ada").astype(int)
item["omzet"] = item["qty"] * item["harga_satuan_rp"]


def angka(x, d=0, satuan=""):               # sama dengan format tampilan di app.py
    return "-" if x is None or pd.isna(x) else f"{x:,.{d}f}".replace(",", "X").replace(".", ",").replace("X", ".") + satuan


def rp(x):
    return "-" if x is None or pd.isna(x) else ("-" if x < 0 else "") + "Rp" + f"{abs(x):,.0f}".replace(",", ".")


KASUS = [
    ("F0", "Tanpa filter (default)", dict()),
    ("F1", "Cabang C01", dict(cabang=["C01"])),
    ("F2", "Cabang C01 + C02", dict(cabang=["C01", "C02"])),
    ("F3", "Periode 10-16 Des 2026", dict(periode=("2026-12-10", "2026-12-16"))),
    ("F4", "Kategori Beras", dict(kategori=["Beras"])),
    ("F5", "SKU001 (Beras medium 5 kg)", dict(sku=["SKU001"])),
    ("F6", "SKU004 + SKU012", dict(sku=["SKU004", "SKU012"])),
    ("F7", "Cabang C03 + periode 15 Des 2026 - 10 Jan 2027 + kategori Minuman", dict(cabang=["C03"], periode=("2026-12-15", "2027-01-10"), kategori=["Minuman"])),
    ("F8", "Periode 6 Des 2026 saja (hari Minggu, tidak ada order)", dict(periode=("2026-12-06", "2026-12-06"))),
]


def hitung(f):
    o = log
    if "cabang" in f: o = o[o["cabang_id"].isin(f["cabang"])]
    if "periode" in f: o = o[o["tanggal"].between(pd.Timestamp(f["periode"][0]), pd.Timestamp(f["periode"][1]))]
    skus = None
    if "sku" in f: skus = f["sku"]
    elif "kategori" in f: skus = master.loc[master["kategori"].isin(f["kategori"]), "sku_id"].tolist()
    i = item
    if skus is not None:
        o = o[o["order_id"].isin(set(item.loc[item["sku_id"].isin(skus), "order_id"]))]
        i = item[item["order_id"].isin(set(o["order_id"])) & item["sku_id"].isin(skus)]
    else:
        i = item[item["order_id"].isin(set(o["order_id"]))]
    if len(o) == 0:
        return dict(total_order="0", order_gagal="", eta_rata="", kantong_2m_per_order="", order_rugi="", omzet_barang="", sku_teratas="", baris_tabel_cabang=0,
                    jumlah_order_tren=0, kelas_jarak="", catatan="Layar harus menampilkan: 'Tidak ada data untuk kombinasi filter ini.' (tanpa KPI/grafik)")
    top = i.groupby(["sku_id", "sku_nama"])["omzet"].sum().sort_values(ascending=False)
    kj = pd.cut(o["jarak_rute_km"], [0, 2, 4, np.inf], labels=["0-2 km", "2-4 km", ">4 km"]).value_counts().reindex(["0-2 km", "2-4 km", ">4 km"]).fillna(0).astype(int)
    return dict(total_order=angka(len(o)), order_gagal=angka(o["gagal"].mean() * 100, 1, "%"), eta_rata=angka(o["eta"].mean(), 1, " mnt"),
                kantong_2m_per_order=rp(o["kantong"].mean()), order_rugi=angka((o["kantong"] < 0).mean() * 100, 1, "%"), omzet_barang=rp(i["omzet"].sum()),
                sku_teratas=f"{top.index[0][0]} - {top.index[0][1]} ({rp(top.iloc[0])})", baris_tabel_cabang=int(o["cabang_id"].nunique()),
                jumlah_order_tren=len(o), kelas_jarak=" / ".join(f"{k}: {v}" for k, v in kj.items()), catatan="")


baris = []
for kode, nama, f in KASUS:
    baris.append(dict(kode=kode, kombinasi=nama, **hitung(f)))
H = pd.DataFrame(baris); H.to_csv(OUT / "harapan_filter.csv", index=False)

# ---------------- berkas CSV cacat untuk uji unggah
o = pd.read_csv(DASH / "data" / "order_contoh.csv")
it = pd.read_csv(DASH / "data" / "item_contoh.csv")
o.head(50).drop(columns=["status_order", "jarak_rute_km"]).to_csv(OUT / "uji_kolom_hilang.csv", index=False)
a = o.head(50).copy(); a["jarak_rute_km"] = a["jarak_rute_km"].astype(object); a.loc[a.index[:20], "jarak_rute_km"] = "dekat"; a.to_csv(OUT / "uji_tipe_keliru_jarak_ditolak.csv", index=False)
a = o.head(50).copy(); a["ditugaskan_at"] = pd.to_datetime(a["ditugaskan_at"]).dt.strftime("%d/%m/%Y %H:%M"); a.to_csv(OUT / "uji_format_tanggal_salah_ditolak.csv", index=False)
a = o.head(100).copy(); a["jarak_rute_km"] = a["jarak_rute_km"].astype(object); a.loc[a.index[:5], "jarak_rute_km"] = "dekat"; a.to_csv(OUT / "uji_tipe_keliru_5persen_diterima.csv", index=False)
(OUT / "uji_file_kosong.csv").write_bytes(b"")
o.head(0).to_csv(OUT / "uji_hanya_header.csv", index=False)
(OUT / "uji_bukan_csv.csv").write_text("ini hanya sebaris teks biasa, bukan data tabel\n", encoding="utf-8")
b = it.head(200).copy(); b["qty"] = b["qty"].astype(object); b.loc[b.index[:30], "qty"] = "banyak"; b.to_csv(OUT / "uji_item_qty_teks_ditolak.csv", index=False)
it.head(200).to_csv(OUT / "uji_item_valid_pasangan_order_200.csv", index=False)
print(H[["kode", "kombinasi", "total_order", "order_gagal", "eta_rata", "kantong_2m_per_order", "order_rugi", "omzet_barang"]].to_string(index=False))
print("berkas uji:", sorted(p.name for p in OUT.iterdir()))
