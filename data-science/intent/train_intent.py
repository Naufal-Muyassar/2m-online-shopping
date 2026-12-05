import csv
import os
import random
from collections import defaultdict
import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, accuracy_score
from sklearn.pipeline import Pipeline

DATASET_PATH = "data-science/datasets/intent_v0_raw.csv"
MODEL_DIR = "services/ml-api/models"
MODEL_PATH = os.path.join(MODEL_DIR, "intent_model_v0.joblib")
MODEL_VERSION = "intent-2026.11.0"

# 1. Baca dataset dari CSV
rows = []
with open(DATASET_PATH, mode="r", encoding="utf-8") as f:
    reader = csv.DictReader(f)
    for row in reader:
        rows.append(row)

# 2. Split 70/30 per kelas berdasarkan group_id (anti data-leakage sesuai data_dictionary.md)
random.seed(42)
class_groups = defaultdict(set)
for r in rows:
    class_groups[r["intent"]].add(r["group_id"])

test_groups = set()
for intent, groups in class_groups.items():
    sorted_groups = sorted(list(groups))
    random.shuffle(sorted_groups)
    n_test = max(1, round(len(sorted_groups) * 0.3))
    test_groups.update(sorted_groups[:n_test])

X_train, y_train, X_test, y_test = [], [], [], []
for r in rows:
    if r["group_id"] in test_groups:
        X_test.append(r["text"])
        y_test.append(r["intent"])
    else:
        X_train.append(r["text"])
        y_train.append(r["intent"])

# 3. Bangun & latih pipeline model ringan (CPU-friendly)
pipeline = Pipeline([
    ("tfidf", TfidfVectorizer(ngram_range=(1, 2), lowercase=True)),
    ("clf", LogisticRegression(max_iter=1000, C=2.0, random_state=42))
])
pipeline.fit(X_train, y_train)

# 4. Evaluasi performa model pada data test
y_pred = pipeline.predict(X_test)
acc = accuracy_score(y_test, y_pred)

print("=== EVALUASI MODEL INTENT BASELINE ===")
print(f"Model Version : {MODEL_VERSION}")
print(f"Jumlah Train  : {len(X_train)} baris | Jumlah Test: {len(X_test)} baris")
print(f"Akurasi Test  : {acc:.2%}\n")
print(classification_report(y_test, y_pred, zero_division=0))

# 5. Simpan artefak model ke folder services/ml-api/models/
os.makedirs(MODEL_DIR, exist_ok=True)
artifact = {
    "model_version": MODEL_VERSION,
    "pipeline": pipeline,
    "classes": list(pipeline.classes_)
}
joblib.dump(artifact, MODEL_PATH)
print(f"[SUKSES] File model tersimpan di: {MODEL_PATH}\n")

# 6. Simulasi uji prediksi cepat (tanpa web/server)
sample_queries = [
    "pesanan beras saya udah dikirim belum min?",
    "ongkir ke jatibening kena berapa rupiah?",
    "minyak goreng 2 liter masih ada stok?",
    "toko buka sampai jam berapa malam?",
    "telur yang nyampe pecah semua nih",
    "resep bikin nasi goreng yang enak gimana?"
]

print("=== CONTOH HASIL PREDIKSI LOKAL ===")
for q in sample_queries:
    probs = pipeline.predict_proba([q])[0]
    best_idx = probs.argmax()
    intent_pred = pipeline.classes_[best_idx]
    conf = probs[best_idx]
    print(f"Input  : {q}")
    print(f"Output : intent='{intent_pred}' | confidence={conf:.2f} | version='{MODEL_VERSION}'\n")