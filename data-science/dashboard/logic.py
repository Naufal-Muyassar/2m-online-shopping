"""Logika data dasbor 2M Sembako (murni pandas, TANPA Streamlit) agar bisa diuji penuh di luar UI.

Alur: baca CSV -> validasi + bersihkan (laporan galat/peringatan) -> filter -> KPI/seri untuk grafik.
Kontrak kolom unggahan ada di README dasbor.

Perubahan v3 (audit teknis):
- Sel kosong pada cabang_id/status_order/order_id/sku_id/kategori/sku_nama TIDAK lagi berubah menjadi teks 'nan'/'NAN' (pandas 2.x)
  atau float NaN di tengah kolom teks yang membuat sorted() error (pandas 3.x). Kosong ditangani eksplisit + dilaporkan.
- status_order kosong dicatat 'tidak_diketahui', dikeluarkan dari % order gagal (bukan diam-diam 'berhasil').
- Margin dihitung dari baris item yang HPP-nya valid (+ cakupan); margin per SKU tidak lagi menjumlahkan HPP kosong sebagai nol.
- Kelas jarak tanpa order menampilkan 0, bukan NaN.
"""
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

ORDER_WAJIB = ["order_id", "ditugaskan_at", "tiba_at", "kembali_at", "cabang_id", "status_order", "jarak_rute_km", "ongkir_diterima_rp", "bayar_kurir_rp"]
ITEM_WAJIB = ["order_id", "sku_id", "qty", "harga_satuan_rp"]
KELAS_JARAK = ["0-2 km", "2-4 km", ">4 km"]
BATAS_JARAK_KM = 50
GAGAL = "gagal_pelanggan_tidak_ada"
STATUS_TIDAK_DIKETAHUI = "tidak_diketahui"
TANPA_CABANG = "(TANPA CABANG)"
KATEGORI_KOSONG = "Tidak dikategorikan"
BIAYA_CABANG_DEFAULT = 10000 / 15      # overhead harian cabang / throughput (asumsi tim, tingkat D)
BATAS_MASALAH = 0.10                   # bila > 10% baris bermasalah pada kolom wajib, SELURUH unggahan ditolak (<=10%: diterima dengan peringatan)
_KOSONG = {"", "nan", "none", "null", "na", "n/a", "-"}   # penanda sel kosong pada kolom teks


class ErrorData(Exception):
    pass


@dataclass
class Laporan:
    galat: list = field(default_factory=list)
    peringatan: list = field(default_factory=list)
    info: list = field(default_factory=list)

    @property
    def ok(self):
        return not self.galat


def _contoh(mask, maks=5):
    """Nomor baris CSV (header = baris 1) untuk pesan galat/peringatan."""
    nomor = [int(i) + 2 for i in mask[mask].index[:maks]]
    return ", ".join(map(str, nomor)) + (" dst." if int(mask.sum()) > maks else "")


def _teks(s, upper=False):
    """Teks rapi. Sel kosong (NaN/None/''/'nan'/'null'/'-') TETAP kosong (NaN); tidak pernah menjadi teks 'nan'/'NAN'."""
    t = s.astype("string").str.strip()
    if upper:
        t = t.str.upper()
    kosong = s.isna() | t.fillna("").str.lower().isin(_KOSONG)
    return t.astype("object").where(~kosong, np.nan)


def baca_csv(sumber):
    """sumber: path, URL, atau objek file (mis. hasil st.file_uploader)."""
    try:
        d = pd.read_csv(sumber, sep=None, engine="python", encoding="utf-8-sig")
    except Exception as e:
        raise ErrorData("Berkas tidak bisa dibaca sebagai CSV. Pastikan berkas tidak kosong, baris pertama adalah header, dan kolom dipisah koma "
                        f"(atau titik koma). Detail teknis: {str(e)[:120]}")
    d.columns = [str(c).strip().lower() for c in d.columns]
    return d


def _angka(s, rupiah=False):
    if pd.api.types.is_numeric_dtype(s):
        return pd.to_numeric(s, errors="coerce")
    t = s.astype(str).str.strip().str.replace(r"(?i)rp\.?|\s", "", regex=True)
    if rupiah:   # '7.500' atau '1.250.000' = pemisah ribuan gaya Indonesia
        t = t.where(~t.str.match(r"^\d{1,3}(\.\d{3})+(,\d+)?$"), t.str.replace(".", "", regex=False).str.replace(",", ".", regex=False))
    t = t.str.replace(",", ".", regex=False)
    return pd.to_numeric(t, errors="coerce")


def _waktu(s):
    return pd.to_datetime(s, errors="coerce", format="ISO8601")


def validasi_order(df):
    lap = Laporan()
    d = df.copy(); d.columns = [str(c).strip().lower() for c in d.columns]
    hilang = [c for c in ORDER_WAJIB if c not in d.columns]
    if hilang:
        lap.galat.append("Kolom wajib tidak ada: " + ", ".join(hilang)); return None, lap
    n0 = len(d)
    if n0 == 0:
        lap.galat.append("Berkas hanya berisi header tanpa baris data."); return None, lap
    d["order_id"] = _teks(d["order_id"])
    m_id = d["order_id"].isna()
    dup = d["order_id"].duplicated() & ~m_id            # id kosong tidak dianggap 'ganda'; ditangani terpisah
    if dup.any():
        lap.peringatan.append(f"{int(dup.sum())} baris order_id ganda dibuang (yang pertama dipertahankan).")
        d, m_id = d[~dup], m_id[~dup]
    for c in ["ditugaskan_at", "tiba_at", "kembali_at"]:
        d[c] = _waktu(d[c])
    d["jarak_rute_km"] = _angka(d["jarak_rute_km"])
    for c in ["ongkir_diterima_rp", "bayar_kurir_rp"]:
        d[c] = _angka(d[c], rupiah=True)
    # --- baris bermasalah pada kolom wajib; bila terlalu banyak, tolak seluruh unggahan dengan pesan rinci
    m_tgl = d["ditugaskan_at"].isna()
    m_jarak = (d["jarak_rute_km"] <= 0) | (d["jarak_rute_km"] > BATAS_JARAK_KM) | d["jarak_rute_km"].isna()
    m_uang = d["ongkir_diterima_rp"].isna() | d["bayar_kurir_rp"].isna()
    rasio = float((m_id | m_tgl | m_jarak | m_uang).mean())
    if rasio > BATAS_MASALAH:
        rinci = []
        if m_id.any(): rinci.append(f"order_id kosong ({int(m_id.sum())} baris; baris CSV {_contoh(m_id)})")
        if m_tgl.any(): rinci.append(f"ditugaskan_at tidak terbaca/bukan format YYYY-MM-DD HH:MM:SS ({int(m_tgl.sum())} baris; baris CSV {_contoh(m_tgl)})")
        if m_jarak.any(): rinci.append(f"jarak_rute_km bukan angka 0-{BATAS_JARAK_KM} km ({int(m_jarak.sum())} baris; baris CSV {_contoh(m_jarak)})")
        if m_uang.any(): rinci.append(f"ongkir_diterima_rp/bayar_kurir_rp bukan angka ({int(m_uang.sum())} baris; baris CSV {_contoh(m_uang)})")
        lap.galat.append(f"Unggahan ditolak: {rasio:.0%} baris bermasalah (batas {BATAS_MASALAH:.0%}). " + "; ".join(rinci) + ". Perbaiki berkas sesuai template lalu unggah lagi.")
        return None, lap
    if m_id.any():
        lap.peringatan.append(f"{int(m_id.sum())} baris dibuang: order_id kosong (baris CSV {_contoh(m_id)}).")
    m_tgl_saja = m_tgl & ~m_id
    if m_tgl_saja.any():
        lap.peringatan.append(f"{int(m_tgl_saja.sum())} baris dibuang: ditugaskan_at kosong atau bukan format YYYY-MM-DD HH:MM:SS (baris CSV {_contoh(m_tgl_saja)}).")
    buang = m_id | m_tgl
    if buang.any():
        d, m_jarak = d[~buang], m_jarak[~buang]
    nt = int(d[["tiba_at", "kembali_at"]].isna().any(axis=1).sum())
    if nt:
        lap.peringatan.append(f"{nt} baris tanpa tiba_at/kembali_at yang valid: dikeluarkan dari hitungan waktu saja.")
    for c in ["ongkir_diterima_rp", "bayar_kurir_rp"]:
        k = int(d[c].isna().sum())
        if k: lap.peringatan.append(f"{k} baris {c} kosong/tidak terbaca: dikeluarkan dari hitungan uang.")
    if m_jarak.any():
        lap.peringatan.append(f"{int(m_jarak.sum())} baris jarak_rute_km tidak valid (kosong, <=0, atau >{BATAS_JARAK_KM} km): jarak dikosongkan."); d.loc[m_jarak, "jarak_rute_km"] = np.nan
    # --- status_order: kosong dicatat 'tidak_diketahui' (BUKAN otomatis 'berhasil')
    st_ = _teks(d["status_order"]); kosong_st = st_.isna(); sl = st_.str.lower()
    nonkanon = (~kosong_st) & (~sl.isin(["berhasil", GAGAL]))
    if nonkanon.any():
        lap.peringatan.append(f"{int(nonkanon.sum())} baris status_order memakai label tidak baku; yang mengandung 'gagal' dihitung gagal, sisanya berhasil.")
    is_gagal = sl.str.contains("gagal", na=False)
    d["status_order"] = np.where(kosong_st, STATUS_TIDAK_DIKETAHUI, np.where(is_gagal, GAGAL, "berhasil"))
    d["gagal"] = np.where(kosong_st, np.nan, is_gagal.astype(float))
    if kosong_st.any():
        lap.peringatan.append(f"{int(kosong_st.sum())} baris status_order kosong (baris CSV {_contoh(kosong_st)}): dicatat '{STATUS_TIDAK_DIKETAHUI}'; "
                              "tetap dihitung di Total order tetapi dikeluarkan dari % Order gagal (tidak dianggap berhasil).")
    else:
        d["gagal"] = d["gagal"].astype(int)
    # --- cabang_id: kosong dikelompokkan eksplisit, bukan menjadi teks 'NAN'
    cab = _teks(d["cabang_id"], upper=True); kosong_cab = cab.isna()
    if kosong_cab.any():
        lap.peringatan.append(f"{int(kosong_cab.sum())} baris cabang_id kosong (baris CSV {_contoh(kosong_cab)}): dikelompokkan sebagai '{TANPA_CABANG}' "
                              "(hanya terlihat oleh super_admin).")
    d["cabang_id"] = cab.fillna(TANPA_CABANG)
    d["tanggal"] = d["ditugaskan_at"].dt.normalize()
    d["eta_menit"] = (d["tiba_at"] - d["ditugaskan_at"]).dt.total_seconds() / 60
    d["waktu_antaran_menit"] = (d["kembali_at"] - d["ditugaskan_at"]).dt.total_seconds() / 60
    neg = int(((d["eta_menit"] < 0) | (d["waktu_antaran_menit"] < 0)).sum())
    if neg:
        lap.peringatan.append(f"{neg} baris urutan waktu salah (tiba/kembali sebelum penugasan): waktu dikosongkan.")
        m = (d["eta_menit"] < 0) | (d["waktu_antaran_menit"] < 0); d.loc[m, ["eta_menit", "waktu_antaran_menit"]] = np.nan
    d["kelas_jarak"] = pd.cut(d["jarak_rute_km"], [0, 2, 4, np.inf], labels=KELAS_JARAK).astype(object)
    if "sumber_data" not in d.columns:
        d["sumber_data"] = "TIDAK_DIKETAHUI"; lap.info.append("Kolom sumber_data tidak ada; label 'data sintetis' tidak bisa ditampilkan otomatis.")
    if len(d) == 0:
        lap.galat.append("Tidak ada baris order yang valid setelah pembersihan."); return None, lap
    lap.info.append(f"{len(d):,} order valid dari {n0:,} baris; periode {d['tanggal'].min().date()} s.d. {d['tanggal'].max().date()}; {d['cabang_id'].nunique()} cabang.".replace(",", "."))
    return d.reset_index(drop=True), lap


def validasi_item(df, order_ids):
    lap = Laporan()
    d = df.copy(); d.columns = [str(c).strip().lower() for c in d.columns]
    hilang = [c for c in ITEM_WAJIB if c not in d.columns]
    if hilang:
        lap.galat.append("Kolom wajib tidak ada pada berkas item: " + ", ".join(hilang)); return None, lap
    if len(d) == 0:
        lap.galat.append("Berkas item hanya berisi header tanpa baris data."); return None, lap
    d["order_id"] = _teks(d["order_id"]); d["sku_id"] = _teks(d["sku_id"])
    d["qty"] = _angka(d["qty"]); d["harga_satuan_rp"] = _angka(d["harga_satuan_rp"], rupiah=True)
    m_id = d["order_id"].isna() | d["sku_id"].isna()
    m_bad = d["qty"].isna() | (d["qty"] <= 0) | d["harga_satuan_rp"].isna() | (d["harga_satuan_rp"] < 0)
    m_yatim = ~m_id & ~d["order_id"].isin(set(order_ids))
    rasio = float((m_id | m_bad | m_yatim).mean())
    if rasio > BATAS_MASALAH:
        rinci = []
        if m_id.any(): rinci.append(f"order_id/sku_id kosong ({int(m_id.sum())} baris; baris CSV {_contoh(m_id)})")
        if m_bad.any(): rinci.append(f"qty/harga_satuan_rp bukan angka positif ({int(m_bad.sum())} baris; baris CSV {_contoh(m_bad)})")
        if m_yatim.any(): rinci.append(f"order_id tidak ada di berkas order ({int(m_yatim.sum())} baris; baris CSV {_contoh(m_yatim)})")
        lap.galat.append(f"Unggahan item ditolak: {rasio:.0%} baris bermasalah (batas {BATAS_MASALAH:.0%}). " + "; ".join(rinci) + ".")
        return None, lap
    if m_id.any():
        lap.peringatan.append(f"{int(m_id.sum())} baris item dibuang: order_id atau sku_id kosong (baris CSV {_contoh(m_id)}).")
    m_bad_saja = m_bad & ~m_id
    if m_bad_saja.any():
        lap.peringatan.append(f"{int(m_bad_saja.sum())} baris item dibuang: qty atau harga kosong/tidak valid (baris CSV {_contoh(m_bad_saja)}).")
    if m_yatim.any():
        lap.peringatan.append(f"{int(m_yatim.sum())} baris item merujuk order_id yang tidak ada di berkas order: dibuang.")
    d = d[~(m_id | m_bad | m_yatim)]
    ada_kolom_hpp = "hpp_satuan_rp" in d.columns
    if ada_kolom_hpp:
        d["hpp_satuan_rp"] = _angka(d["hpp_satuan_rp"], rupiah=True)
        d.loc[d["hpp_satuan_rp"] < 0, "hpp_satuan_rp"] = np.nan
    else:
        d["hpp_satuan_rp"] = np.nan; lap.info.append("Kolom hpp_satuan_rp tidak ada: margin tidak dihitung.")
    d["sku_nama"] = _teks(d["sku_nama"]).fillna(d["sku_id"]) if "sku_nama" in d.columns else d["sku_id"]
    d["kategori"] = _teks(d["kategori"]).fillna(KATEGORI_KOSONG) if "kategori" in d.columns else KATEGORI_KOSONG
    d["omzet_rp"] = d["qty"] * d["harga_satuan_rp"]; d["hpp_rp"] = d["qty"] * d["hpp_satuan_rp"]
    if len(d) == 0:
        lap.galat.append("Tidak ada baris item yang valid."); return None, lap
    tanpa_hpp = d["hpp_rp"].isna()
    if ada_kolom_hpp and tanpa_hpp.any():
        om = d["omzet_rp"].sum(); cak = d.loc[~tanpa_hpp, "omzet_rp"].sum() / om * 100 if om > 0 else 0.0
        lap.peringatan.append(f"{int(tanpa_hpp.sum())} dari {len(d):,} baris item tanpa HPP valid: margin dihitung dari baris yang HPP-nya terisi "
                              f"({cak:.1f}% dari omzet).".replace(",", "."))
    lap.info.append(f"{len(d):,} baris item valid, {d['sku_id'].nunique()} SKU.".replace(",", "."))
    return d.reset_index(drop=True), lap


def apakah_sintetis(orders):
    return bool(orders["sumber_data"].astype(str).str.upper().str.contains("SINTETIS|CONTOH|DUMMY").any())


def filter_data(orders, items, cabang, tgl_awal, tgl_akhir, sku_ids=None):
    """Filter. Bila sku_ids diisi: order = yang memuat MINIMAL SATU SKU terpilih; item = hanya baris SKU terpilih."""
    o = orders
    if cabang is not None:
        o = o[o["cabang_id"].isin(list(cabang))]
    o = o[(o["tanggal"] >= pd.Timestamp(tgl_awal)) & (o["tanggal"] <= pd.Timestamp(tgl_akhir))]
    i = None
    if items is not None:
        if sku_ids:
            ids = set(items.loc[items["sku_id"].isin(list(sku_ids)), "order_id"])
            o = o[o["order_id"].isin(ids)]
        i = items[items["order_id"].isin(set(o["order_id"]))]
        if sku_ids:
            i = i[i["sku_id"].isin(list(sku_ids))]
    return o, i


def tambah_kantong(o, biaya_cabang):
    return o.assign(kantong_2m_rp=o["ongkir_diterima_rp"] - o["bayar_kurir_rp"] - biaya_cabang)


def hitung_kpi(o, i, biaya_cabang=BIAYA_CABANG_DEFAULT):
    """KPI. Margin kotor dihitung dari baris item yang hpp_satuan_rp-nya valid; cakupan_hpp_omzet_persen = porsi omzet yang HPP-nya terisi."""
    k = dict(n_order=int(len(o)), persen_gagal=None, n_status_tidak_diketahui=0, eta_rata=None, eta_median=None, kantong_rata=None, kantong_total=None,
             persen_rugi=None, jarak_rata=None, omzet=None, hpp=None, margin_rp=None, margin_persen=None, cakupan_hpp_omzet_persen=None,
             n_item_baris=0, n_item_hpp_valid=0, nilai_per_order=None)
    if len(o) == 0:
        return k
    q = tambah_kantong(o, biaya_cabang)["kantong_2m_rp"].dropna()
    g = o["gagal"].dropna()
    k["persen_gagal"] = None if g.empty else float(g.mean() * 100)
    k["n_status_tidak_diketahui"] = int(o["gagal"].isna().sum())
    eta = o["eta_menit"].dropna()
    k["eta_rata"] = None if eta.empty else float(eta.mean()); k["eta_median"] = None if eta.empty else float(eta.median())
    jr = o["jarak_rute_km"].dropna()
    k["jarak_rata"] = None if jr.empty else float(jr.mean())
    if len(q):
        k["kantong_rata"] = float(q.mean()); k["kantong_total"] = float(q.sum()); k["persen_rugi"] = float((q < 0).mean() * 100)
    if i is not None and len(i):
        omzet = float(i["omzet_rp"].sum())
        k["omzet"] = omzet; k["nilai_per_order"] = omzet / i["order_id"].nunique()
        ok = i["hpp_rp"].notna()
        k["n_item_baris"] = int(len(i)); k["n_item_hpp_valid"] = int(ok.sum())
        if omzet > 0:
            k["cakupan_hpp_omzet_persen"] = float(i.loc[ok, "omzet_rp"].sum() / omzet * 100)
        om_valid = float(i.loc[ok, "omzet_rp"].sum())
        if ok.any() and om_valid > 0:
            k["hpp"] = float(i.loc[ok, "hpp_rp"].sum())
            k["margin_rp"] = om_valid - k["hpp"]
            k["margin_persen"] = k["margin_rp"] / om_valid * 100
    return k


def tren_harian(o):
    if len(o) == 0:
        return pd.DataFrame(columns=["tanggal", "order", "gagal"])
    t = o.groupby("tanggal").agg(order=("order_id", "count"), gagal=("gagal", "sum"))
    t = t.reindex(pd.date_range(t.index.min(), t.index.max(), freq="D"), fill_value=0).rename_axis("tanggal").reset_index()
    t["order"] = t["order"].astype(int); t["gagal"] = t["gagal"].fillna(0).astype(int)
    return t


def per_cabang(o, biaya_cabang=BIAYA_CABANG_DEFAULT):
    if len(o) == 0:
        return pd.DataFrame(columns=["cabang_id", "order", "persen_gagal", "eta_rata_menit", "kantong_rata_rp", "persen_rugi"])
    q = tambah_kantong(o, biaya_cabang); q["rugi"] = (q["kantong_2m_rp"] < 0).astype(float)
    r = q.groupby("cabang_id").agg(order=("order_id", "count"), persen_gagal=("gagal", "mean"), eta_rata_menit=("eta_menit", "mean"),
                                   kantong_rata_rp=("kantong_2m_rp", "mean"), persen_rugi=("rugi", "mean")).reset_index()
    r["persen_gagal"] *= 100; r["persen_rugi"] *= 100
    return r.round(2)


def kantong_per_kelas_jarak(o, biaya_cabang=BIAYA_CABANG_DEFAULT):
    """Kantong 2M per kelas jarak. Kelas tanpa order tetap tampil dengan angka 0 (kolom order = 0 menandakan 'tidak ada data', bukan impas)."""
    q = tambah_kantong(o, biaya_cabang); q["rugi"] = (q["kantong_2m_rp"] < 0).astype(float)
    r = q.groupby("kelas_jarak").agg(order=("order_id", "count"), kantong_rata_rp=("kantong_2m_rp", "mean"), persen_rugi=("rugi", "mean")).reindex(KELAS_JARAK)
    r["order"] = r["order"].fillna(0).astype(int)
    r["kantong_rata_rp"] = r["kantong_rata_rp"].fillna(0.0)
    r["persen_rugi"] = (r["persen_rugi"] * 100).fillna(0.0)
    return r.reset_index().round(2)


def top_sku(i, n=10):
    """SKU teratas menurut omzet. Margin per SKU hanya dari baris yang HPP-nya valid (cakupan_hpp_persen = porsi omzet SKU yang HPP-nya terisi)."""
    kolom = ["sku_id", "sku_nama", "kategori", "qty", "omzet_rp", "margin_persen", "cakupan_hpp_persen"]
    if i is None or len(i) == 0:
        return pd.DataFrame(columns=kolom)
    j = i.assign(_omzet_hpp=i["omzet_rp"].where(i["hpp_rp"].notna(), 0.0))
    g = j.groupby(["sku_id", "sku_nama", "kategori"]).agg(qty=("qty", "sum"), omzet_rp=("omzet_rp", "sum"), omzet_hpp=("_omzet_hpp", "sum"),
                                                          hpp_rp=("hpp_rp", "sum")).reset_index()
    g["margin_persen"] = np.where(g["omzet_hpp"] > 0, (g["omzet_hpp"] - g["hpp_rp"]) / g["omzet_hpp"] * 100, np.nan)
    g["cakupan_hpp_persen"] = np.where(g["omzet_rp"] > 0, g["omzet_hpp"] / g["omzet_rp"] * 100, np.nan)
    return g[kolom].sort_values("omzet_rp", ascending=False).head(n).round(2).reset_index(drop=True)
