"""Uji logika dasbor (MANDIRI: hanya memakai isi folder dashboard/). Jalankan:  python dashboard/test_logic.py   (tanpa pytest; kode keluar 1 bila ada yang gagal)
Pembanding independen dihitung langsung dari dashboard/data/*.csv dengan pandas biasa, tanpa memakai logic.py."""
import io
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import logic as L  # noqa: E402

HASIL = []


def uji(nama):
    def dekor(f):
        try:
            f(); HASIL.append((nama, "LOLOS", ""))
        except AssertionError as e:
            HASIL.append((nama, "GAGAL", str(e) or "assert gagal"))
        except Exception as e:  # noqa: BLE001
            HASIL.append((nama, "ERROR", f"{type(e).__name__}: {e}"))
        return f
    return dekor


DATA = Path(__file__).resolve().parent / "data"
O, LO = L.validasi_order(L.baca_csv(DATA / "order_contoh.csv"))
I, LI = L.validasi_item(L.baca_csv(DATA / "item_contoh.csv"), O["order_id"])
BERSIH = pd.read_csv(DATA / "order_contoh.csv")                       # pembanding independen (tanpa logic.py)
BERSIH["gagal"] = (BERSIH["status_order"] == "gagal_pelanggan_tidak_ada").astype(int)
BERSIH["kantong_2m_rp"] = BERSIH["ongkir_diterima_rp"] - BERSIH["bayar_kurir_rp"] - 10000 / 15
MODEL = pd.DataFrame({"target_eta_menit": (pd.to_datetime(BERSIH["tiba_at"]) - pd.to_datetime(BERSIH["ditugaskan_at"])).dt.total_seconds() / 60})
TGL0, TGL1 = O["tanggal"].min(), O["tanggal"].max()


@uji("data contoh lolos validasi tanpa galat/peringatan")
def _():
    assert LO.ok and LI.ok and not LO.peringatan and not LI.peringatan, (LO, LI)
    assert len(O) == 3000 and len(I) == int(BERSIH["jumlah_item"].sum())


@uji("KPI total order, % gagal, jarak = hitungan independen dari log bersih")
def _():
    k = L.hitung_kpi(O, I)
    assert k["n_order"] == len(BERSIH)
    assert abs(k["persen_gagal"] - BERSIH["gagal"].mean() * 100) < 1e-9
    assert abs(k["jarak_rata"] - BERSIH["jarak_rute_km"].mean()) < 1e-9


@uji("ETA rata-rata = (tiba_at - ditugaskan_at) hitungan independen (toleransi 0,01 menit)")
def _():
    assert abs(L.hitung_kpi(O, I)["eta_rata"] - MODEL["target_eta_menit"].mean()) < 0.01


@uji("kantong 2M total = ongkir - bayar kurir - biaya cabang (rekonsiliasi: -3.334.931)")
def _():
    k = L.hitung_kpi(O, I, 10000 / 15)
    indep = BERSIH["ongkir_diterima_rp"].sum() - BERSIH["bayar_kurir_rp"].sum() - len(BERSIH) * 10000 / 15
    assert abs(k["kantong_total"] - indep) < 0.5, (k["kantong_total"], indep)
    assert abs(k["persen_rugi"] - (BERSIH["kantong_2m_rp"] < 0).mean() * 100) < 1e-9


@uji("omzet dan margin dihitung dari item; nilai per order konsisten")
def _():
    k = L.hitung_kpi(O, I); omzet = (I["qty"] * I["harga_satuan_rp"]).sum()
    assert abs(k["omzet"] - omzet) < 1e-6 and k["margin_persen"] is not None and 0 < k["margin_persen"] < 30
    assert abs(k["nilai_per_order"] - omzet / I["order_id"].nunique()) < 1e-6


@uji("filter cabang: jumlah order = hitungan independen")
def _():
    o, i = L.filter_data(O, I, ["C01"], TGL0, TGL1)
    assert len(o) == int((BERSIH["cabang_id"] == "C01").sum()) and set(o["cabang_id"]) == {"C01"}
    assert set(i["order_id"]) <= set(o["order_id"])
    o2, _ = L.filter_data(O, I, ["C01", "C02"], TGL0, TGL1)
    assert len(o2) == int(BERSIH["cabang_id"].isin(["C01", "C02"]).sum())


@uji("filter periode: batas inklusif dan tidak ada order di luar rentang")
def _():
    a, b = pd.Timestamp("2026-12-10"), pd.Timestamp("2026-12-16")
    o, _ = L.filter_data(O, I, None, a, b)
    ind = pd.to_datetime(BERSIH["ditugaskan_at"]).dt.normalize().between(a, b).sum()
    assert len(o) == int(ind) and o["tanggal"].min() >= a and o["tanggal"].max() <= b


@uji("filter SKU: order memuat >=1 SKU terpilih; item hanya SKU terpilih")
def _():
    o, i = L.filter_data(O, I, None, TGL0, TGL1, ["SKU001"])
    ind = set(I.loc[I["sku_id"] == "SKU001", "order_id"])
    assert set(o["order_id"]) == ind and set(i["sku_id"]) == {"SKU001"} and len(o) < len(O)


@uji("kombinasi filter cabang + periode + SKU konsisten dengan irisan manual")
def _():
    a, b = pd.Timestamp("2026-12-15"), pd.Timestamp("2027-01-10")
    o, i = L.filter_data(O, I, ["C03", "C04"], a, b, ["SKU004", "SKU012"])
    man = O[O["cabang_id"].isin(["C03", "C04"]) & O["tanggal"].between(a, b) & O["order_id"].isin(set(I.loc[I["sku_id"].isin(["SKU004", "SKU012"]), "order_id"]))]
    assert set(o["order_id"]) == set(man["order_id"])


@uji("filter kosong tidak error dan KPI aman")
def _():
    o, i = L.filter_data(O, I, ["C99"], TGL0, TGL1)
    k = L.hitung_kpi(o, i)
    assert len(o) == 0 and k["n_order"] == 0 and k["persen_gagal"] is None
    assert len(L.tren_harian(o)) == 0 and len(L.per_cabang(o)) == 0 and len(L.top_sku(i)) == 0


@uji("seri: tren harian lengkap tanpa tanggal bolong; jumlah = total")
def _():
    t = L.tren_harian(O)
    assert t["order"].sum() == len(O) and len(t) == (TGL1 - TGL0).days + 1


@uji("kantong per kelas jarak: dekat positif, jauh negatif (titik impas)")
def _():
    r = L.kantong_per_kelas_jarak(O).set_index("kelas_jarak")
    assert r.loc["0-2 km", "kantong_rata_rp"] > 0 and r.loc["2-4 km", "kantong_rata_rp"] < 0 and r.loc[">4 km", "persen_rugi"] == 100


@uji("top SKU urut omzet menurun dan jumlah <= 10")
def _():
    t = L.top_sku(I); assert len(t) == 10 and t["omzet_rp"].is_monotonic_decreasing


@uji("unggahan: kolom wajib hilang -> galat jelas (data lama tidak dirusak)")
def _():
    d = pd.read_csv(DATA / "order_contoh.csv").drop(columns=["status_order", "jarak_rute_km"])
    o, lap = L.validasi_order(d)
    assert o is None and not lap.ok and "status_order" in lap.galat[0] and "jarak_rute_km" in lap.galat[0]


@uji("unggahan: file bukan CSV/kosong -> ErrorData")
def _():
    try:
        L.baca_csv(io.BytesIO(b"")); assert False, "seharusnya error"
    except L.ErrorData:
        pass


@uji("unggahan kotor <=10%: diterima dengan peringatan (duplikat, rupiah teks, status tak baku, tanggal salah, jarak aneh, waktu terbalik)")
def _():
    base = pd.read_csv(DATA / "order_contoh.csv").head(100).copy()
    base["ongkir_diterima_rp"] = base["ongkir_diterima_rp"].astype(object)
    kotor = pd.concat([base, base.iloc[[0]]], ignore_index=True)                                  # duplikat
    kotor.loc[0, "ongkir_diterima_rp"] = "Rp 8.000"                                                # rupiah teks
    kotor.loc[1, "status_order"] = "GAGAL - pelanggan tdk ada"                                     # label tak baku
    kotor.loc[2, "ditugaskan_at"] = "01/02/2027 09:00"                                             # tanggal bukan ISO (dibuang)
    kotor.loc[3, "jarak_rute_km"] = 999                                                            # jarak aneh (dikosongkan)
    kotor.loc[4, "tiba_at"] = "2020-01-01 08:00:00"                                                # tiba sebelum tugas
    o, lap = L.validasi_order(kotor)
    assert o is not None and lap.ok, lap.galat
    ids = set(o["order_id"]); assert base.loc[2, "order_id"] not in ids and len(o) == 99
    r = o.set_index("order_id")
    assert r.loc[base.loc[0, "order_id"], "ongkir_diterima_rp"] == 8000
    assert r.loc[base.loc[1, "order_id"], "gagal"] == 1
    assert np.isnan(r.loc[base.loc[3, "order_id"], "jarak_rute_km"]) and np.isnan(r.loc[base.loc[4, "order_id"], "eta_menit"])
    assert len(lap.peringatan) >= 5, lap.peringatan

@uji("template unggahan lolos validasi (order dan item)")
def _():
    to, lo = L.validasi_order(L.baca_csv(DATA.parent / "template" / "template_order.csv"))
    ti, li = L.validasi_item(L.baca_csv(DATA.parent / "template" / "template_item.csv"), to["order_id"])
    assert lo.ok and li.ok and len(to) == 2 and len(ti) == 2 and not li.peringatan


@uji("item: yatim/tak valid <=10% dibuang + dilaporkan; >10% ditolak")
def _():
    it = pd.read_csv(DATA / "item_contoh.csv").head(200).copy()
    ids = set(it["order_id"])
    a = it.copy(); a.loc[a.index[:5], "order_id"] = "TIDAK-ADA"; a.loc[a.index[5:8], "qty"] = 0          # 8/200 = 4%
    i, lap = L.validasi_item(a, ids); assert lap.ok and len(i) == 192 and any("tidak ada di berkas order" in p for p in lap.peringatan), lap
    b = it.copy(); b.loc[b.index[:40], "order_id"] = "TIDAK-ADA"                                            # 20%
    i2, lap2 = L.validasi_item(b, ids); assert i2 is None and not lap2.ok and "Unggahan item ditolak" in lap2.galat[0] and "order_id tidak ada" in lap2.galat[0]
    c = it.copy(); c["qty"] = c["qty"].astype(object); c.loc[c.index[:30], "qty"] = "banyak"                # tipe keliru 15%
    i3, lap3 = L.validasi_item(c, ids); assert i3 is None and "qty/harga_satuan_rp bukan angka positif" in lap3.galat[0] and "baris CSV 2, 3, 4, 5, 6 dst." in lap3.galat[0], lap3.galat
    d = pd.read_csv(DATA.parent / "template" / "template_item.csv").head(0)
    i4, lap4 = L.validasi_item(d, ["X"]); assert i4 is None and "hanya berisi header" in lap4.galat[0]

@uji("tanpa kolom HPP: omzet tetap, margin tidak dihitung (None)")
def _():
    d = pd.read_csv(DATA / "item_contoh.csv").drop(columns=["hpp_satuan_rp"])
    i, lap = L.validasi_item(d, O["order_id"]); k = L.hitung_kpi(O, i)
    assert lap.ok and k["omzet"] > 0 and k["margin_persen"] is None


@uji("deteksi data sintetis untuk banner")
def _():
    assert L.apakah_sintetis(O)
    o2 = O.copy(); o2["sumber_data"] = "PWA_KURIR"; assert not L.apakah_sintetis(o2)


@uji("performa: muat + validasi + semua KPI < 5 detik untuk 3.000 order / 33.000 item")
def _():
    t = time.time(); o, _ = L.validasi_order(L.baca_csv(DATA / "order_contoh.csv")); i, _ = L.validasi_item(L.baca_csv(DATA / "item_contoh.csv"), o["order_id"])
    L.hitung_kpi(o, i); L.per_cabang(o); L.top_sku(i); L.tren_harian(o); assert time.time() - t < 5, time.time() - t



@uji("tipe data keliru >10% (jarak teks, tanggal 'kemarin', ongkir 'abc'): SELURUH unggahan ditolak dengan pesan rinci + nomor baris CSV")
def _():
    d = pd.read_csv(DATA / "order_contoh.csv").head(50).copy()
    for c in ("jarak_rute_km", "ongkir_diterima_rp", "ditugaskan_at"): d[c] = d[c].astype(object)
    d.loc[d.index[:15], "jarak_rute_km"] = "dekat"; d.loc[d.index[15:20], "ditugaskan_at"] = "kemarin"; d.loc[d.index[20:25], "ongkir_diterima_rp"] = "abc"
    o, lap = L.validasi_order(d)
    assert o is None and not lap.ok
    m = lap.galat[0]
    assert "Unggahan ditolak" in m and "50%" in m and "jarak_rute_km bukan angka" in m and "ditugaskan_at tidak terbaca" in m and "ongkir_diterima_rp/bayar_kurir_rp bukan angka" in m, m
    assert "baris CSV 2, 3, 4, 5, 6 dst." in m and "baris CSV 17, 18, 19, 20, 21" in m, m      # nomor baris = indeks + 2 (header baris 1)


@uji("seluruh kolom jarak berisi teks -> ditolak; <=10% bermasalah -> diterima + peringatan")
def _():
    d = pd.read_csv(DATA / "order_contoh.csv").head(100).copy(); d["jarak_rute_km"] = d["jarak_rute_km"].astype(object)
    a = d.copy(); a["jarak_rute_km"] = "jauh"
    o, lap = L.validasi_order(a); assert o is None and "100%" in lap.galat[0]
    b = d.copy(); b.loc[b.index[:10], "jarak_rute_km"] = "jauh"                                   # tepat 10% (batas tidak termasuk)
    o2, lap2 = L.validasi_order(b); assert o2 is not None and lap2.ok and any("jarak_rute_km tidak valid" in p for p in lap2.peringatan)
    c = d.copy(); c.loc[c.index[:11], "jarak_rute_km"] = "jauh"                                   # 11% -> ditolak
    o3, lap3 = L.validasi_order(c); assert o3 is None and not lap3.ok


@uji("file kosong / bukan CSV / hanya header: pesan galat jelas (bukan jejak tumpukan)")
def _():
    try:
        L.baca_csv(io.BytesIO(b"")); assert False, "berkas kosong harus ditolak"
    except L.ErrorData as e:
        assert "Pastikan berkas tidak kosong" in str(e) and "header" in str(e), str(e)
    teks = L.baca_csv(io.BytesIO(b"halo ini bukan csv\nsama sekali\n"))         # terbaca sebagai CSV 1 kolom -> ditolak oleh validasi kolom
    o0, lap0 = L.validasi_order(teks); assert o0 is None and "Kolom wajib tidak ada" in lap0.galat[0] and "order_id" in lap0.galat[0], lap0.galat
    d = pd.read_csv(DATA / "order_contoh.csv").head(0)
    o, lap = L.validasi_order(d); assert o is None and "hanya berisi header" in lap.galat[0]


# ============================================================ v3: berkas uji_data, NaN, HPP parsial, kelas jarak kosong
UJI = DATA.parent / "uji_data"


def _base(n=60):
    b = pd.read_csv(DATA / "order_contoh.csv").head(n).copy()
    for c in ("cabang_id", "status_order", "order_id"): b[c] = b[c].astype(object)
    return b


@uji("uji_data: setiap berkas cacat -> keputusan + pesan yang diharapkan (U1-U8 dan berkas valid)")
def _():
    def order(nama): return L.validasi_order(L.baca_csv(UJI / nama))
    o, lap = order("uji_kolom_hilang.csv"); assert o is None and lap.galat == ["Kolom wajib tidak ada: status_order, jarak_rute_km"], lap.galat
    o, lap = order("uji_tipe_keliru_jarak_ditolak.csv"); assert o is None and "40%" in lap.galat[0] and "jarak_rute_km bukan angka" in lap.galat[0] and "baris CSV 2, 3, 4, 5, 6 dst." in lap.galat[0], lap.galat
    o, lap = order("uji_format_tanggal_salah_ditolak.csv"); assert o is None and "100%" in lap.galat[0] and "ditugaskan_at" in lap.galat[0], lap.galat
    o, lap = order("uji_tipe_keliru_5persen_diterima.csv"); assert o is not None and len(o) == 100 and any("5 baris jarak_rute_km tidak valid" in p for p in lap.peringatan), lap.peringatan
    try:
        L.baca_csv(UJI / "uji_file_kosong.csv"); assert False, "berkas kosong harus ditolak"
    except L.ErrorData as e:
        assert "Pastikan berkas tidak kosong" in str(e)
    o, lap = order("uji_hanya_header.csv"); assert o is None and "hanya berisi header" in lap.galat[0], lap.galat
    o, lap = order("uji_bukan_csv.csv"); assert o is None and "Kolom wajib tidak ada: order_id" in lap.galat[0], lap.galat
    i, lap = L.validasi_item(L.baca_csv(UJI / "uji_item_qty_teks_ditolak.csv"), O["order_id"]); assert i is None and "15%" in lap.galat[0], lap.galat
    i, lap = L.validasi_item(L.baca_csv(UJI / "uji_item_valid_pasangan_order_200.csv"), O["order_id"]); assert i is not None and len(i) == 200 and not lap.peringatan, lap.peringatan


@uji("NaN pada cabang_id: tidak jadi 'NAN'/'nan', dikelompokkan '(TANPA CABANG)', sorted() aman, ada peringatan")
def _():
    b = _base(); penanda = [np.nan, "", "   ", "nan", "NaN", "None", "null", "-"]
    for k, v in enumerate(penanda): b.loc[b.index[k], "cabang_id"] = v
    o, lap = L.validasi_order(b); assert o is not None
    ids = set(o["cabang_id"])
    assert not ({"NAN", "nan", "NaN", "None", "NULL", "-", ""} & ids) and not o["cabang_id"].isna().any(), ids
    assert int((o["cabang_id"] == "(TANPA CABANG)").sum()) == len(penanda)
    sorted(o["cabang_id"].unique())                         # sebelumnya TypeError pada pandas 3.x (baris yang sama ada di app.py)
    assert any("8 baris cabang_id kosong" in p and "(TANPA CABANG)" in p for p in lap.peringatan), lap.peringatan
    b2 = _base(); b2["cabang_id"] = b2["cabang_id"].str.lower(); o2, _l = L.validasi_order(b2)
    assert (o2["cabang_id"] == o2["cabang_id"].str.upper()).all()        # normalisasi huruf besar tetap bekerja


@uji("NaN pada status_order: 'tidak_diketahui', dikeluarkan dari % gagal (bukan diam-diam 'berhasil'), peringatan khusus")
def _():
    b = _base(100); b.loc[b.index[:10], "status_order"] = np.nan
    o, lap = L.validasi_order(b)
    assert (o["status_order"].iloc[:10] == "tidak_diketahui").all() and o["gagal"].iloc[:10].isna().all()
    assert any("10 baris status_order kosong" in p and "tidak dianggap berhasil" in p for p in lap.peringatan), lap.peringatan
    assert not any("tidak baku" in p for p in lap.peringatan)            # tidak lagi tercampur dengan 'label tidak baku'
    k = L.hitung_kpi(o, None)
    ref = (b["status_order"].iloc[10:] == "gagal_pelanggan_tidak_ada").mean() * 100
    assert k["n_order"] == 100 and k["n_status_tidak_diketahui"] == 10 and abs(k["persen_gagal"] - ref) < 1e-9
    b2 = _base(30); b2["status_order"] = np.nan; o2, _l = L.validasi_order(b2); k2 = L.hitung_kpi(o2, None)
    assert k2["persen_gagal"] is None and k2["n_status_tidak_diketahui"] == 30 and k2["n_order"] == 30
    t = L.tren_harian(o); assert t["gagal"].dtype.kind == "i" and not t.isna().any().any(); L.per_cabang(o)
    assert O["gagal"].dtype.kind == "i"                                   # data normal: tetap bertipe integer


@uji("order_id kosong: baris dibuang + peringatan; dua id kosong tidak dianggap duplikat satu sama lain")
def _():
    b = _base(100); b.loc[b.index[0], "order_id"] = np.nan; b.loc[b.index[1], "order_id"] = ""
    o, lap = L.validasi_order(b)
    assert len(o) == 98 and any("2 baris dibuang: order_id kosong" in p for p in lap.peringatan), lap.peringatan
    assert not any("ganda" in p for p in lap.peringatan) and "nan" not in {x.lower() for x in o["order_id"]}


@uji("item: sku_nama/kategori kosong tidak jadi 'nan' (diisi sku_id / 'Tidak dikategorikan'); sku_id kosong dibuang")
def _():
    it = pd.read_csv(DATA / "item_contoh.csv").head(200).copy()
    for c in ("sku_nama", "kategori", "sku_id"): it[c] = it[c].astype(object)
    it.loc[it.index[:3], "sku_nama"] = np.nan; it.loc[it.index[3:6], "kategori"] = np.nan; it.loc[it.index[6:8], "sku_id"] = np.nan
    i, lap = L.validasi_item(it, set(it["order_id"]))
    assert len(i) == 198 and any("2 baris item dibuang: order_id atau sku_id kosong" in p for p in lap.peringatan), lap.peringatan
    assert "nan" not in {x.lower() for x in i["sku_nama"]} and "nan" not in {x.lower() for x in i["kategori"]}
    assert "Tidak dikategorikan" in set(i["kategori"]) and i.loc[0, "sku_nama"] == i.loc[0, "sku_id"]
    sorted(i["kategori"].unique())


def _hpp_ref(it):
    v = it["hpp_satuan_rp"].notna(); om = it["qty"] * it["harga_satuan_rp"]
    return float(om[v].sum()), float((it["qty"] * it["hpp_satuan_rp"])[v].sum()), float(om.sum())


@uji("HPP parsial (20% baris kosong): margin tetap dihitung dari baris valid + cakupan; omzet total tetap penuh")
def _():
    it = pd.read_csv(DATA / "item_contoh.csv").head(500).copy(); it["hpp_satuan_rp"] = it["hpp_satuan_rp"].astype(float); it.loc[it.index[::5], "hpp_satuan_rp"] = np.nan
    i, lap = L.validasi_item(it, O["order_id"]); assert lap.ok
    k = L.hitung_kpi(O[O["order_id"].isin(i["order_id"])], i)
    om_v, hpp_v, om_all = _hpp_ref(it)
    assert abs(k["omzet"] - om_all) < 1e-6 and abs(k["hpp"] - hpp_v) < 1e-6 and abs(k["margin_rp"] - (om_v - hpp_v)) < 1e-6
    assert abs(k["margin_persen"] - (om_v - hpp_v) / om_v * 100) < 1e-9 and abs(k["cakupan_hpp_omzet_persen"] - om_v / om_all * 100) < 1e-9
    assert k["n_item_baris"] == 500 and k["n_item_hpp_valid"] == 400 and 0 < k["margin_persen"] < 30
    assert any("100 dari 500 baris item tanpa HPP valid" in p for p in lap.peringatan), lap.peringatan
    ts = L.top_sku(i, n=100)                                                # margin per SKU: HPP kosong TIDAK dijumlahkan sebagai nol
    for r in ts.itertuples():
        s_ = it[it["sku_id"] == r.sku_id]; v = s_["hpp_satuan_rp"].notna()
        omv = float((s_["qty"] * s_["harga_satuan_rp"])[v].sum()); hv = float((s_["qty"] * s_["hpp_satuan_rp"])[v].sum())
        exp = (omv - hv) / omv * 100 if omv > 0 else np.nan
        assert (np.isnan(exp) and np.isnan(r.margin_persen)) or abs(r.margin_persen - exp) < 0.006, (r.sku_id, r.margin_persen, exp)
        assert np.isnan(r.cakupan_hpp_persen) or 0 <= r.cakupan_hpp_persen <= 100.0
    assert (ts["margin_persen"].dropna() < 40).all(), ts["margin_persen"].max()      # sebelumnya muncul 65% (HPP kosong dihitung 0)


@uji("HPP semua kosong / negatif / kolom tidak ada: margin None, omzet tetap, pesan jelas")
def _():
    base = pd.read_csv(DATA / "item_contoh.csv").head(100).copy()
    a = base.copy(); a["hpp_satuan_rp"] = np.nan; i, lap = L.validasi_item(a, O["order_id"]); k = L.hitung_kpi(O[O["order_id"].isin(i["order_id"])], i)
    assert k["margin_persen"] is None and k["margin_rp"] is None and k["omzet"] > 0 and k["cakupan_hpp_omzet_persen"] == 0.0 and any("100 dari 100" in p for p in lap.peringatan)
    b = base.copy(); b["hpp_satuan_rp"] = b["hpp_satuan_rp"].astype(float); b.loc[b.index[:5], "hpp_satuan_rp"] = -10
    i2, lap2 = L.validasi_item(b, O["order_id"]); assert i2["hpp_rp"].isna().sum() == 5 and any("5 dari 100" in p for p in lap2.peringatan)
    c = base.drop(columns=["hpp_satuan_rp"]); i3, lap3 = L.validasi_item(c, O["order_id"])
    assert lap3.ok and any("hpp_satuan_rp tidak ada" in x for x in lap3.info) and not lap3.peringatan and L.hitung_kpi(O[O["order_id"].isin(i3["order_id"])], i3)["margin_persen"] is None
    d = L.hitung_kpi(O, I); assert d["cakupan_hpp_omzet_persen"] == 100.0 and d["margin_rp"] > 0         # data contoh: HPP lengkap


@uji("kantong per kelas jarak: kelas tanpa order menampilkan 0 (bukan NaN), 'order' bertipe integer; data kosong tidak error")
def _():
    o = O[O["jarak_rute_km"] <= 2]
    r = L.kantong_per_kelas_jarak(o).set_index("kelas_jarak")
    assert not r.isna().any().any() and r["order"].dtype.kind == "i", r
    assert r.loc[">4 km", ["order", "kantong_rata_rp", "persen_rugi"]].tolist() == [0, 0.0, 0.0] and r.loc["2-4 km", "order"] == 0 and r.loc["0-2 km", "order"] == len(o)
    e = L.kantong_per_kelas_jarak(O.iloc[0:0]); assert not e.isna().any().any() and e["order"].tolist() == [0, 0, 0]
    assert L.kantong_per_kelas_jarak(O)["order"].sum() == len(O)

# ------------------------------------------------------------ autentikasi (butuh PyJWT)
try:
    import auth as A
    import jwt
    RAHASIA = "x" * 40

    @uji("auth: token super_admin sah; semua cabang terlihat")
    def _():
        k = A.verifikasi(A.buat_token(RAHASIA, "super_admin"), RAHASIA); assert A.cabang_diizinkan(k, ["C01", "C02"]) == ["C01", "C02"]

    @uji("auth: branch_admin hanya melihat cabang dari token, bukan dari input")
    def _():
        k = A.verifikasi(A.buat_token(RAHASIA, "branch_admin", "c02"), RAHASIA)
        assert A.cabang_diizinkan(k, ["C01", "C02", "C03"]) == ["C02"]
        assert A.cabang_diizinkan(k, ["C01", "C03"]) == []

    @uji("auth: token kedaluwarsa ditolak")
    def _():
        try:
            A.verifikasi(A.buat_token(RAHASIA, "super_admin", detik=-10), RAHASIA); assert False
        except A.ErrorAuth as e:
            assert "kedaluwarsa" in str(e)

    @uji("auth: tanda tangan salah / token diubah ditolak")
    def _():
        t = A.buat_token(RAHASIA, "branch_admin", "C01")
        for bad in (A.buat_token("y" * 40, "super_admin"), t[:-3] + ("AAA" if not t.endswith("AAA") else "BBB"), "bukan.token.sama.sekali", ""):
            try:
                A.verifikasi(bad, RAHASIA); assert False, "harus ditolak"
            except A.ErrorAuth:
                pass

    @uji("auth: algoritma 'none' ditolak")
    def _():
        t = jwt.encode({"role": "super_admin", "exp": int(time.time()) + 600}, key=None, algorithm="none")
        try:
            A.verifikasi(t, RAHASIA); assert False
        except A.ErrorAuth:
            pass

    @uji("auth: peran tak dikenal dan branch_admin tanpa branch_id ditolak")
    def _():
        for tok in (A.buat_token(RAHASIA, "kurir"), A.buat_token(RAHASIA, "branch_admin")):
            try:
                A.verifikasi(tok, RAHASIA); assert False
            except A.ErrorAuth:
                pass
except ImportError:
    HASIL.append(("auth: seluruh uji (PyJWT tidak terpasang)", "LEWAT", "pip install PyJWT"))


def main():
    for n, s, m in HASIL:
        print(f"[{s:6}] {n}" + (f"  -> {m}" if m else ""))
    g = [h for h in HASIL if h[1] in ("GAGAL", "ERROR")]
    print(f"\n{sum(h[1]=='LOLOS' for h in HASIL)} lolos, {len(g)} gagal, {sum(h[1]=='LEWAT' for h in HASIL)} dilewati dari {len(HASIL)} uji")
    return len(g)


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
