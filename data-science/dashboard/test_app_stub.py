"""Uji asap app.py memakai STUB Streamlit tiruan (MANDIRI: hanya memakai isi folder dashboard/).
Jalankan:  python dashboard/test_app_stub.py   (kode keluar 1 bila ada yang gagal)
YANG DIUJI: alur kode app.py + angka yang benar. YANG TIDAK: perilaku nyata Streamlit; lihat uji_apptest_streamlit_asli.py."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stub_streamlit import *  # noqa: F401,F403
from stub_streamlit import DASH, Upload, jalankan
import os, runpy, types, shutil, tempfile  # noqa: E401

H = []
def cek(nama, kondisi, info=""):
    H.append((nama, bool(kondisi), info)); return bool(kondisi)

def m(fs, label): return next((v for l, v in fs.log["metric"] if l == label), None)   # None bila kartu tidak tampil: skenario dilaporkan GAGAL, bukan menghentikan skrip

BERSIH = pd.read_csv(DASH / "data" / "order_contoh.csv")        # pembanding independen (tanpa logic.py)

# 1. mode demo, filter bawaan
fs, stop = jalankan()
cek("demo: berjalan sampai selesai tanpa error", not stop and not fs.log["error"], fs.log["error"])
cek("demo: >=4 indikator (6 metrik) tampil", len(fs.log["metric"]) >= 4, [l for l, _ in fs.log["metric"]])
cek("demo: total order = 3.000", m(fs, "Total order") == "3.000", m(fs, "Total order"))
cek("demo: banner MODE DEMO dan DATA SINTETIS tampil", any("MODE DEMO" in w for w in fs.log["warning"]) and any("DATA SINTETIS" in w for w in fs.log["warning"]))
cek("demo: 5 tab", len(fs.log["tabs"]) == 5)
cek("demo: sinyal 'siap' dikirim ke induk", any("2m-dashboard-siap" in h for h in fs.log["html"]))

# 2. filter cabang
fs, _ = jalankan(multis={"Cabang": ["C02"]})
n = int((BERSIH["cabang_id"] == "C02").sum())
cek("filter cabang C02: total order sesuai", m(fs, "Total order") == f"{n:,}".replace(",", "."), (m(fs, "Total order"), n))

# 3. filter SKU
fs, _ = jalankan(multis={"SKU (kosong = semua)": ["SKU001 - Beras medium 5 kg"]})
it = pd.read_csv(DASH / "data" / "item_contoh.csv"); n = it.loc[it.sku_id == "SKU001", "order_id"].nunique()
cek("filter SKU001: total order = order yang memuat SKU itu", m(fs, "Total order") == f"{n:,}".replace(",", "."), (m(fs, "Total order"), n))

# 4. periode
fs, _ = jalankan(tanggal=(pd.Timestamp("2026-12-10").date(), pd.Timestamp("2026-12-16").date()))
n = int(pd.to_datetime(BERSIH["ditugaskan_at"]).dt.normalize().between("2026-12-10", "2026-12-16").sum())
cek("filter periode 10-16 Des: total order sesuai", m(fs, "Total order") == f"{n:,}".replace(",", "."), (m(fs, "Total order"), n))

# 5. filter kosong
fs, stop = jalankan(multis={"SKU (kosong = semua)": ["SKU001 - Beras medium 5 kg"]}, tanggal=(pd.Timestamp("2030-01-01").date(), pd.Timestamp("2030-01-02").date()))
cek("filter tanpa hasil: pesan info, tidak error", not fs.log["error"] and any("Tidak ada data" in x for x in fs.log["info"]))

# 6. unggah valid (template) -> data diganti
up = Upload((DASH / "template" / "template_order.csv").read_bytes())
fs, _ = jalankan(uploads={"up_o": up})
cek("unggah template valid: total order = 2 (data diganti tanpa ubah kode)", m(fs, "Total order") == "2", m(fs, "Total order"))

# 7. unggah salah -> ditolak, data lama tetap
bad = Upload(b"order_id,cabang_id\nA1,C01\n")
fs, _ = jalankan(uploads={"up_o": bad})
cek("unggah salah: galat jelas + dasbor tetap pakai data lama", any("Kolom wajib tidak ada" in e for e in fs.log["error"]) and m(fs, "Total order") == "3.000", fs.log["error"][:1])

# 8. unggah bukan CSV
fs, stop = jalankan(uploads={"up_o": Upload(b"")})
cek("unggah kosong: ditolak dengan pesan, dasbor TETAP tampil dengan data lama (3.000 order)", not stop and any("CSV" in e for e in fs.log["error"]) and not any("gagal dimuat" in e for e in fs.log["error"]) and bool(fs.log["metric"]) and m(fs, "Total order") == "3.000", fs.log["error"][:1])


# 10. kategori benar-benar memfilter (sebelumnya hanya mempersempit daftar SKU)
fs, _ = jalankan(multis={"Kategori": ["Beras"]})
skus = set(it.loc[it.kategori == "Beras", "sku_id"]); n = it.loc[it.sku_id.isin(skus), "order_id"].nunique()
cek("filter KATEGORI Beras: total order = order yang memuat SKU kategori itu (bukan 3.000)", m(fs, "Total order") == f"{n:,}".replace(",", ".") and n < 3000, (m(fs, "Total order"), n))
cek("filter kategori: keterangan aturan filter tampil", any("filter kategori/SKU" in c for c in fs.log["caption"]))

# 11. tata letak datar (semua berkas sejajar dengan app.py, seperti saat diunggah tanpa folder)
import shutil, tempfile
flat = Path(tempfile.mkdtemp())
for f in ("app.py", "logic.py", "auth.py"): shutil.copy(DASH / f, flat / f)
for f in ("order_contoh.csv", "item_contoh.csv"): shutil.copy(DASH / "data" / f, flat / f)
for f in ("template_order.csv", "template_item.csv"): shutil.copy(DASH / "template" / f, flat / f)
fs, stop = jalankan(app_dir=flat)
cek("tata letak datar: data bawaan ditemukan, 3.000 order, tanpa error", not stop and not fs.log["error"] and m(fs, "Total order") == "3.000", fs.log["error"][:1])
cek("tata letak datar: tombol unduh kedua template tersedia", {"Unduh template_order.csv", "Unduh template_item.csv"} <= set(fs.log["download"]), fs.log["download"])

# 12. unggahan tipe keliru -> ditolak, data lama tetap
d = pd.read_csv(DASH / "data" / "order_contoh.csv").head(50).copy(); d["jarak_rute_km"] = d["jarak_rute_km"].astype(object); d.loc[d.index[:20], "jarak_rute_km"] = "dekat"
fs, _ = jalankan(uploads={"up_o": Upload(d.to_csv(index=False).encode())})
cek("unggahan tipe keliru (40% baris): ditolak dengan pesan rinci, dasbor tetap pakai data lama", any("Unggahan ditolak" in e and "jarak_rute_km bukan angka" in e for e in fs.log["error"]) and m(fs, "Total order") == "3.000", fs.log["error"][:1])
fs, _ = jalankan(uploads={"up_o": Upload((DASH / "data" / "order_contoh.csv").read_bytes()), "up_i": Upload(b"order_id,sku_id\nA,B\n")})
cek("unggahan item tanpa kolom wajib: ditolak dengan pesan kolom", any("Kolom wajib tidak ada pada berkas item" in e for e in fs.log["error"]) and m(fs, "Total order") == "3.000", fs.log["error"][:1])

# 13. sinyal ke admin web: versi Streamlit baru/lama/rusak
fs, _ = jalankan()
cek("sinyal (Streamlit baru): dikirim lewat st.html dan berisi 'siap'", "st.html" in fs.log["via"] and any("2m-dashboard-siap" in h for h in fs.log["html"]), fs.log["via"][:2])
fs, _ = jalankan(html_mode="lama")
cek("sinyal (Streamlit lama tanpa unsafe_allow_javascript): jatuh ke components.html", "components.html" in fs.log["via"] and any("2m-dashboard-siap" in h for h in fs.log["html"]), fs.log["via"][:2])
fs, stop = jalankan(html_mode="rusak", comp_rusak=True)
cek("sinyal gagal total (st.html rusak + components.html dihapus): dasbor TETAP tampil, tidak error", not stop and not fs.log["error"] and len(fs.log["metric"]) >= 6, fs.log["error"][:1])

# 14. pesan galat berbahaya tidak menyuntikkan skrip (sumber data rusak -> galat dikirim ke induk)
bad = Path(tempfile.mkdtemp()) / "jahat.csv"; bad.write_text("</script><img src=x onerror=alert(1)>")
fs, stop = jalankan(env={"DASH_ORDER_CSV": str(bad)})
html_galat = [h for h in fs.log["html"] if "2m-dashboard-galat" in h]
cek("data tidak valid: tampil galat + sinyal galat; isi berkas tidak menyuntikkan tag HTML", bool(html_galat) and all(h.count("<") == 2 for h in html_galat) and not any("<img" in h for h in fs.log["html"]), [h[:120] for h in html_galat][:1])


# ============================================================ v3: NaN, HPP parsial, kelas jarak kosong, seluruh berkas uji_data
def rb(df): return Upload(df.to_csv(index=False).encode())
def fmt_n(x): return f"{x:,.0f}".replace(",", ".")
def fmt1(x): return f"{x:,.1f}".replace(",", "X").replace(".", ",").replace("X", ".") + "%"
ORDER = pd.read_csv(DASH / "data" / "order_contoh.csv"); ITEM = pd.read_csv(DASH / "data" / "item_contoh.csv")

# 15. cabang_id kosong: dropdown tanpa 'NAN'; baris tidak hilang
b = ORDER.copy(); b["cabang_id"] = b["cabang_id"].astype(object); b.loc[b.index[:5], "cabang_id"] = np.nan
fs, stop = jalankan(uploads={"up_o": rb(b)}); opsi = fs.log["opsi"].get("Cabang", [])
cek("cabang_id kosong: dropdown Cabang memuat '(TANPA CABANG)' dan TIDAK memuat 'NAN'/'nan' (sebelumnya sorted() error di pandas 3)", "(TANPA CABANG)" in opsi and not any(str(x).lower() == "nan" for x in opsi) and not stop and not fs.log["error"], (opsi, fs.log["error"][:1]))
cek("cabang_id kosong: peringatan tampil di tab Data dan Total order tetap 3.000", any("5 baris cabang_id kosong" in w for w in fs.log["warning"]) and m(fs, "Total order") == "3.000", fs.log["warning"][:2])

# 16. status_order kosong: % gagal dari order berstatus diketahui + keterangan
b = ORDER.copy(); b["status_order"] = b["status_order"].astype(object); b.loc[b.index[:300], "status_order"] = np.nan
fs, _ = jalankan(uploads={"up_o": rb(b)}); exp = (b["status_order"].iloc[300:] == "gagal_pelanggan_tidak_ada").mean() * 100
cek("status kosong: kartu Order gagal dihitung dari order berstatus diketahui (bukan 'berhasil' otomatis)", m(fs, "Order gagal") == fmt1(exp), (m(fs, "Order gagal"), fmt1(exp)))
cek("status kosong: keterangan '300 order berstatus tidak diketahui' di bawah kartu + peringatan di tab Data", any("300 order berstatus tidak diketahui" in c for c in fs.log["caption"]) and any("300 baris status_order kosong" in w for w in fs.log["warning"]), fs.log["caption"][:3])

# 17. branch_admin tidak melihat baris tanpa cabang
try:
    import auth as A
    S = "r" * 40; b = ORDER.copy(); b["cabang_id"] = b["cabang_id"].astype(object); b.loc[b.index[:5], "cabang_id"] = np.nan
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": A.buat_token(S, "branch_admin", "C03")}, uploads={"up_o": rb(b)})
    n3 = int((b["cabang_id"] == "C03").sum())
    cek("branch_admin C03 + data berisi cabang kosong: hanya C03; '(TANPA CABANG)' tidak terlihat", m(fs, "Total order") == fmt_n(n3) and "(TANPA CABANG)" not in fs.log["opsi"].get("Cabang", []), (m(fs, "Total order"), n3))
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": A.buat_token(S, "super_admin")}, uploads={"up_o": rb(b)})
    cek("super_admin + data berisi cabang kosong: semua 3.000 order termasuk '(TANPA CABANG)'", m(fs, "Total order") == "3.000" and "(TANPA CABANG)" in fs.log["opsi"].get("Cabang", []))
except ImportError:
    cek("auth + cabang kosong: dilewati (PyJWT tidak terpasang)", True)

# 18. HPP parsial: margin + cakupan di caption
it = ITEM.copy(); it["hpp_satuan_rp"] = it["hpp_satuan_rp"].astype(float); it.loc[it.index[::5], "hpp_satuan_rp"] = np.nan
fs, _ = jalankan(uploads={"up_o": Upload((DASH / "data" / "order_contoh.csv").read_bytes()), "up_i": rb(it)})
v = it["hpp_satuan_rp"].notna(); om = it["qty"] * it["harga_satuan_rp"]
margin = (om[v].sum() - (it["qty"] * it["hpp_satuan_rp"])[v].sum()) / om[v].sum() * 100; cak = om[v].sum() / om.sum() * 100
cap = " ".join(fs.log["caption"])
cek("HPP parsial (20%): caption margin tampil dengan cakupan omzet yang HPP-nya terisi, tidak 'Margin tidak dihitung'",
    f"Margin kotor barang: {fmt1(margin)}" in cap and f"dihitung dari {fmt1(cak)} omzet yang HPP-nya terisi" in cap and "Margin tidak dihitung" not in cap, cap[-250:])
cek("HPP parsial: peringatan jumlah baris tanpa HPP tampil di tab Data", any("baris item tanpa HPP valid" in w for w in fs.log["warning"]), fs.log["warning"][-2:])
it2 = ITEM.copy(); it2["hpp_satuan_rp"] = np.nan
fs, _ = jalankan(uploads={"up_o": Upload((DASH / "data" / "order_contoh.csv").read_bytes()), "up_i": rb(it2)})
cek("HPP semua kosong: caption 'Margin tidak dihitung', omzet tetap tampil", any("Margin tidak dihitung" in c for c in fs.log["caption"]) and m(fs, "Omzet barang") != "-", fs.log["caption"][-2:])
fs, _ = jalankan()
cek("data contoh (HPP lengkap): caption margin tanpa catatan cakupan", any(c.startswith("Margin kotor barang: 10,3%") and "dihitung dari" not in c for c in fs.log["caption"]), [c for c in fs.log["caption"] if "Margin" in c])

# 19. kelas jarak tanpa order -> 0, bukan NaN (tabel dan grafik)
kecil = ORDER[ORDER["jarak_rute_km"] <= 2].head(30)
fs, stop = jalankan(uploads={"up_o": rb(kecil)})
tabs = [t for t in fs.log["tabel"] if isinstance(t, pd.DataFrame) and {"kelas_jarak", "persen_rugi"} <= set(t.columns)]
grf = [d for _, d in fs.log["grafik"] if isinstance(d, pd.Series) and d.name == "kantong_rata_rp"]
cek("kelas jarak tanpa order: tabel menampilkan 0 (bukan NaN) untuk 2-4 km dan >4 km", bool(tabs) and not tabs[0].isna().any().any() and tabs[0].set_index("kelas_jarak").loc[[">4 km", "2-4 km"], "order"].tolist() == [0, 0], tabs[:1])
cek("kelas jarak tanpa order: grafik kantong per kelas tanpa NaN", bool(grf) and not grf[0].isna().any() and not stop, grf[:1])

# 20. seluruh berkas uji_data lewat aplikasi (keputusan + pesan + data lama tetap)
UJI = DASH / "uji_data"; full_o = (DASH / "data" / "order_contoh.csv").read_bytes()
for nama, jenis, pesan in [("uji_kolom_hilang.csv", "o", "Kolom wajib tidak ada: status_order, jarak_rute_km"), ("uji_tipe_keliru_jarak_ditolak.csv", "o", "Unggahan ditolak: 40%"),
                           ("uji_format_tanggal_salah_ditolak.csv", "o", "Unggahan ditolak: 100%"), ("uji_file_kosong.csv", "o", "Pastikan berkas tidak kosong"),
                           ("uji_hanya_header.csv", "o", "hanya berisi header"), ("uji_bukan_csv.csv", "o", "Kolom wajib tidak ada: order_id"),
                           ("uji_item_qty_teks_ditolak.csv", "i", "Unggahan item ditolak: 15%")]:
    ups = {"up_o": Upload((UJI / nama).read_bytes())} if jenis == "o" else {"up_o": Upload(full_o), "up_i": Upload((UJI / nama).read_bytes())}
    fs, stop = jalankan(uploads=ups)
    cek(f"uji_data/{nama}: ditolak dengan pesan '{pesan[:38]}'; dasbor tetap pakai data lama (3.000)", any(pesan in e for e in fs.log["error"]) and m(fs, "Total order") == "3.000" and not stop, fs.log["error"][:1])
fs, _ = jalankan(uploads={"up_o": Upload((UJI / "uji_tipe_keliru_5persen_diterima.csv").read_bytes())})
cek("uji_data/uji_tipe_keliru_5persen_diterima.csv: DITERIMA (5%), Total order 100, peringatan di tab Data", m(fs, "Total order") == "100" and any("5 baris jarak_rute_km tidak valid" in w for w in fs.log["warning"]) and any(n == "success" for n, _a in fs.log["lain"]), fs.log["warning"][:2])
fs, _ = jalankan(uploads={"up_o": Upload(full_o), "up_i": Upload((UJI / "uji_item_valid_pasangan_order_200.csv").read_bytes())})
cek("uji_data/uji_item_valid_pasangan_order_200.csv: DITERIMA bersama order_contoh.csv", m(fs, "Total order") == "3.000" and not fs.log["error"] and any(n == "success" for n, _a in fs.log["lain"]))
fs, _ = jalankan(uploads={"up_o": Upload((DASH / "template" / "template_order.csv").read_bytes()), "up_i": Upload((DASH / "template" / "template_item.csv").read_bytes())})
cek("template_order.csv + template_item.csv: DITERIMA, Total order 2", m(fs, "Total order") == "2" and not fs.log["error"], fs.log["error"][:1])

# 9. autentikasi
try:
    import auth as A
    S = "r" * 40
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S})
    cek("auth aktif tanpa token: ditolak dan berhenti", stop and any("Akses ditolak" in e for e in fs.log["error"]) and not fs.log["metric"])
    cek("auth ditolak mengirim sinyal galat ke induk", any("2m-dashboard-galat" in h for h in fs.log["html"]))
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": "sampah"})
    cek("token sampah ditolak", stop and any("tidak valid" in e for e in fs.log["error"]))
    tok = A.buat_token(S, "branch_admin", "C03")
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": tok}, multis={"Cabang": ["C01", "C02", "C03"]})
    n = int((BERSIH["cabang_id"] == "C03").sum())
    cek("branch_admin C03: hanya data C03 walau pengguna mencoba memilih cabang lain", m(fs, "Total order") == f"{n:,}".replace(",", "."), (m(fs, "Total order"), n))
    cek("auth aktif: banner MODE DEMO tidak tampil", not any("MODE DEMO" in w for w in fs.log["warning"]))
    tok = A.buat_token(S, "super_admin")
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": tok})
    cek("super_admin: seluruh 3.000 order", m(fs, "Total order") == "3.000")
    tok = A.buat_token(S, "branch_admin", "C99")
    fs, stop = jalankan(env={"DASH_JWT_SECRET": S}, query={"token": tok})
    cek("branch_admin cabang yang tidak ada di data: ditolak", stop and any("Tidak ada cabang" in e for e in fs.log["error"]))
except ImportError:
    cek("auth: dilewati (PyJWT tidak terpasang)", True)

for n, ok, info in H: print(f"[{'LOLOS' if ok else 'GAGAL':5}] {n}" + (f"  -> {info}" if (not ok and info) else ""))
g = sum(not ok for _, ok, _ in H); print(f"\n{len(H)-g} lolos, {g} gagal dari {len(H)} skenario (STUB, bukan Streamlit asli)"); sys.exit(1 if g else 0)
