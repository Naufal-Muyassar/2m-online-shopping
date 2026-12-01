import pytest

from app.preprocess import normalize


def test_lowercase_slang_and_punctuation():
    assert normalize("Min, ongkos kirim BRP ya?? Gak mahal kan") == "admin ongkir berapa ya tidak mahal kan"
    assert normalize("lamaaaa bangeeet") == "lama banget"


def test_slang_only_matches_whole_words():
    assert normalize("gabus dan gula") == "gabus dan gula"


@pytest.mark.parametrize(
    ("text", "token", "secret"),
    [
        ("hubungi 0812-3456-7890 ya", "[nomor]", "3456"),
        ("email saya budi@contoh.test", "[email]", "contoh"),
        ("cek ORD-261201-AB12 dong", "[kode_pesanan]", "261201"),
        ("nama saya Budi Santoso", "[nama]", "budi"),
        ("antar ke jl. Mawar no 5, bisa?", "[alamat]", "mawar"),
    ],
)
def test_masks_pii(text, token, secret):
    out = normalize(text)
    assert token in out
    assert secret not in out


def test_keeps_prices_and_node_tokens():
    assert normalize("harga 10000 untuk [nama]") == "harga 10000 untuk [nama]"


@pytest.mark.parametrize("text", ["Gimana ya, pesenan sy blm nyampe!", "wa 081234567890", "jalan blok 3 rt 02/05"])
def test_idempotent(text):
    assert normalize(normalize(text)) == normalize(text)
