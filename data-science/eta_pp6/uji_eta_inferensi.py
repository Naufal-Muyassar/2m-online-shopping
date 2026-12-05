# -*- coding: utf-8 -*-
"""Uji kasus tepi eta_inferensi.prediksi_eta() untuk ml-api POST /v1/eta.
Jalankan di proses BARU (seperti ml-api): python uji_eta_inferensi.py <folder_artefak>"""
import sys, warnings
from eta_inferensi import muat_artefak, prediksi_eta, PayloadTidakValid

warnings.simplefilter("error", UserWarning)        # versi sklearn beda -> gagal
folder = sys.argv[1] if len(sys.argv) > 1 else "."
model, meta = muat_artefak(folder)

# .joblib harus merujuk fitur_eta.TambahFitur, bukan __main__.TambahFitur
raw = open(f"{folder}/model_eta_terbaik.joblib", "rb").read()
assert b"fitur_eta" in raw and b"__main__" not in raw, "artefak tidak merujuk modul fitur_eta"

dasar = {"order_id": "T", "cabang_id": "C03", "klaster_motor": "B", "jarak_rute_km": 2.75,
         "berat_total_kg": 7.6, "jumlah_item": 6, "jam": 9.5, "hari_minggu": 2}
ref = prediksi_eta(dasar, model, meta)
null = prediksi_eta({**dasar, "berat_total_kg": None}, model, meta)
kasus = {
    "berat tidak dikirim (omitted)": ({k: v for k, v in dasar.items() if k != "berat_total_kg"}, null),
    "berat = 0": ({**dasar, "berat_total_kg": 0}, null),
    "berat negatif": ({**dasar, "berat_total_kg": -3}, null),
    "berat string kosong": ({**dasar, "berat_total_kg": ""}, null),
    "berat string angka '7.6'": ({**dasar, "berat_total_kg": "7.6"}, ref),
    # Rabu 2027-01-13 09:30 WIB, tanpa jam/hari
    "ditugaskan_at WIB tanpa zona": ({**{k: v for k, v in dasar.items() if k not in ("jam", "hari_minggu")},
                                      "ditugaskan_at": "2027-01-13T09:30:00"}, ref),
    "ditugaskan_at UTC (Z) -> WIB": ({**{k: v for k, v in dasar.items() if k not in ("jam", "hari_minggu")},
                                      "ditugaskan_at": "2027-01-13T02:30:00Z"}, ref),
    "ditugaskan_at +07:00, jam=null": ({**dasar, "jam": None, "ditugaskan_at": "2027-01-13T09:30:00+07:00"}, ref),
    "jam dikirim + ditugaskan_at (jam menang)": ({**dasar, "ditugaskan_at": "2027-01-13T15:00:00"}, ref),
}
for nama, (payload, harap) in kasus.items():
    r = prediksi_eta(payload, model, meta)
    ok = r["eta_menit"] == harap["eta_menit"] and r["berat_estimasi"] == harap["berat_estimasi"]
    print(f"[{'OK' if ok else 'GAGAL'}] {nama}: eta={r['eta_menit']} est={r['berat_estimasi']}")
    assert ok

# Batas bawah ETA 1,0 menit: model tiruan yang mengeluarkan angka negatif
class ModelNegatif:
    def predict(self, X): return [-4.2]
ekstrem = prediksi_eta(dasar, ModelNegatif(), meta)
assert ekstrem["eta_menit"] == 1.0 and ekstrem["rentang_menit"][0] == 1.0
print(f"[OK] floor ETA: prediksi -4.2 -> {ekstrem['eta_menit']} {ekstrem['rentang_menit']}")
pendek = prediksi_eta({**dasar, "jarak_rute_km": 0.3, "berat_total_kg": 2, "jumlah_item": 1, "jam": 13}, model, meta)
print(f"[OK] order terpendek yg wajar (0,3 km): eta={pendek['eta_menit']} {pendek['rentang_menit']}")

# Payload tidak valid -> PayloadTidakValid (HTTP 422)
salah = {"cabang_id hilang": {k: v for k, v in dasar.items() if k != "cabang_id"},
         "jam & ditugaskan_at hilang": {k: v for k, v in dasar.items() if k != "jam"},
         "ditugaskan_at rusak": {**{k: v for k, v in dasar.items() if k != "jam"}, "ditugaskan_at": "kemarin"},
         "berat bukan angka": {**dasar, "berat_total_kg": "berat"},
         "jarak negatif": {**dasar, "jarak_rute_km": -50},
         "jumlah_item 0": {**dasar, "jumlah_item": 0},
         "hari_minggu 9": {**dasar, "hari_minggu": 9},
         "berat Infinity": {**dasar, "berat_total_kg": float("inf")},
         "ditugaskan_at NaT": {**{k: v for k, v in dasar.items() if k not in ("jam", "hari_minggu")}, "ditugaskan_at": "NaT"},
         "jumlah_item boolean": {**dasar, "jumlah_item": True},
         "hari_minggu pecahan": {**dasar, "hari_minggu": 2.5},
         "payload bukan dict": [1, 2, 3]}
for nama, payload in salah.items():
    try:
        prediksi_eta(payload, model, meta); raise AssertionError(nama)
    except PayloadTidakValid as e:
        print(f"[OK] 422 {nama}: {e}")
print("\nSemua uji lolos.")
