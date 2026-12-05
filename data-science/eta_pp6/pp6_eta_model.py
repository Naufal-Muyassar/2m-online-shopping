# -*- coding: utf-8 -*-
"""
PP6 - Model Prediksi ETA Pengiriman (2M Sembako) - Tugas No. 15 & No. 16
DATA: SINTETIS_SIMULASI (bukan transaksi asli).

Cara pakai (Colab / VS Code):
  1. Taruh file berikut dalam satu folder (ubah DATA_DIR bila perlu):
     dataset_model_order.csv, manifest_split.json, test_ids_beku.txt, preprocessor.json
     + modul kode fitur_eta.py & eta_inferensi.py SEJAJAR dengan skrip ini.
  2. pip install -r requirements_ml_api.txt   (versi dikunci sama dgn artefak)
  3. python pp6_eta_model.py
Keluaran (folder OUT_DIR): tabel_no15_feature_engineering.csv, tabel_no16_perbandingan_model.csv,
  tabel_uji_fitur_waktu.csv, model_eta_terbaik.joblib, model_eta_meta.json,
  contoh_payload_ml_api.json, requirements_ml_api.txt, ringkasan_hasil.md
"""
import os, sys, json, hashlib
try:                                   # agar fitur_eta / eta_inferensi ter-import dari folder skrip
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
except NameError:                      # Colab/Jupyter: pastikan modul ada di folder kerja
    sys.path.insert(0, os.getcwd())
import numpy as np, pandas as pd, joblib, scipy, sklearn
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from fitur_eta import TambahFitur          # modul bersama training & ml-api (bukan kelas lokal)
from eta_inferensi import prediksi_eta     # fungsi inferensi yang sama persis dgn ml-api

DATA_DIR = "/mnt/user-data/uploads"          # Colab: "/content" atau "."
OUT_DIR = "/mnt/user-data/outputs"           # Colab: "/content/hasil"
SEED = 42
os.makedirs(OUT_DIR, exist_ok=True)
p = lambda f: os.path.join(DATA_DIR, f)

# ---------------------------------------------------------------- 1. SPLIT
df = pd.read_csv(p("dataset_model_order.csv"))
man = json.load(open(p("manifest_split.json")))
test_ids = open(p("test_ids_beku.txt")).read().split()

# Verifikasi integritas (hash) -> bukti tidak ada perubahan data/test
sha = lambda b: hashlib.sha256(b).hexdigest()
assert sha(open(p("dataset_model_order.csv"), "rb").read()) == man["sha256_dataset"], "Dataset berubah!"
assert sha("\n".join(sorted(test_ids)).encode()) == man["sha256_test_ids"], "Daftar test ID berubah!"
assert len(test_ids) == man["n_test"] and len(set(test_ids)) == len(test_ids)

test_mask = df["order_id"].isin(test_ids)
assert (test_mask == (df["split"] == "test")).all(), "Kolom split tidak cocok dgn test_ids_beku"
train, test = df[~test_mask].copy(), df[test_mask].copy()
assert len(train) == man["n_train"] and len(test) == man["n_test"]
# Urutkan menurut waktu (stabil) -> wajib untuk TimeSeriesSplit: fold validasi selalu SESUDAH fold latih
train = train.assign(_t=pd.to_datetime(train.ditugaskan_at)).sort_values("_t", kind="mergesort").drop(columns="_t")
test = test.assign(_t=pd.to_datetime(test.ditugaskan_at)).sort_values("_t", kind="mergesort").drop(columns="_t")
assert pd.to_datetime(train.ditugaskan_at).is_monotonic_increasing
# Anti-kebocoran temporal: semua train lebih awal dari semua test
assert pd.to_datetime(train.ditugaskan_at).max() < pd.to_datetime(test.ditugaskan_at).min()
assert pd.to_datetime(train.ditugaskan_at).max() == pd.Timestamp(man["maks_waktu_train"])
assert pd.to_datetime(test.ditugaskan_at).min() == pd.Timestamp(man["min_waktu_test"])
print(f"[OK] split sesuai manifest: train={len(train)}, test_beku={len(test)}")

TARGET = "target_eta_menit"
y_tr, y_te = train[TARGET].values, test[TARGET].values

def metrik(y, yhat):
    return dict(MAE=mean_absolute_error(y, yhat),
                RMSE=float(np.sqrt(mean_squared_error(y, yhat))),
                R2=r2_score(y, yhat))

# ------------------------------------------------- 2. FITUR & PREPROCESSOR
# Semua statistik (median, mean, std, kategori) HANYA dari train (di dalam Pipeline).
# Kolom turunan (jarak_log1p, berat_per_item, jam_sin, jam_cos, is_jam_puncak) dihitung ulang oleh
# TambahFitur dari input mentah -> payload API cukup berisi kolom mentah.
# Pastikan fitur waktu TambahFitur identik dgn kolom yang sudah ada di dataset
_cek = TambahFitur().fit(train).transform(train)
for c in ["jam_sin", "jam_cos", "is_jam_puncak", "jarak_log1p"]:
    assert np.allclose(_cek[c], train[c]), f"{c} TambahFitur != dataset"

FE_BASIC = ["jarak_rute_km"]                                   # sebelum rekayasa
FE_DASAR = ["jarak_rute_km", "jarak_log1p", "berat_total_kg", "berat_per_item",
            "jumlah_item", "jam", "hari_minggu"]               # jarak, berat, item, jam (linear), hari
FE_WAKTU = ["jam_sin", "jam_cos", "is_jam_puncak"]             # kandidat: jam siklikal + jam sibuk
CAT = ["klaster_motor", "cabang_id"]                           # sesuai preprocessor.json
# is_macet SENGAJA tidak dipakai: bersyarat (butuh lalu lintas real-time saat prediksi).
BIN = ["is_jam_puncak"]                                        # 0/1: tidak di-z-score

def preprocessor(num_cols, cat_cols=()):
    num = Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())])
    kontinu = [c for c in num_cols if c not in ("hari_minggu", *BIN)]
    tr = [("num", num, kontinu)]
    if "hari_minggu" in num_cols:   # hari = kategori (0..5), bukan skala berurutan
        tr.append(("hari", OneHotEncoder(categories=[list(range(6))], handle_unknown="ignore"), ["hari_minggu"]))
    biner = [c for c in num_cols if c in BIN]
    if biner:
        tr.append(("bin", "passthrough", biner))
    if cat_cols:
        tr.append(("cat", OneHotEncoder(handle_unknown="ignore"), list(cat_cols)))
    return ColumnTransformer(tr)

def buat_model(nama, num_cols, cat_cols=(), **param):
    est = {"Ridge": Ridge(alpha=1.0),
           "RandomForest": RandomForestRegressor(n_estimators=300, min_samples_leaf=5, random_state=SEED, n_jobs=-1),
           "GradientBoosting": GradientBoostingRegressor(n_estimators=200, learning_rate=0.05, max_depth=3,
                                                         subsample=0.8, random_state=SEED)}[nama]
    est.set_params(**param)
    return Pipeline([("fe", TambahFitur()),
                     ("pre", preprocessor(num_cols, cat_cols)), ("model", est)])

# ---------------------------------------- 3. BASELINE (tebak rerata train)
dummy = DummyRegressor(strategy="mean").fit(train[FE_BASIC], y_tr)
m_base = metrik(y_te, dummy.predict(test[FE_BASIC]))
b = man["acuan_baseline"]
print(f"[Baseline] MAE_test={m_base['MAE']:.3f}  RMSE={m_base['RMSE']:.3f}  R2={m_base['R2']:.3f}")
print(f"           acuan manifest (MAE train-mean): {b['eta_mae_prediksi_rerata_train']:.3f} menit")

# --------------------------------- 4. CV (TimeSeriesSplit) + UJI FITUR WAKTU
# Tuning & keputusan fitur HANYA lewat CV pada train (test beku tidak dipakai memilih apa pun).
# TimeSeriesSplit: train sudah urut waktu; tiap fold validasi = blok order SESUDAH blok latihnya
# (expanding window), konsisten dgn split train/test temporal -> tidak ada "melihat masa depan" saat tuning.
cv = TimeSeriesSplit(n_splits=5)
CV_METODE = "TimeSeriesSplit(n_splits=5), train diurutkan menurut ditugaskan_at"
cv_folds = [dict(fold=i + 1, n_latih=len(a), n_validasi=len(b_),
                 latih_s_d=str(train.ditugaskan_at.iloc[a[-1]]),
                 validasi_dari=str(train.ditugaskan_at.iloc[b_[0]]),
                 validasi_s_d=str(train.ditugaskan_at.iloc[b_[-1]]))
            for i, (a, b_) in enumerate(cv.split(train))]
for f in cv_folds:
    assert pd.Timestamp(f["latih_s_d"]) <= pd.Timestamp(f["validasi_dari"])
grids = {"Ridge": {"model__alpha": [0.1, 1, 10, 100]},
         "RandomForest": {"model__min_samples_leaf": [3, 5, 10], "model__max_depth": [None, 8]},
         "GradientBoosting": {"model__n_estimators": [150, 300], "model__learning_rate": [0.03, 0.05],
                              "model__max_depth": [2, 3]}}
SET_FITUR = {"dasar": FE_DASAR, "dasar+waktu": FE_DASAR + FE_WAKTU}

gs_hasil = {}                                  # (set_fitur, model) -> GridSearchCV
rows_w = []
for nama_set, cols in SET_FITUR.items():
    for mdl, grid in grids.items():
        gs = GridSearchCV(buat_model(mdl, cols, CAT), grid, cv=cv,
                          scoring="neg_mean_absolute_error", n_jobs=-1).fit(train, y_tr)
        gs_hasil[(nama_set, mdl)] = gs
        rows_w.append(dict(Set_fitur=nama_set, Model=mdl, CV_MAE_train=-gs.best_score_,
                           param_terbaik=json.dumps({k.split("__")[1]: v for k, v in gs.best_params_.items()})))
tw = pd.DataFrame(rows_w)
piv = tw.pivot(index="Model", columns="Set_fitur", values="CV_MAE_train")
piv["dCV_MAE_waktu"] = piv["dasar+waktu"] - piv["dasar"]
# Aturan keputusan (ditetapkan sebelum melihat test): pakai fitur waktu bila CV-MAE terbaik (lintas model)
# turun dibanding tanpa fitur waktu.
best_dasar, best_waktu = piv["dasar"].min(), piv["dasar+waktu"].min()
PAKAI_WAKTU = bool(best_waktu < best_dasar)
SET_FINAL = "dasar+waktu" if PAKAI_WAKTU else "dasar"
FE_ENG = SET_FITUR[SET_FINAL]
tw.to_csv(os.path.join(OUT_DIR, "tabel_uji_fitur_waktu.csv"), index=False)
print("\n=== Uji fitur waktu (CV-MAE train) ===\n", piv.round(4).to_string())
print(f"Keputusan: {'PAKAI' if PAKAI_WAKTU else 'TIDAK pakai'} jam_sin/jam_cos/is_jam_puncak "
      f"(CV-MAE terbaik {best_dasar:.4f} -> {best_waktu:.4f})")

# ------------------------- 5. NO. 15: SEBELUM vs SESUDAH FEATURE ENGINEERING
# Model & hyperparameter dibuat SAMA (default) agar selisih murni berasal dari fitur.
LABEL_SESUDAH = ("Sesudah: jarak+berat+item+jam+hari" + ("+jam siklikal/puncak" if PAKAI_WAKTU else "")
                 + " (rekayasa)")
rows15 = []
for mdl in ["Ridge", "GradientBoosting"]:
    for label, cols in [("Sebelum: jarak saja", FE_BASIC), (LABEL_SESUDAH, FE_ENG)]:
        pipe = buat_model(mdl, cols).fit(train, y_tr)
        rows15.append(dict(Model=mdl, Skenario=label, **metrik(y_te, pipe.predict(test))))
t15 = pd.DataFrame(rows15)
for mdl in t15.Model.unique():
    s = t15[t15.Model == mdl]
    t15.loc[s.index[1], "dMAE_vs_sebelum"] = s.MAE.iloc[1] - s.MAE.iloc[0]
    t15.loc[s.index[1], "dR2_vs_sebelum"] = s.R2.iloc[1] - s.R2.iloc[0]
t15.to_csv(os.path.join(OUT_DIR, "tabel_no15_feature_engineering.csv"), index=False)

# -------------------------------------------- 6. NO. 16: PERBANDINGAN MODEL
hasil, fitted = [], {}
hasil.append(dict(Model="Baseline (tebak rerata)", CV_MAE_train=np.nan, **m_base))
for mdl in grids:
    gs = gs_hasil[(SET_FINAL, mdl)]
    fitted[mdl] = gs.best_estimator_
    hasil.append(dict(Model=mdl, CV_MAE_train=-gs.best_score_, **metrik(y_te, gs.predict(test)),
                      param_terbaik=json.dumps({k.split("__")[1]: v for k, v in gs.best_params_.items()})))
t16 = pd.DataFrame(hasil)
t16.to_csv(os.path.join(OUT_DIR, "tabel_no16_perbandingan_model.csv"), index=False)

# Model terbaik dipilih dari CV-MAE TRAIN (bukan dari test) -> tidak ada kebocoran seleksi
terbaik = t16[t16.Model.isin(grids)].sort_values("CV_MAE_train").iloc[0].Model
best = fitted[terbaik]
print("\n=== No.15 ===\n", t15.round(3).to_string(index=False))
print("\n=== No.16 ===\n", t16.drop(columns="param_terbaik").round(3).to_string(index=False))
print(f"\nModel terbaik (CV-MAE train): {terbaik}")

# ----------- 6b. Dekomposisi selisih Ridge Tabel No.15 vs No.16 (hanya pelaporan)
# No.15 = Ridge alpha=1 tanpa kategori; No.16 = Ridge alpha hasil tuning + kategori.
# Dua hal berubah sekaligus -> pisahkan pengaruh alpha dan pengaruh kategori.
alpha_tuned = gs_hasil[(SET_FINAL, "Ridge")].best_params_["model__alpha"]
rows_d = []
for a_ in sorted({1.0, float(alpha_tuned)}):
    for kat, cc in [("tanpa kategori", ()), ("+ cabang & klaster", CAT), ("+ klaster saja", ["klaster_motor"])]:
        pipe = buat_model("Ridge", FE_ENG, cc, alpha=a_)
        cvm = -cross_val_score(pipe, train, y_tr, cv=cv, scoring="neg_mean_absolute_error").mean()
        rows_d.append(dict(alpha=a_, Kategori=kat, CV_MAE_train=cvm,
                           **metrik(y_te, pipe.fit(train, y_tr).predict(test))))
td = pd.DataFrame(rows_d)
print("\n=== Dekomposisi Ridge ===\n", td.round(3).to_string(index=False))
g = lambda a_, k, m="MAE": float(td[(td.alpha == a_) & (td.Kategori == k)][m].iloc[0])
efek_alpha = g(float(alpha_tuned), "tanpa kategori") - g(1.0, "tanpa kategori")
efek_kat = g(float(alpha_tuned), "+ cabang & klaster") - g(float(alpha_tuned), "tanpa kategori")
efek_kat_cv = (g(float(alpha_tuned), "+ cabang & klaster", "CV_MAE_train")
               - g(float(alpha_tuned), "tanpa kategori", "CV_MAE_train"))
efek_cabang = g(float(alpha_tuned), "+ cabang & klaster") - g(float(alpha_tuned), "+ klaster saja")
efek_kat_cv_a1 = g(1.0, "+ cabang & klaster", "CV_MAE_train") - g(1.0, "tanpa kategori", "CV_MAE_train")
cv_terbaik_tanpa_kat = float(td[td.Kategori == "tanpa kategori"].CV_MAE_train.min())

# ------------------------------------------------ 7. ARTEFAK & PAYLOAD API
ENDPOINT = "POST /v1/eta"          # kontrak OpenAPI v0.1
meta = dict(versi="v1.0-sintetis", model=terbaik, target=TARGET, satuan="menit",
            endpoint=ENDPOINT, cv_metode=CV_METODE,
            param_terbaik=json.loads(t16[t16.Model == terbaik].param_terbaik.iloc[0]),
            cv_mae_train=float(t16[t16.Model == terbaik].CV_MAE_train.iloc[0]),
            fitur_input=["cabang_id", "klaster_motor", "jarak_rute_km", "berat_total_kg", "jumlah_item", "jam", "hari_minggu"],
            fitur_input_opsional={"berat_total_kg": "boleh tidak dikirim/null/<=0 -> imputasi median train, berat_estimasi=1",
                                  "ditugaskan_at": "ISO 8601; dipakai HANYA untuk menurunkan jam & hari_minggu (WIB) bila keduanya/salah satunya tidak dikirim"},
            fitur_turunan_model=[c for c in FE_ENG if c not in ("jam", "hari_minggu", "jarak_rute_km",
                                                                "berat_total_kg", "jumlah_item")],
            fitur_waktu_siklikal_dipakai=PAKAI_WAKTU,
            fitur_tidak_dipakai=["is_macet (bersyarat)", "kurir_id", "ditugaskan_at (sebagai fitur langsung)"],
            eta_min_menit=1.0,
            metrik_test_beku=t16[t16.Model == terbaik][["MAE", "RMSE", "R2"]].iloc[0].to_dict(),
            baseline_test=m_base, sha256_dataset=man["sha256_dataset"],
            sklearn_versi=sklearn.__version__, modul_wajib=["fitur_eta.py", "eta_inferensi.py"],
            sumber_data="SINTETIS_SIMULASI",
            peringatan="Metrik berasal dari data simulasi; bukan akurasi operasional lapangan.")
joblib.dump(best, os.path.join(OUT_DIR, "model_eta_terbaik.joblib"))
json.dump(meta, open(os.path.join(OUT_DIR, "model_eta_meta.json"), "w"), indent=1, default=float)

# Kunci versi library utk ml-api (harus sama dgn lingkungan training artefak .joblib)
REQ = (f"# requirements ml-api - dikunci sama dgn lingkungan training model_eta_terbaik.joblib\n"
       f"scikit-learn=={sklearn.__version__}\npandas=={pd.__version__}\nnumpy=={np.__version__}\n"
       f"scipy=={scipy.__version__}\njoblib=={joblib.__version__}\n")
open(os.path.join(OUT_DIR, "requirements_ml_api.txt"), "w").write(REQ)

contoh_req = {"order_id": "ORD-99999", "cabang_id": "C03", "klaster_motor": "B", "jarak_rute_km": 2.75,
              "berat_total_kg": 7.6, "jumlah_item": 6, "jam": 9.5, "hari_minggu": 2}
contoh_res = prediksi_eta(contoh_req, best, meta)
contoh_req_null = {**contoh_req, "order_id": "ORD-99998", "berat_total_kg": None}
contoh_res_null = prediksi_eta(contoh_req_null, best, meta)
assert contoh_res_null["berat_estimasi"] == 1 and contoh_res["berat_estimasi"] == 0
json.dump({"endpoint": ENDPOINT, "kontrak": "OpenAPI v0.1",
           "request_POST_/v1/eta": contoh_req, "response": contoh_res,
           "contoh_berat_kosong": {
               "keterangan": "berat_total_kg null (atau tidak dikirim / <= 0) -> diimputasi median train "
                             f"({best.named_steps['fe'].median_berat_:.1f} kg), berat_estimasi = 1",
               "request_POST_/v1/eta": contoh_req_null, "response": contoh_res_null},
           "dipakai_oleh": ["halaman tracking (eta_menit)", "admin-web (rentang_menit, model_versi)"]},
          open(os.path.join(OUT_DIR, "contoh_payload_ml_api.json"), "w"), indent=1)
print("\nContoh respons ml-api:", json.dumps(contoh_res))
print("Contoh berat kosong  :", json.dumps(contoh_res_null))

# Cek konsistensi dgn preprocessor.json (statistik harus dari train saja)
pp = json.load(open(p("preprocessor.json")))
med = float(train.berat_total_kg.median())
assert abs(best.named_steps["fe"].median_berat_ - pp["median_berat"]) < 1e-9
Xfe = best.named_steps["fe"].transform(train)          # statistik SESUDAH imputasi berat, spt preprocessor.json
cek_pp = {"median_berat": (round(med, 1), pp["median_berat"])}
for c in pp["mean"]:
    cek_pp[f"mean_{c}"] = (float(Xfe[c].mean()), pp["mean"][c])
    cek_pp[f"std_{c}"] = (float(Xfe[c].std(ddof=0)), pp["std"][c])
cek_ok = all(abs(a - b) < 1e-6 for a, b in cek_pp.values())
assert cek_ok, {k: v for k, v in cek_pp.items() if abs(v[0] - v[1]) >= 1e-6}
print(f"median berat train={med:.1f} (preprocessor.json: {pp['median_berat']}); cek preprocessor: {'OK' if cek_ok else 'BEDA'}")

# ------------------------------------------------ 8. RINGKASAN HASIL (Markdown)
def tabel_md(d, kolom, fmt=3):
    baris = ["| " + " | ".join(kolom) + " |", "|" + "|".join(["---"] * len(kolom)) + "|"]
    for _, r in d[kolom].iterrows():
        sel = []
        for v in r:
            if isinstance(v, (float, np.floating)):
                sel.append("–" if pd.isna(v) else f"{v:.{fmt}f}")
            else:
                sel.append(str(v))
        baris.append("| " + " | ".join(sel) + " |")
    return "\n".join(baris)

t16_md = t16.copy()
t16_md["param_terbaik"] = t16_md["param_terbaik"].fillna("–").str.replace('"', "")
piv_md = piv.reset_index()[["Model", "dasar", "dasar+waktu", "dCV_MAE_waktu"]]
piv_md.columns = ["Model", "CV-MAE tanpa fitur waktu", "CV-MAE + jam_sin/jam_cos/is_jam_puncak", "Selisih"]
td_md = td.copy(); td_md["alpha"] = td_md["alpha"].map(lambda v: f"{v:g}")
mt = meta["metrik_test_beku"]
gain = 1 - mt["MAE"] / m_base["MAE"]
r15 = t15[(t15.Model == "Ridge")].iloc[1]
r16 = t16[t16.Model == "Ridge"].iloc[0]
m16 = t16[t16.Model.isin(grids)]

if PAKAI_WAKTU:
    teks_waktu = (f"CV-MAE terbaik turun dari {best_dasar:.3f} ke {best_waktu:.3f} menit, sehingga `jam_sin`, `jam_cos`, "
                  "dan `is_jam_puncak` **dipertahankan** di pipeline final.")
else:
    teks_waktu = (f"CV-MAE terbaik tidak membaik ({best_dasar:.3f} → {best_waktu:.3f} menit), sehingga fitur waktu "
                  "**tidak dipakai** di model final. Pada data sintetis ini efek jam relatif kecil dibanding jarak, "
                  "dan tambahan kolom tidak cukup memberi informasi baru untuk menutupi variansnya.")

def tanda(v):
    return f"{v:+.3f}"

md = f"""# Ringkasan Hasil PP6 — Model Prediksi ETA Pengiriman (2M Sembako)

> **Sumber data: `SINTETIS_SIMULASI`** — semua angka di bawah berasal dari data simulasi, bukan transaksi asli.
> Versi model: `{meta['versi']}` · Endpoint ml-api: `{ENDPOINT}` (OpenAPI v0.1) · scikit-learn `{sklearn.__version__}`

## 1. Pembagian data & validasi
- Split temporal sesuai `manifest_split.json`: **train = {len(train)}** order (s.d. {man['maks_waktu_train']}), **test beku = {len(test)}** order (mulai {man['min_waktu_test']}).
- Integritas diverifikasi dengan SHA-256 dataset & daftar `test_ids_beku.txt` (cocok dengan manifest).
- Preprocessor (imputasi median berat → `berat_per_item`, z-score, one-hot) di-fit **hanya pada train** di dalam `Pipeline`, lewat kelas `TambahFitur` di modul `fitur_eta.py` yang juga di-import oleh ml-api. Cek terhadap `preprocessor.json`: **{'cocok' if cek_ok else 'TIDAK cocok'}** (median berat train = {med:.1f} kg).
- Validasi silang untuk tuning dan keputusan fitur: **{CV_METODE}** (expanding window). Test beku tidak dipakai untuk memilih fitur, model, maupun hyperparameter.

| Fold | n latih | n validasi | Latih s.d. | Validasi dari | Validasi s.d. |
|---|---|---|---|---|---|
""" + "\n".join(f"| {f['fold']} | {f['n_latih']} | {f['n_validasi']} | {f['latih_s_d']} | {f['validasi_dari']} | {f['validasi_s_d']} |" for f in cv_folds) + f"""

## 2. Uji fitur waktu siklikal (`jam_sin`, `jam_cos`, `is_jam_puncak`)
`jam` linear tetap dipakai; ketiga fitur ini diuji sebagai tambahan (rumus sama dengan kamus data, dihitung di `TambahFitur` sehingga payload API cukup mengirim `jam`). Setiap model di-tuning ulang dengan dan tanpa fitur waktu, lalu dibandingkan CV-MAE terbaiknya:

{tabel_md(piv_md, list(piv_md.columns))}

Aturan keputusan (ditetapkan sebelum melihat test beku): pakai fitur waktu bila CV-MAE terbaik lintas model turun. {teks_waktu}

## 3. Tabel No. 15 — Sebelum vs sesudah feature engineering (test beku)
Model dan hyperparameter dibuat sama (default: Ridge `alpha=1`), sehingga selisih hanya berasal dari fitur. Fitur kategori (cabang, klaster motor) belum dipakai di sini.

{tabel_md(t15, ['Model', 'Skenario', 'MAE', 'RMSE', 'R2', 'dMAE_vs_sebelum', 'dR2_vs_sebelum'])}

MAE dan RMSE dalam menit; dMAE negatif = galat turun (lebih baik).

## 4. Tabel No. 16 — Perbandingan model (fitur final + kategori)

{tabel_md(t16_md, ['Model', 'CV_MAE_train', 'MAE', 'RMSE', 'R2', 'param_terbaik'])}

- `CV_MAE_train` = rerata MAE pada fold validasi TimeSeriesSplit (dasar pemilihan model). MAE/RMSE/R2 = test beku.
- **Model terpilih: {terbaik}** (CV-MAE train terendah = {meta['cv_mae_train']:.3f} menit). Pada test beku: MAE {mt['MAE']:.3f} menit, RMSE {mt['RMSE']:.3f}, R² {mt['R2']:.3f} — galat turun {gain:.0%} dibanding baseline tebak rerata (MAE {m_base['MAE']:.3f}).
- Model dengan MAE test terendah adalah {m16.sort_values('MAE').iloc[0].Model} ({m16.MAE.min():.3f}); selisih antarmodel hanya {m16.MAE.max() - m16.MAE.min():.3f} menit. Pilihan **tetap** mengikuti CV-MAE train agar test beku tidak ikut dipakai memilih model (menghindari kebocoran seleksi).
- **Mengapa Ridge di Tabel No. 16 (MAE {r16.MAE:.3f}) tidak lebih baik daripada di Tabel No. 15 (MAE {r15.MAE:.3f})?** Ini **bukan** tanda bahwa fitur tambahan merusak model. Ada dua hal yang berbeda sekaligus: (a) `alpha` naik dari 1 ke {alpha_tuned:g} hasil tuning CV, dan (b) fitur kategori `cabang_id` + `klaster_motor` ikut masuk. Dekomposisinya (Ridge, fitur final):

{tabel_md(td_md, ['alpha', 'Kategori', 'CV_MAE_train', 'MAE', 'RMSE', 'R2'])}

  - Efek `alpha` {alpha_tuned:g} vs 1 (keduanya tanpa kategori) pada MAE test: **{tanda(efek_alpha)}** menit{' — inilah penyumbang utama selisih' if abs(efek_alpha) > abs(efek_kat) else ''}.
  - Efek menambah kategori pada `alpha` {alpha_tuned:g}: **{tanda(efek_kat)}** menit di test ({'sedikit membaik' if efek_kat < 0 else 'sedikit memburuk'}), **{tanda(efek_kat_cv)}** menit di CV; khusus `cabang_id`: **{tanda(efek_cabang)}** menit di test.
  - Kaitannya dengan `cabang_id`: pada `alpha=1`, menambah kategori {'memperburuk' if efek_kat_cv_a1 > 0 else 'mengubah'} CV-MAE sebesar **{tanda(efek_kat_cv_a1)}** menit. `cabang_id` (C01..C07) di data sintetis masih kode dummy tanpa variasi kecepatan wilayah yang nyata, sehingga 7 kolom one-hot-nya lebih banyak menambah noise daripada informasi. Tuning CV merespons dengan regularisasi lebih kuat (`alpha` {alpha_tuned:g}), dan regularisasi itu ikut mengecilkan koefisien fitur yang berguna. Jadi selisih Tabel 15 → 16 adalah efek tidak langsung dari kategori dummy lewat `alpha`, bukan karena fitur tambahan merusak prediksi.
  - Sebagai pembanding, Ridge tanpa kategori mencapai CV-MAE {cv_terbaik_tanpa_kat:.3f} (vs {r16.CV_MAE_train:.3f} dengan kategori). Kategori **tetap dipertahankan** di pipeline agar kontrak input `{ENDPOINT}` sudah siap saat master cabang asli dari IT Pusat terhubung; begitu data cabang asli tersedia, pengaruhnya perlu dievaluasi ulang.
  - Semua selisih di atas paling besar {max(map(abs, [efek_alpha, efek_kat, efek_cabang, efek_kat_cv_a1])):.3f} menit (≈ {max(map(abs, [efek_alpha, efek_kat, efek_cabang, efek_kat_cv_a1])) * 60:.0f} detik), jauh di bawah RMSE ±{mt['RMSE']:.1f} menit, jadi secara praktis setara.
- Catatan: ada order dengan `ditugaskan_at` sama persis; TimeSeriesSplit membagi menurut urutan baris, sehingga beberapa batas fold bisa jatuh di antara order bermenit sama. Dampaknya kecil karena order tidak saling bergantung.

## 5. Kontrak ml-api `{ENDPOINT}`
Inferensi memakai `eta_inferensi.prediksi_eta()` (fungsi yang sama dipakai skrip ini untuk membuat contoh), dengan model dimuat lewat `muat_artefak()`. `fitur_eta.py` wajib ada di ml-api karena `.joblib` merujuk `fitur_eta.TambahFitur`.

| Skenario | Request | Response |
|---|---|---|
| Berat tercatat | `{json.dumps(contoh_req)}` | `{json.dumps(contoh_res)}` |
| Berat kosong | `{json.dumps(contoh_req_null)}` | `{json.dumps(contoh_res_null)}` |

Aturan kasus tepi:
- `berat_total_kg` tidak dikirim, `null`, `""`, atau `<= 0` → dianggap kosong, diimputasi median train ({best.named_steps['fe'].median_berat_:.1f} kg), `berat_estimasi = 1`.
- `jam` dan/atau `hari_minggu` tidak dikirim → diturunkan dari `ditugaskan_at` (ISO 8601). Timestamp ber-zona waktu (mis. `...Z`) dikonversi ke WIB dulu; timestamp tanpa zona dianggap WIB.
- ETA dan batas bawah `rentang_menit` tidak pernah di bawah **1,0 menit**.
- Field wajib hilang, tipe tidak valid, `jarak_rute_km <= 0`, `jumlah_item < 1`, atau `jam`/`hari_minggu` di luar rentang → `PayloadTidakValid` (ml-api membalas HTTP 422). Seluruh kasus ini diuji di `uji_eta_inferensi.py`.
- `rentang_menit` = ETA ± RMSE test beku (perkiraan kasar, bukan interval prediksi terkalibrasi).
- Versi library dikunci di `requirements_ml_api.txt` (scikit-learn `{sklearn.__version__}`, sama dengan `sklearn_versi` di `model_eta_meta.json`) untuk mencegah `InconsistentVersionWarning` atau perilaku unpickling yang berbeda.

## 6. Keterbatasan data `SINTETIS_SIMULASI`
1. **Bukan data lapangan.** Data dibangkitkan oleh generator simulasi; MAE/RMSE/R² di atas mengukur seberapa baik model mempelajari aturan generator, **bukan** akurasi operasional ETA kurir 2M Sembako. Model wajib dilatih ulang dan dievaluasi ulang dengan log transaksi asli sebelum dipakai untuk keputusan.
2. **Pola buatan generator.** Menurut kamus data, `jumlah_item` hanya berkorelasi dengan berat dan tidak memengaruhi waktu; pola mingguan permintaan (Senin ≈ 2× hari lain) adalah artefak pemindahan order Minggu ke Senin. Pengaruh jam sibuk dalam data ini juga buatan generator. Kontribusi fitur seperti ini tidak boleh ditafsirkan sebagai perilaku nyata.
3. **Rentang waktu pendek.** Data hanya mencakup 2026-12-01 s.d. 2027-01-25 (± 8 minggu); test beku ± 2 minggu terakhir. Musiman (Ramadan, hujan, tanggal gajian) belum terwakili.
4. **Fitur yang sengaja tidak dipakai.** `is_macet` tidak dipakai karena hanya sah bila ada sumber lalu lintas real-time saat prediksi; `kurir_id` tidak dipakai (kurir baru tanpa riwayat). Di lapangan, kemacetan kemungkinan besar penyumbang galat terbesar.
5. **Kode cabang dummy.** `cabang_id` C01..C07 masih dummy (menunggu master cabang IT Pusat); cabang baru di produksi akan di-one-hot sebagai semua nol.
6. **Berat kosong.** {int(df.berat_total_kg.isna().sum())} dari {len(df)} order tidak punya berat dan diimputasi median train; ETA untuk order seperti ini ditandai `berat_estimasi = 1`.
"""
open(os.path.join(OUT_DIR, "ringkasan_hasil.md"), "w", encoding="utf-8").write(md)
print(f"\n[OK] Semua keluaran ditulis ke {OUT_DIR}")
