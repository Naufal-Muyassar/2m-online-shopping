"""Uji otomatis app.py pada STREAMLIT ASLI memakai streamlit.testing.v1.AppTest (tanpa browser).
STATUS: BELUM PERNAH DIJALANKAN oleh pembuat (Streamlit tidak terpasang di lingkungan pembuat). Jalankan di mesin yang sudah
`pip install -r dashboard/requirements.txt`:   python dashboard/uji_apptest_streamlit_asli.py
Mencocokkan angka layar F0-F8 dengan harapan independen (uji_data/harapan_filter.csv) dan menguji autentikasi.
CATATAN: unggah CSV TIDAK dicakup skrip ini (dukungan FileUploader di AppTest bergantung versi); uji unggah dilakukan manual (Berita Acara skenario 2).
Bila ada pemeriksaan GAGAL karena API AppTest berbeda antar versi, periksa pesannya: itu belum tentu bug aplikasi."""
import os
import sys
from pathlib import Path

import pandas as pd
from streamlit.testing.v1 import AppTest

DASH = Path(__file__).resolve().parent
sys.path.insert(0, str(DASH))
APP = str(DASH / "app.py")
H = pd.read_csv(DASH / "uji_data" / "harapan_filter.csv", dtype=str).fillna("")
master = pd.read_csv(DASH / "data" / "master_sku.csv").set_index("sku_id")["sku_nama"]
LABEL = {"Total order": "total_order", "Order gagal": "order_gagal", "ETA rata-rata": "eta_rata", "Kantong 2M / order": "kantong_2m_per_order",
         "Order rugi": "order_rugi", "Omzet barang": "omzet_barang"}
D = lambda s: pd.Timestamp(s).date()  # noqa: E731
FILTER = {"F0": {}, "F1": {"Cabang": ["C01"]}, "F2": {"Cabang": ["C01", "C02"]}, "F3": {"Periode": (D("2026-12-10"), D("2026-12-16"))},
          "F4": {"Kategori": ["Beras"]}, "F5": {"SKU (kosong = semua)": [f"SKU001 - {master['SKU001']}"]},
          "F6": {"SKU (kosong = semua)": [f"SKU004 - {master['SKU004']}", f"SKU012 - {master['SKU012']}"]},
          "F7": {"Cabang": ["C03"], "Kategori": ["Minuman"], "Periode": (D("2026-12-15"), D("2027-01-10"))}, "F8": {"Periode": (D("2026-12-06"), D("2026-12-06"))}}
HASIL = []


def cek(nama, fn):
    try:
        ok, info = fn()
    except Exception as e:  # noqa: BLE001
        ok, info = False, f"{type(e).__name__}: {e}"
    HASIL.append((nama, ok, "" if ok else info)); print(f"[{'LOLOS' if ok else 'GAGAL'}] {nama}" + ("" if ok else f"  -> {info}"))


def widget(at, tipe, label):
    for w in getattr(at.sidebar, tipe):
        if w.label == label:
            return w
    raise LookupError(f"widget {tipe} '{label}' tidak ditemukan di sidebar")


def jalankan_filter(kode):
    at = AppTest.from_file(APP, default_timeout=90).run()
    for label, nilai in FILTER[kode].items():
        w = widget(at, "date_input" if label == "Periode" else "multiselect", label)
        w.set_value(nilai); at = at.run()
    return at


cek("F-awal: aplikasi berjalan tanpa exception", lambda: ((lambda at: (not at.exception, [e.value for e in at.exception]))(AppTest.from_file(APP, default_timeout=90).run())))
cek("F-awal: 6 indikator tampil", lambda: ((lambda at: (len(at.metric) >= 6, [m.label for m in at.metric]))(AppTest.from_file(APP, default_timeout=90).run())))
for _, r in H.iterrows():
    def uji(r=r):
        at = jalankan_filter(r["kode"])
        if at.exception: return False, [e.value for e in at.exception]
        if r["kode"] == "F8":
            return (any("Tidak ada data" in i.value for i in at.info) and len(at.metric) == 0), [i.value for i in at.info]
        tampil = {m.label: m.value for m in at.metric}
        beda = [f"{l}: layar={tampil.get(l)} harapan={r[k]}" for l, k in LABEL.items() if tampil.get(l) != r[k]]
        return (not beda), "; ".join(beda)
    cek(f"{r['kode']} {r['kombinasi'][:55]}: angka layar = harapan independen", uji)


def uji_auth():
    S = "r" * 40
    import auth as A
    os.environ["DASH_JWT_SECRET"] = S
    try:
        at = AppTest.from_file(APP, default_timeout=90).run()
        ditolak = any("Akses ditolak" in e.value for e in at.error) and len(at.metric) == 0
        at2 = AppTest.from_file(APP, default_timeout=90); at2.query_params["token"] = A.buat_token(S, "branch_admin", "C03"); at2.run()
        n = {m.label: m.value for m in at2.metric}.get("Total order")
        harapan = f"{int((pd.read_csv(DASH / 'data' / 'order_contoh.csv')['cabang_id'] == 'C03').sum()):,}".replace(",", ".")
        return (ditolak and n == harapan), f"ditolak={ditolak}; total order branch_admin C03 = {n} (harapan {harapan}: hanya data C03)"
    finally:
        os.environ.pop("DASH_JWT_SECRET", None)


cek("Auth: tanpa token ditolak; branch_admin C03 hanya melihat C03", uji_auth)
g = [h for h in HASIL if not h[1]]
print(f"\n{len(HASIL) - len(g)} lolos, {len(g)} gagal dari {len(HASIL)} pemeriksaan (STREAMLIT ASLI via AppTest)"); sys.exit(1 if g else 0)
