"""Text preprocessing for the intent model, used identically in training and serving.

normalize() lowercases, masks personal data, maps common chat slang to standard words and
drops punctuation. It is deterministic and idempotent. The PII patterns mirror
apps/api/src/modules/ai-gateway/mask.ts, which already masks before calling ml-api; this
second pass covers training data and any other caller. Names are only caught when the
sentence announces them ("nama saya ...").

Rerun on a dataset (run from services/ml-api):
    python -m app.preprocess ../../data-science/datasets/intent_v1.csv > preprocessed.csv
"""

import csv
import re
import sys
import unicodedata

_PII = [
    (re.compile(r"[\w.%+-]+@[\w.-]+\.[^\W\d_]{2,}"), "[email]"),
    (re.compile(r"\bord[-\s]?\d{6}[-\s]?[a-z0-9]{4}\b"), "[kode_pesanan]"),
    (re.compile(r"\+?\d(?:[\s.-]?\d){7,}"), "[nomor]"),
    (
        re.compile(r"\b(nama\s+(?:saya|aku|gue|gua)(?:\s+adalah)?|atas\s+nama|a/n)\s+[^\W\d_]+(?:\s+[^\W\d_]+)?"),
        r"\1 [nama]",
    ),
    (re.compile(r"\b(?:jln?|gg)\b\.?\s*[^,?!\n\[\]]+"), "[alamat]"),
    (re.compile(r"\b(?:jalan|gang|komplek|kompleks|perumahan|perum|blok)\b\.?\s+[^,?!\n\[\]]{0,40}?\d+[a-z]?"), "[alamat]"),
    (re.compile(r"\br[tw]\b\.?\s*\d{1,3}(?:\s*/?\s*(?:rw\b\.?\s*)?\d{1,3})?"), "[alamat]"),
]

# Written by the team. Only unambiguous short forms: a wrong mapping is worse than none.
SLANG = {
    "ga": "tidak", "gak": "tidak", "gk": "tidak", "nggak": "tidak", "ngga": "tidak",
    "enggak": "tidak", "engga": "tidak", "tdk": "tidak",
    "udah": "sudah", "udh": "sudah", "sdh": "sudah", "dah": "sudah",
    "blm": "belum", "blum": "belum",
    "gimana": "bagaimana", "gmn": "bagaimana", "gmana": "bagaimana",
    "brp": "berapa", "brapa": "berapa",
    "yg": "yang", "dgn": "dengan", "dg": "dengan", "utk": "untuk", "untk": "untuk",
    "krn": "karena", "karna": "karena", "tp": "tapi", "jg": "juga", "aja": "saja", "aj": "saja",
    "bs": "bisa", "bsa": "bisa", "sy": "saya", "gue": "saya", "gua": "saya", "gw": "saya",
    "lo": "kamu", "lu": "kamu",
    "pesenan": "pesanan", "psnan": "pesanan", "psn": "pesan",
    "sampe": "sampai", "nyampe": "sampai", "smp": "sampai",
    "dmn": "di mana", "dimana": "di mana", "kpn": "kapan", "knp": "kenapa",
    "skrg": "sekarang", "skrng": "sekarang", "bgt": "banget", "bngt": "banget",
    "min": "admin", "mimin": "admin", "ongkos kirim": "ongkir",
    "makasih": "terima kasih", "mksh": "terima kasih",
    "dapet": "dapat", "deket": "dekat", "kalo": "kalau", "klo": "kalau", "kl": "kalau",
    "trs": "terus", "trus": "terus", "dr": "dari", "pake": "pakai", "pk": "pakai",
}

_SLANG_RE = re.compile(
    r"(?<![\w\[])(" + "|".join(sorted(map(re.escape, SLANG), key=len, reverse=True)) + r")(?![\w\]])"
)
# "bangeeet" -> "banget". Letters only, so prices like 10000 keep their zeros.
_STRETCHED = re.compile(r"([a-z])\1{2,}")
_PUNCT = re.compile(r"[^\w\[\] ]+")


def mask_pii(text: str) -> str:
    """Expects lowercase text."""
    for pattern, token in _PII:
        text = pattern.sub(token, text)
    return text


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).lower()
    text = mask_pii(text)
    text = _STRETCHED.sub(r"\1", text)
    text = " ".join(_PUNCT.sub(" ", text).split())
    return _SLANG_RE.sub(lambda m: SLANG[m.group(1)], text)


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("usage: python -m app.preprocess <dataset.csv>", file=sys.stderr)
        return 2
    sys.stdout.reconfigure(encoding="utf-8", newline="")
    with open(argv[0], encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        writer = csv.DictWriter(sys.stdout, fieldnames=reader.fieldnames, lineterminator="\n")
        writer.writeheader()
        for row in reader:
            writer.writerow({**row, "text": normalize(row["text"])})
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
