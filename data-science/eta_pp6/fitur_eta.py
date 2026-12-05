# -*- coding: utf-8 -*-
"""
fitur_eta.py - Langkah rekayasa fitur bersama untuk model ETA PP6 (2M Sembako).

Simpan file ini SEJAJAR dengan pp6_eta_model.py (training) dan handler ml-api (inferensi).
Kelas ini wajib bisa di-import dengan nama modul yang sama (`fitur_eta`) di kedua tempat,
karena joblib menyimpan referensi `fitur_eta.TambahFitur` di dalam model_eta_terbaik.joblib.

Sesuai kamus_data_model.csv & preprocessor.json:
- berat_total_kg kosong diimputasi median TRAIN (dipelajari saat fit), baru berat_per_item dihitung;
- jam_sin / jam_cos = jam sebagai siklus 24 jam; is_jam_puncak = 1 bila 07-10 atau 15-18.
"""
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin


class TambahFitur(BaseEstimator, TransformerMixin):
    def fit(self, X, y=None):
        self.median_berat_ = float(X["berat_total_kg"].median())
        return self

    def transform(self, X):
        X = X.copy()
        X["berat_total_kg"] = X["berat_total_kg"].astype(float).fillna(self.median_berat_)
        X["jarak_log1p"] = np.log1p(X["jarak_rute_km"])
        X["berat_per_item"] = X["berat_total_kg"] / X["jumlah_item"].clip(lower=1)
        # Fitur waktu (rumus sama persis dgn kolom di dataset_model_order.csv)
        jam = X["jam"].astype(float)
        X["jam_sin"] = np.sin(2 * np.pi * jam / 24)
        X["jam_cos"] = np.cos(2 * np.pi * jam / 24)
        X["is_jam_puncak"] = (((jam >= 7) & (jam < 10)) | ((jam >= 15) & (jam < 18))).astype(int)
        return X
