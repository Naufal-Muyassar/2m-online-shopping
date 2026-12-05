# -*- coding: utf-8 -*-
"""
eta_inferensi.py - Fungsi inferensi ETA untuk ml-api (POST /v1/eta), 2M Sembako PP6.
DATA LATIH: SINTETIS_SIMULASI.
"""
import json
import os
import warnings

import numpy as np
import pandas as pd
import joblib

from fitur_eta import TambahFitur  # noqa: F401  (wajib ter-import agar unpickle model berhasil)

ZONA_WAKTU = "Asia/Jakarta"   # WIB, sesuai kamus data (ditugaskan_at dalam WIB)
ETA_MIN = 1.0                 # batas bawah ETA & rentang (menit)
WAJIB = ["cabang_id", "klaster_motor", "jarak_rute_km", "jumlah_item"]


class PayloadTidakValid(ValueError):
    """Payload tidak bisa diproses -> ml-api sebaiknya membalas HTTP 422."""


def muat_artefak(folder):
    """Muat model + meta; peringatkan bila versi scikit-learn berbeda dari saat training."""
    import sklearn
    model = joblib.load(os.path.join(folder, "model_eta_terbaik.joblib"))
    with open(os.path.join(folder, "model_eta_meta.json"), encoding="utf-8") as f:
        meta = json.load(f)
    if meta.get("sklearn_versi") and meta["sklearn_versi"] != sklearn.__version__:
        warnings.warn(
            f"scikit-learn {sklearn.__version__} != versi training {meta['sklearn_versi']}; "
            "pasang versi yang sama (requirements_ml_api.txt)."
        )
    return model, meta


def _kosong(v):
    if v is None:
        return True
    if isinstance(v, (list, dict, tuple, set)):
        raise PayloadTidakValid(f"tipe nilai tidak didukung: {type(v).__name__}")
    if isinstance(v, float) and np.isnan(v):
        return True
    if isinstance(v, str) and not v.strip():
        return True
    return False


def _angka_valid(v, nama):
    if isinstance(v, bool):
        raise PayloadTidakValid(f"{nama} tidak boleh boolean: {v!r}")
    try:
        x = float(v)
    except (ValueError, TypeError) as e:
        raise PayloadTidakValid(f"{nama} bukan angka: {v!r}") from e
    if not np.isfinite(x):
        raise PayloadTidakValid(f"{nama} harus angka berhingga (bukan NaN/Inf): {v!r}")
    return x


def siapkan_payload(payload):
    """Normalisasi payload API -> (dict siap model, berat_estimasi 0/1)."""
    if not isinstance(payload, dict):
        raise PayloadTidakValid("payload harus berupa objek JSON (dict)")
    p = dict(payload)

    hilang = [k for k in WAJIB if _kosong(p.get(k))]
    if hilang:
        raise PayloadTidakValid(f"field wajib kosong/tidak dikirim: {', '.join(hilang)}")

    for k in ("cabang_id", "klaster_motor"):
        if not isinstance(p[k], str):
            raise PayloadTidakValid(f"{k} harus berupa string: {p[k]!r}")
        p[k] = p[k].strip()

    # Turunkan jam & hari_minggu dari ditugaskan_at (ISO 8601) bila tidak dikirim
    if _kosong(p.get("jam")) or _kosong(p.get("hari_minggu")):
        if _kosong(p.get("ditugaskan_at")):
            raise PayloadTidakValid("kirim jam + hari_minggu, atau ditugaskan_at (ISO 8601)")
        if not isinstance(p["ditugaskan_at"], str):
            raise PayloadTidakValid(f"ditugaskan_at harus string ISO 8601: {p['ditugaskan_at']!r}")
        try:
            ts = pd.Timestamp(p["ditugaskan_at"])
        except (ValueError, TypeError) as e:
            raise PayloadTidakValid(f"ditugaskan_at bukan ISO 8601: {p['ditugaskan_at']!r}") from e
        if pd.isna(ts):
            raise PayloadTidakValid(f"ditugaskan_at bukan ISO 8601 valid: {p['ditugaskan_at']!r}")
        if ts.tzinfo is not None:            # mis. "...Z" (UTC) -> jam lokal WIB
            ts = ts.tz_convert(ZONA_WAKTU)
        if _kosong(p.get("jam")):
            p["jam"] = ts.hour + ts.minute / 60.0 + ts.second / 3600.0
        if _kosong(p.get("hari_minggu")):
            p["hari_minggu"] = int(ts.dayofweek)

    # berat_total_kg: tidak dikirim / null / "" / <= 0 -> kosong -> diimputasi median train
    berat_raw = p.get("berat_total_kg")
    if _kosong(berat_raw):
        berat = np.nan
    else:
        berat = _angka_valid(berat_raw, "berat_total_kg")
        if berat <= 0:
            berat = np.nan
    est = int(np.isnan(berat))
    p["berat_total_kg"] = berat

    p["jarak_rute_km"] = _angka_valid(p["jarak_rute_km"], "jarak_rute_km")
    p["jumlah_item"] = _angka_valid(p["jumlah_item"], "jumlah_item")
    p["jam"] = _angka_valid(p["jam"], "jam")

    hari_float = _angka_valid(p["hari_minggu"], "hari_minggu")
    if not hari_float.is_integer():
        raise PayloadTidakValid(f"hari_minggu harus bilangan bulat 0-6: {p['hari_minggu']!r}")
    p["hari_minggu"] = int(hari_float)

    if p["jarak_rute_km"] <= 0:
        raise PayloadTidakValid(f"jarak_rute_km harus > 0: {p['jarak_rute_km']}")
    if p["jumlah_item"] < 1:
        raise PayloadTidakValid(f"jumlah_item harus >= 1: {p['jumlah_item']}")
    if not 0 <= p["jam"] < 24 or not 0 <= p["hari_minggu"] <= 6:
        raise PayloadTidakValid("jam harus 0-24 dan hari_minggu 0 (Senin) - 6 (Minggu)")
    return p, est


def prediksi_eta(payload, model, meta, rmse=None):
    """Prediksi ETA satu order. rentang = ETA ± RMSE test beku, dipotong bawah di ETA_MIN."""
    rmse = rmse if rmse is not None else meta["metrik_test_beku"]["RMSE"]
    p, est = siapkan_payload(payload)
    eta = max(float(model.predict(pd.DataFrame([p]))[0]), ETA_MIN)
    return {
        "order_id": p.get("order_id"),
        "eta_menit": round(eta, 1),
        "rentang_menit": [round(max(eta - rmse, ETA_MIN), 1), round(eta + rmse, 1)],
        "berat_estimasi": est,
        "model_versi": meta["versi"],
        "sumber_data": "SINTETIS_SIMULASI",
    }
