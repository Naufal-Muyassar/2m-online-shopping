import json
import logging
import shutil
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.schemas.intent import IntentResponse
from app.services.chat import (
    ANSWER_MAX,
    GREETING_REPLIES,
    IDENTITY_REPLIES,
    REFUSALS,
    THANKS_REPLIES,
    extract_answer,
    pick,
)
from app.services.rag import DEFAULT_T_RET, Thresholds, build_knowledge_base, load_thresholds
from eval import run_eval

FIXTURES = Path(__file__).parent / "fixtures" / "knowledge"
HEADERS = {"X-Internal-Key": "test-key"}
BRANCH = "11111111-1111-4111-8111-111111111111"


class FakeIntent:
    version = "intent-test"

    def __init__(self, intent: str = "info_umum", confidence: float = 0.9) -> None:
        self.intent, self.confidence, self.seen = intent, confidence, []

    def predict(self, text: str) -> IntentResponse:
        self.seen.append(text)
        return IntentResponse(
            intent=self.intent, confidence=self.confidence, alternatives=[], model_version=self.version
        )


def make_app(knowledge_dir: Path = FIXTURES):
    return create_app(Settings(internal_key="test-key", model_dir=Path("no-model-here"), knowledge_dir=knowledge_dir))


def make_client(knowledge_dir: Path = FIXTURES, intent: FakeIntent | None = None) -> TestClient:
    app = make_app(knowledge_dir)
    if app.state.chat is not None:
        app.state.chat = replace(app.state.chat, intent_model=intent or FakeIntent())
    return TestClient(app)


@pytest.fixture(scope="module")
def client() -> TestClient:
    return make_client()


def ask(client: TestClient, message: str = "ongkir dihitung bagaimana", **extra):
    return client.post("/v1/chat", json={"message": message, **extra}, headers=HEADERS)


def assert_refusal(body: dict):
    assert body["answer"] in REFUSALS
    assert body["sources"] == []
    assert body["intent"] == "di_luar_konteks"
    assert body["fallback_used"] is False


def test_answers_from_the_top_passage_in_the_contract_shape(client):
    res = ask(client)
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {"answer", "intent", "sources", "fallback_used", "usage", "model_version"}
    assert body["answer"] == (
        "Ongkir dihitung dari jarak rute dan berat pesanan. "
        "Totalnya tampil di halaman checkout sebelum kamu membayar."
    )
    assert body["sources"] == [{"id": "ongkir#cara-menghitung-ongkir", "title": "Cara menghitung ongkir"}]
    assert body["fallback_used"] is True
    assert body["intent"] == "info_umum"
    assert body["model_version"] == "intent-test"
    usage = body["usage"]
    assert usage.pop("latency_ms") >= 0
    assert usage == {
        "model": "extractive",
        "prompt_version": "none",
        "input_tokens": 0,
        "output_tokens": 0,
        "cached": False,
    }


@pytest.mark.parametrize("message", ["zzzz qqqq xxxx", "   "])
def test_low_retrieval_score_is_refused(client, message):
    res = ask(client, message)
    assert res.status_code == 200
    assert_refusal(res.json())


def test_confident_out_of_scope_intent_is_refused():
    assert_refusal(ask(make_client(intent=FakeIntent("di_luar_konteks", 0.6))).json())


def test_unsure_out_of_scope_intent_still_goes_to_retrieval():
    body = ask(make_client(intent=FakeIntent("di_luar_konteks", 0.59))).json()
    assert body["sources"][0]["id"] == "ongkir#cara-menghitung-ongkir"


def test_answers_without_an_intent_model():
    body = ask(TestClient(make_app())).json()
    assert (body["intent"], body["model_version"]) == ("info_umum", "none")
    assert body["sources"]


@pytest.mark.parametrize(
    "payload",
    [
        {"message": "a" * 501},
        {"message": "halo", "history": [{"role": "user", "text": "a" * 1001}]},
        {"message": "a" * 70_000},
    ],
)
def test_too_long_input_is_413_before_any_work(payload):
    intent = FakeIntent()
    res = make_client(intent=intent).post("/v1/chat", json=payload, headers=HEADERS)
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "AI_INPUT_TOO_LONG"
    assert intent.seen == []


def test_limits_themselves_are_accepted(client):
    history = [{"role": "assistant", "text": "a" * 1000}] * 6
    assert ask(client, "a" * 500, history=history).status_code == 200


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"message": ""},
        {"message": "halo", "user_id": "1"},
        {"message": "halo", "history": [{"role": "system", "text": "x"}]},
        {"message": "halo", "history": [{"role": "user", "text": "x"}] * 7},
        {"message": "halo", "context": {"branch_id": "bukan-uuid"}},
    ],
)
def test_rejects_an_invalid_body(client, payload):
    res = client.post("/v1/chat", json=payload, headers=HEADERS)
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_needs_the_internal_key(client):
    assert client.post("/v1/chat", json={"message": "halo"}).status_code == 401


def test_personal_data_is_masked_before_processing_and_never_logged(caplog):
    intent = FakeIntent()
    client = make_client(intent=intent)
    message = "nama saya Budi Santoso, hp 081234567890, email budi@contoh.com, ongkir dihitung bagaimana"
    with caplog.at_level(logging.INFO):
        res = ask(client, message)
    assert res.status_code == 200
    secrets = ["budi", "santoso", "081234567890", "contoh.com"]
    assert not any(s in intent.seen[0] for s in secrets)
    assert "[nama]" in intent.seen[0] and "[nomor]" in intent.seen[0]
    assert "chat decision=" in caplog.text
    assert not any(s in caplog.text.lower() for s in [*secrets, "ongkir dihitung"])


def test_branch_passages_are_only_visible_to_their_branch(client):
    def source_ids(**extra) -> list[str]:
        return [s["id"] for s in ask(client, "parkir motor di cabang", **extra).json()["sources"]]

    branch_passage = "cabang#parkir-cabang-contoh"
    assert branch_passage not in source_ids()
    assert branch_passage not in source_ids(context={"branch_id": "22222222-2222-4222-8222-222222222222"})
    assert source_ids(context={"branch_id": BRANCH}) == [branch_passage]


@pytest.mark.parametrize(
    "files",
    [
        {},
        {"README.md": "## Judul\n\nteks"},
        {"a.md": "# Hanya judul\n\ntanpa bagian"},
        {"a.md": "## Sama\n\nsatu\n\n## Sama\n\ndua"},
        {"a.md": "---\nbranch_id: bukan-uuid\n---\n## Judul\n\nteks"},
    ],
)
def test_unusable_knowledge_is_unavailable_and_the_service_still_starts(tmp_path, files):
    for name, text in files.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    client = make_client(tmp_path)
    res = ask(client)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"
    assert client.get("/health").status_code == 200


def test_swagger_documents_the_route_and_the_key(client):
    schema = client.get("/openapi.json").json()
    assert schema["paths"]["/v1/chat"]["post"]["security"] == [{"APIKeyHeader": []}]


def test_extractive_answer_is_plain_text_and_bounded():
    assert extract_answer("Buka setiap hari:\n\n- pagi **jam** 08.00\n- [tutup](x) jam 20.00") == (
        "Buka setiap hari: pagi jam 08.00. tutup jam 20.00."
    )
    assert extract_answer("Satu. Dua! Tiga.") == "Satu. Dua!"
    long = extract_answer("kata " * 300)
    assert len(long) <= ANSWER_MAX
    assert long.endswith("kata…")


def test_knowledge_version_ignores_line_endings(tmp_path):
    for name, newline in [("lf", "\n"), ("crlf", "\r\n")]:
        (tmp_path / name).mkdir()
        (tmp_path / name / "a.md").write_bytes(newline.join(["## Judul", "", "teks"]).encode())
    assert build_knowledge_base(tmp_path / "lf").version == build_knowledge_base(tmp_path / "crlf").version


def test_threshold_falls_back_to_the_default_and_warns_when_stale(tmp_path, caplog):
    assert load_thresholds(tmp_path, "v1") == Thresholds(t_ret=DEFAULT_T_RET)
    (tmp_path / "thresholds.json").write_text("rusak", encoding="utf-8")
    assert load_thresholds(tmp_path, "v1") == Thresholds(t_ret=DEFAULT_T_RET)
    data = {"t_oos": 0.7, "models": {"lexical": {"t_ret": 0.3, "knowledge_version": "lama"}}}
    (tmp_path / "thresholds.json").write_text(json.dumps(data), encoding="utf-8")
    caplog.clear()
    assert load_thresholds(tmp_path, "v1") == Thresholds(t_ret=0.3, t_oos=0.7)
    assert "calibrated on knowledge lama" in caplog.text


def test_pick_threshold_keeps_ninety_percent_recall():
    results = [(score / 10, True) for score in range(1, 10)] + [(0.05, False)]
    assert run_eval.pick_threshold(results) == 0.1
    assert run_eval.pick_threshold([(0.5, True), (0.4, False)]) is None


def write_jsonl(path: Path, rows: list[dict]):
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")


def test_calibration_writes_a_threshold_the_service_loads(tmp_path):
    knowledge = tmp_path / "knowledge"
    shutil.copytree(FIXTURES, knowledge)
    write_jsonl(
        tmp_path / "faq.jsonl",
        [
            {"question": "ongkir dihitung bagaimana", "passage_ids": ["ongkir#cara-menghitung-ongkir"]},
            {"question": "toko buka jam berapa", "passage_ids": ["layanan#jam-operasional-toko"]},
        ],
    )
    write_jsonl(tmp_path / "oos.jsonl", [{"question": "zzzz qqqq"}])
    args = ["--calibrate", "--knowledge", str(knowledge), "--golden", str(tmp_path), "--model-dir", str(tmp_path)]
    assert run_eval.main(args) == 0
    loaded = load_thresholds(knowledge, build_knowledge_base(knowledge).version)
    assert loaded.t_ret > 0

    write_jsonl(tmp_path / "faq.jsonl", [{"question": "ongkir", "passage_ids": ["tidak#ada"]}])
    with pytest.raises(ValueError, match="do not exist"):
        run_eval.main(args)


def test_calibration_needs_both_golden_files(tmp_path):
    assert run_eval.main(["--calibrate", "--golden", str(tmp_path)]) == 2


@pytest.mark.parametrize(
    ("message", "replies"),
    [
        ("Halo min!", GREETING_REPLIES),
        ("selamat malam kak", GREETING_REPLIES),
        ("siapa anda?", IDENTITY_REPLIES),
        ("kamu bisa bantu apa", IDENTITY_REPLIES),
        ("makasih ya min", THANKS_REPLIES),
        ("ok sip", THANKS_REPLIES),
    ],
)
def test_small_talk_gets_a_friendly_reply_without_the_intent_model(message, replies):
    intent = FakeIntent("di_luar_konteks", 0.99)
    body = ask(make_client(intent=intent), message).json()
    assert body["answer"] in replies
    assert (body["intent"], body["sources"], body["fallback_used"]) == ("info_umum", [], False)
    assert body["usage"]["model"] == "small_talk"
    assert intent.seen == []


def test_a_question_after_a_greeting_is_not_small_talk(client):
    body = ask(client, "halo min, ongkir dihitung bagaimana?").json()
    assert body["sources"][0]["id"] == "ongkir#cara-menghitung-ongkir"


def test_wording_varies_between_messages_but_not_for_the_same_one():
    assert pick(REFUSALS, "abc") == pick(REFUSALS, "abc")
    assert len({pick(REFUSALS, f"pertanyaan {i}") for i in range(30)}) == len(REFUSALS)
