"""Membandingkan angka yang DITAMPILKAN app.py (pada stub Streamlit) dengan nilai harapan independen di uji_data/harapan_filter.csv.
Jalankan dari akar proyek: python dashboard/verifikasi_harapan.py   (keluar kode 1 bila ada selisih)"""
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stub_streamlit import DASH, jalankan  # noqa: E402

H = pd.read_csv(DASH / "uji_data" / "harapan_filter.csv", dtype=str).fillna("")
master = pd.read_csv(DASH / "data" / "master_sku.csv").set_index("sku_id")["sku_nama"]
PETA = {"F0": {}, "F1": dict(multis={"Cabang": ["C01"]}), "F2": dict(multis={"Cabang": ["C01", "C02"]}),
        "F3": dict(tanggal=(pd.Timestamp("2026-12-10").date(), pd.Timestamp("2026-12-16").date())), "F4": dict(multis={"Kategori": ["Beras"]}),
        "F5": dict(multis={"SKU (kosong = semua)": [f"SKU001 - {master['SKU001']}"]}),
        "F6": dict(multis={"SKU (kosong = semua)": [f"SKU004 - {master['SKU004']}", f"SKU012 - {master['SKU012']}"]}),
        "F7": dict(multis={"Cabang": ["C03"], "Kategori": ["Minuman"]}, tanggal=(pd.Timestamp("2026-12-15").date(), pd.Timestamp("2027-01-10").date())),
        "F8": dict(tanggal=(pd.Timestamp("2026-12-06").date(), pd.Timestamp("2026-12-06").date()))}
LABEL = {"Total order": "total_order", "Order gagal": "order_gagal", "ETA rata-rata": "eta_rata", "Kantong 2M / order": "kantong_2m_per_order",
         "Order rugi": "order_rugi", "Omzet barang": "omzet_barang"}
selisih = 0
for _, r in H.iterrows():
    fs, stop = jalankan(**PETA[r["kode"]])
    if r["kode"] == "F8":
        ok = any("Tidak ada data" in x for x in fs.log["info"]) and not fs.log["metric"]
        print(f"[{'COCOK' if ok else 'BEDA '}] {r['kode']}: pesan 'Tidak ada data' tampil, tanpa KPI"); selisih += not ok; continue
    tampil = dict(fs.log["metric"]); bad = []
    for lab, kol in LABEL.items():
        if tampil.get(lab) != r[kol]: bad.append(f"{lab}: layar={tampil.get(lab)} harapan={r[kol]}")
    selisih += bool(bad)
    print(f"[{'COCOK' if not bad else 'BEDA '}] {r['kode']}: {r['kombinasi'][:60]}" + ("" if not bad else "  -> " + "; ".join(bad)))
print(f"\n{len(H) - selisih} cocok, {selisih} beda dari {len(H)} kombinasi (angka layar pada STUB vs hitungan independen dari CSV mentah)")
sys.exit(1 if selisih else 0)
