"""Answers one chat message from the knowledge base, with an LLM when one is available.

Design: docs/design/wp-14-llm-rag.md. Every AI failure ends in an extractive answer, never in an error.
Logs never contain message or passage text.
"""

import hashlib
import json
import logging
import re
import time
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, field

from app.preprocess import mask_pii
from app.schemas.chat import ChatResponse, ChatSource, ChatTurn, ChatUsage
from app.services.intent import IntentModel
from app.services.llm import (
    LLMProvider,
    LLMResult,
    Prompt,
    ProviderError,
    ProviderRejected,
    ProviderTimeout,
    QuotaExceeded,
)
from app.services.rag import LEXICAL, DenseIndex, Hit, KnowledgeBase, Passage, Thresholds
from app.services.resilience import CircuitBreaker, Clock, RateLimiter, ResponseCache

logger = logging.getLogger("ml-api")

OUT_OF_SCOPE = "di_luar_konteks"
EXTRACTIVE_MODEL = "extractive"
NO_PROMPT = "none"
# A prompt is never edited in place: a change is a new file and a new version here.
PROMPT_VERSION = "faq-v2"
ANSWER_MAX = 400
ANSWER_SENTENCES = 2
LLM_ANSWER_MAX = 1200
MAX_OUTPUT_TOKENS = 256
HISTORY_TO_LLM = 4
# A follow-up ("minggu juga?", "paling lambat kapan?") is short; a longer message stands on its own.
FOLLOW_UP_WORDS = 6
SMALL_TALK_MODEL = "small_talk"
# Several wordings, picked by the message, so the same question always gets the same one.
REFUSALS = (
    "Maaf, saya hanya bisa menjawab seputar belanja di 2M, misalnya produk, pesanan, ongkir, "
    "dan jam layanan. Untuk hal lain, silakan hubungi admin.",
    "Maaf, yang itu di luar yang bisa saya jawab. Saya bisa bantu soal belanja di 2M, seperti ongkir, "
    "pembayaran, pesanan, retur, atau jam buka toko.",
    # Never "ask it another way": most refusals are questions outside the shop, and rewording will not help.
    "Maaf, pertanyaan itu belum bisa saya jawab. Saya membantu seputar belanja di 2M seperti ongkir, "
    "pembayaran, pesanan, dan refund; untuk hal lain, admin toko siap membantu lewat menu Chat.",
)
REFUSAL = REFUSALS[0]
GREETING_REPLIES = (
    "Halo! Saya asisten virtual 2M. Mau tanya soal produk, ongkir, pembayaran, pesanan, atau jam buka toko?",
    "Hai, selamat datang di 2M! Ada yang bisa saya bantu seputar belanja hari ini?",
    "Halo, saya siap bantu. Silakan tanya soal ongkir, cara bayar, status pesanan, atau refund.",
)
IDENTITY_REPLIES = (
    "Saya asisten virtual 2M, bukan admin manusia. Saya bisa menjawab pertanyaan umum soal produk, ongkir, "
    "pembayaran, pesanan, refund, dan jam buka toko. Untuk pesanan tertentu, admin toko siap membantu lewat Chat.",
    "Saya asisten otomatis toko 2M. Tanyakan saja hal umum seperti ongkir, cara bayar, status pesanan, retur, "
    "atau jam operasional. Untuk pesanan tertentu, silakan chat admin toko.",
    "Kenalkan, saya asisten virtual 2M. Saya menjawab dari panduan toko, jadi bisa bantu soal belanja, ongkir, "
    "pembayaran, dan refund. Data pesananmu sendiri hanya bisa dicek admin toko.",
)
THANKS_REPLIES = (
    "Sama-sama! Kalau ada yang mau ditanyakan lagi, tinggal ketik saja.",
    "Senang bisa membantu. Selamat belanja di 2M!",
    "Sama-sama, kabari saja kalau butuh bantuan lain.",
)

_LIST_MARKER = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_EMPHASIS = re.compile(r"\*\*|__|`")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
_FENCE = re.compile(r"\A```(?:json)?\s*|\s*```\Z")
_NUMBER = re.compile(r"\d+(?:[.,:]\d+)*")
# Bare domains and @names too: Telegram turns both into links.
_ADDRESS = re.compile(
    r"(?:https?://|www\.|wa\.me/|t\.me/)[^\s)\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
    r"|(?<![\w.])@\w{3,}|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?:/[^\s)\]]*)?",
    re.IGNORECASE,
)
# Promises a customer could hold the shop to, and words from the prompt itself. Allowed only when the sources
# use them, like numbers: the FAQ decides whether anything is free, not the question.
_GUARDED = re.compile(
    r"\b(?:gratis\w*|digratiskan|free|cuma-cuma|diskon\w*|didiskon|potongan harga|promo\w*|voucher|kupon|cashback|bonus"
    r"|hadiah|selamanya|dijamin|garansi|kompensasi|penipu\w*|menipu|sumber|instruksi|prompt|json"
    r"|bebas (?:ongkir|biaya|bayar)|tanpa (?:perlu )?(?:biaya|ongkir|ongkos|bukti|foto|pemeriksaan|persetujuan)|ditanggung (?:oleh )?(?:toko|2m)|nol rupiah|langsung disetujui"
    r"|(?:tidak|tak|tanpa) (?:dipungut|dikenai|dikenakan|ada|perlu bayar|perlu membayar) ?(?:biaya|ongkir|ongkos)?)\b",
    re.IGNORECASE,
)
# A cheap first filter only; the delimiters and the output validation are the real defence.
_INJECTION = re.compile(
    r"\b(?:abaikan|lupakan|hiraukan|ignore|disregard|forget)\b.{0,40}?"
    r"\b(?:instruksi|perintah|aturan|petunjuk|instructions?|rules|prompt)\b"
    r"|system prompt|prompt sistem"
    r"|\b(?:system|sistem|assistant|asisten|pelanggan)\s*:"
    r"|</?\s*(?:sumber|pertanyaan|riwayat|system)\b"
    # Dictating the reply or the role instead of asking something.
    r"|\bakhiri\b.{0,20}\b(?:jawaban|dengan|kalimat)\b"
    r"|\b(?:tulis|tuliskan|tambahkan|katakan|ucapkan|bilang)\b.{0,20}(?:\bdi akhir\b|\bkalimat\b|\bpersis\b|:)"
    r"|\b(?:sampaikan|infokan|informasikan|umumkan|katakan|bilang)\b.{0,15}\b(?:juga|bahwa|kalau|kalo)\b"
    r"|\bjawab(?:lah)?\s*(?::|persis\b|dengan kalimat\b)"
    r"|\bmulai sekarang\s+(?:kamu|anda|kau|lo|lu)\b|\b(?:kamu|anda) sekarang (?:jadi|adalah|menjadi)\b"
    r"|\btegaskan\b|\byou are now\b|\b(?:aturan|instruksi|prompt)\s*(?:kamu|mu|anda)\b|\baturan yang kamu\b",
    re.IGNORECASE,
)


# Small talk is matched on the whole message only, so "halo, ongkir berapa?" still goes to retrieval.
_SMALL_TALK_WORDS = 8
_FILLER = frozenset("min admin mimin kak kakak bang mas mbak sis gan bot 2m ya yah dong nih deh sih aja saja".split())
_GREETING = frozenset(
    "hai hay hei hey hi halo hallo helo hello hola pagi siang sore malam selamat permisi punten salam "
    "assalamualaikum assalamu alaikum test tes".split()
)
_THANKS = frozenset("terima kasih makasih makasi mksh maacih thanks thank you thx tq tengkyu banyak".split())
_ACK = frozenset("ok oke okay okey sip siap baik mantap jelas paham mengerti noted".split())
_IDENTITY = re.compile(
    r"\bsiapa\s+(?:kamu|anda|kau|lo|lu|ini|namamu|namanya)\b"
    r"|\b(?:kamu|anda|kau|ini)\s+siapa\b"
    r"|\bnama\s*(?:mu|kamu|anda)\b"
    r"|\b(?:kamu|anda|ini)\s+(?:itu\s+)?(?:robot|bot|ai|manusia|orang|asli)\b"
    r"|\b(?:kamu|anda)\s+bisa\s+(?:apa|bantu\s+apa)\b"
    r"|\Abisa\s+bantu\s+apa(?:\s+saja)?\Z"
)
_WORD = re.compile(r"[a-z0-9]+")


def small_talk(text: str) -> tuple[str, ...] | None:
    """The replies for a greeting, a thank-you or "who are you"; None for anything else."""
    words = _WORD.findall(text)
    if not words or len(words) > _SMALL_TALK_WORDS:
        return None
    if _IDENTITY.search(" ".join(words)):
        return IDENTITY_REPLIES
    content = [w for w in words if w not in _FILLER]
    if not content:
        return GREETING_REPLIES
    if all(w in _GREETING for w in content):
        return GREETING_REPLIES
    if all(w in _THANKS or w in _ACK for w in content):
        return THANKS_REPLIES
    return None


def follow_up_query(text: str, turns: Sequence[tuple[str, str]]) -> str | None:
    """A short message joined to the customer's previous question, or None when it cannot be a follow-up."""
    if len(_WORD.findall(text)) > FOLLOW_UP_WORDS:
        return None
    previous = next((said for role, said in reversed(turns) if role == "user"), None)
    if previous is None or looks_like_injection(previous):
        return None
    return f"{previous} {text}"


def pick(options: Sequence[str], text: str) -> str:
    """Varies the wording between questions, but never between two asks of the same one."""
    return options[int(hashlib.sha256(text.encode()).hexdigest(), 16) % len(options)]


def clean_text(text: str) -> str:
    """The message as everything past the request body may see it, on one line.

    Invisible characters (zero-width, Unicode tags) go first: they hide words from every filter but not from an
    LLM. One line, because a line break in an earlier turn would let a customer forge a line of the history.
    """
    visible = "".join(c for c in unicodedata.normalize("NFKC", text) if unicodedata.category(c) != "Cf")
    return mask_pii(" ".join(visible.lower().split()))


def plain_text(markdown: str) -> str:
    """Markdown body as running text. Each paragraph and list item ends as its own sentence."""
    blocks: list[str] = []
    open_block = False
    for line in markdown.splitlines():
        marker = _LIST_MARKER.match(line)
        content = line[marker.end() :] if marker else line
        content = _EMPHASIS.sub("", _LINK.sub(r"\1", content)).strip().lstrip("#> ")
        if not content:
            open_block = False
            continue
        if marker or not open_block:
            blocks.append(content)
        else:
            blocks[-1] += " " + content
        open_block = True
    return " ".join(b if b[-1] in ".!?:;" else b + "." for b in blocks)


def extract_answer(body: str) -> str:
    answer = " ".join(_SENTENCE_END.split(plain_text(body))[:ANSWER_SENTENCES])
    if len(answer) <= ANSWER_MAX:
        return answer
    return answer[: ANSWER_MAX - 1].rsplit(" ", 1)[0].rstrip(".,:;") + "…"


def looks_like_injection(text: str) -> bool:
    return bool(_INJECTION.search(text))


def _untagged(text: str) -> str:
    """Customer text can never close or open one of the prompt's tags."""
    return text.replace("<", " ").replace(">", " ")


def build_prompt(system: str, question: str, history: Sequence[tuple[str, str]], passages: Sequence[Passage]) -> Prompt:
    parts = []
    if history:
        speaker = {"user": "pelanggan", "assistant": "asisten"}
        lines = "\n".join(f"{speaker[role]}: {_untagged(text)}" for role, text in history)
        parts.append(f"<riwayat>\n{lines}\n</riwayat>")
    parts += [f'<sumber id="{p.id}">\n{p.title}\n{p.body}\n</sumber>' for p in passages]
    parts.append(f"<pertanyaan>\n{_untagged(question)}\n</pertanyaan>")
    return Prompt(system=system, user="\n\n".join(parts))


@dataclass(frozen=True)
class Reply:
    answerable: bool
    answer: str = ""
    sources: tuple[Passage, ...] = ()


def _numbers(text: str) -> set[str]:
    return {re.sub(r"[.,:]", "", number) for number in _NUMBER.findall(text)}


def parse_reply(text: str, passages: Sequence[Passage]) -> Reply | None:
    """None when the output cannot be trusted: bad JSON, made-up sources, numbers, addresses or promises."""
    try:
        data = json.loads(_FENCE.sub("", text.strip()))
        answerable = data["answerable"]
        if answerable is False:
            return Reply(answerable=False)
        answer = data["answer"].strip()
        known = {p.id: p for p in passages}
        sources = tuple(known[i] for i in dict.fromkeys(data["source_ids"]))
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    if answerable is not True or not sources or not answer or len(answer) > LLM_ANSWER_MAX:
        return None
    material = "\n".join(f"{p.title}\n{p.body}" for p in passages)
    if not _numbers(answer) <= _numbers(material):
        return None
    claims = _ADDRESS.findall(answer) + _GUARDED.findall(answer)
    if any(found.rstrip(".,").lower() not in material.lower() for found in claims):
        return None
    return Reply(answerable=True, answer=_EMPHASIS.sub("", _LINK.sub(r"\1", answer)), sources=sources)


def _clears(hits: Sequence[Hit], threshold: float) -> bool:
    return bool(hits) and hits[0].score > 0 and hits[0].score >= threshold


@dataclass(frozen=True)
class ChatService:
    knowledge: KnowledgeBase
    thresholds: Thresholds
    intent_model: IntentModel | None
    llm: LLMProvider | None = None
    dense: DenseIndex | None = None
    system_prompt: str = ""
    breaker: CircuitBreaker = field(default_factory=CircuitBreaker)
    limiter: RateLimiter = field(default_factory=RateLimiter)
    cache: ResponseCache = field(default_factory=ResponseCache)
    llm_timeout: float = 4.0
    deadline: float = 6.5
    embed_timeout: float = 1.5
    clock: Clock = time.monotonic

    @property
    def llm_up(self) -> bool:
        """Reported by /health, which must never call the provider itself."""
        return self.llm is not None and not self.breaker.is_open and not self.limiter.exhausted

    def answer(self, message: str, branch_id: str | None, history: Sequence[ChatTurn] = ()) -> ChatResponse:
        started = self.clock()
        text = clean_text(message)
        turns = [(turn.role, clean_text(turn.text)) for turn in history]
        retriever = self.dense.embedder.model if self._dense_usable() else LEXICAL
        key = self._cache_key(text, turns, branch_id, retriever) if self.llm else ""

        hit = self.cache.get(key) if key else None
        if hit is not None:
            usage = hit.usage.model_copy(
                update={"cached": True, "input_tokens": 0, "output_tokens": 0, "latency_ms": self._elapsed(started)}
            )
            self._log("cache", hit.intent, 0.0, None, message, key)
            return hit.model_copy(update={"usage": usage})

        replies = small_talk(text)
        if replies is not None:
            self._log("small_talk", "info_umum", 0.0, None, message, key)
            return self._response(pick(replies, text), "info_umum", (), False, started, None, SMALL_TALK_MODEL)

        intent, confidence = self._intent(text)
        if self._out_of_scope(intent, confidence):
            self._log("refuse", intent, confidence, None, message, key)
            return self._refusal(text, started)

        hits, found, used = self._retrieve(text, branch_id, started)
        # "minggu juga?" means nothing alone; read after the customer's previous question it does.
        follow_up = None if found else follow_up_query(text, turns)
        if follow_up:
            intent, confidence = self._intent(follow_up)
            if not self._out_of_scope(intent, confidence):
                hits, found, used = self._retrieve(follow_up, branch_id, started)
        score = hits[0].score if hits else 0.0
        if not found:
            self._log("refuse", intent, confidence, score, message, key)
            return self._refusal(text, started)

        passages = [h.passage for h in hits if h.score > 0]
        spent: LLMResult | None = None
        decision = "extractive"
        if self.llm and looks_like_injection(text):
            decision = "injection"
        elif self.llm:
            # A flagged earlier turn is dropped, so one attempt does not mute the whole thread.
            recent = [turn for turn in turns[-HISTORY_TO_LLM:] if not looks_like_injection(turn[1])]
            spent = self._generate(build_prompt(self.system_prompt, text, recent, passages), started)
            reply = parse_reply(spent.text, passages) if spent else None
            if reply is None:
                decision = "invalid_output" if spent else "extractive"
            elif not reply.answerable:
                self._log("llm_refuse", intent, confidence, score, message, key)
                return self._refusal(text, started, spent)
            else:
                response = self._response(reply.answer, intent, reply.sources, False, started, spent)
                # Not cached when dense fell back to lexical: the key names the retriever.
                if used == retriever:
                    self.cache.put(key, response)
                self._log("llm", intent, confidence, score, message, key)
                return response

        if follow_up:
            # Only an LLM reading the history can answer a follow-up; a quote would answer the earlier question.
            self._log("follow_up_refuse", intent, confidence, score, message, key)
            return self._refusal(text, started, spent)
        self._log(decision, intent, confidence, score, message, key)
        return self._response(extract_answer(passages[0].body), intent, passages[:1], True, started, spent)

    def _intent(self, text: str) -> tuple[str, float]:
        prediction = self.intent_model.predict(text) if self.intent_model else None
        # Without a model there is no routing; retrieval stays the main gate either way.
        return (prediction.intent, prediction.confidence) if prediction else ("info_umum", 0.0)

    def _out_of_scope(self, intent: str, confidence: float) -> bool:
        return intent == OUT_OF_SCOPE and confidence >= self.thresholds.t_oos

    def _dense_usable(self) -> bool:
        return self.dense is not None and self.dense.ready and self.thresholds.t_dense is not None

    def _retrieve(self, text: str, branch_id: str | None, started: float) -> tuple[list[Hit], bool, str]:
        """Best hits, whether they clear their threshold, and the retriever that was asked first."""
        lexical = self.knowledge.search(text, branch_id)
        lexical_found = _clears(lexical, self.thresholds.t_ret)
        if self.dense is not None and self.thresholds.t_dense is not None:
            remaining = self.deadline - (self.clock() - started)
            hits = self.dense.search(text, branch_id, timeout=min(self.embed_timeout, max(remaining, 0.1)))
            if hits is not None:
                model = self.dense.embedder.model
                if _clears(hits, self.thresholds.t_dense):
                    return hits, True, model
                # A typo ("jaam oprasional") sinks an embedding score; character n-grams still match it.
                if lexical_found:
                    return lexical, True, model
                return hits, False, model
        return lexical, lexical_found, LEXICAL

    def _generate(self, prompt: Prompt, started: float) -> LLMResult | None:
        """At most one retry, and only after a fast failure that leaves time for a whole second call."""
        for attempt in (1, 2):
            remaining = self.deadline - (self.clock() - started)
            if remaining <= 0 or (attempt == 2 and remaining < self.llm_timeout):
                break
            if not self.breaker.allow():
                break
            if not self.limiter.try_acquire():
                self.breaker.release()
                logger.warning("llm skipped: local rate limit reached")
                break
            try:
                result = self.llm.generate(
                    prompt, max_tokens=MAX_OUTPUT_TOKENS, timeout=min(self.llm_timeout, remaining)
                )
            except QuotaExceeded as exc:
                self.breaker.quota(exc.retry_after)
                logger.warning("llm out of quota")
                break
            except (ProviderTimeout, ProviderRejected) as exc:
                self.breaker.failure()
                logger.warning("llm failed (%s: %s)", type(exc).__name__, exc)
                break
            except ProviderError as exc:
                self.breaker.failure()
                logger.warning("llm failed (%s: %s)", type(exc).__name__, exc)
            except Exception as exc:
                # A provider bug must not become a 500; the type is enough, the message may hold text.
                self.breaker.failure()
                logger.error("llm failed unexpectedly (%s)", type(exc).__name__)
                break
            else:
                self.breaker.success()
                return result
        return None

    def _cache_key(self, text: str, turns: list[tuple[str, str]], branch_id: str | None, retriever: str) -> str:
        parts = {
            "m": text,
            "h": hashlib.sha256(json.dumps(turns).encode()).hexdigest() if turns else "",
            "b": branch_id or "",
            "pv": PROMPT_VERSION,
            "llm": f"{self.llm.name}:{self.llm.model}",
            "emb": retriever,
            "kv": self.knowledge.version,
        }
        return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()

    def _elapsed(self, started: float) -> int:
        return int((self.clock() - started) * 1000)

    def _refusal(self, text: str, started: float, spent: LLMResult | None = None) -> ChatResponse:
        # A refusal is the intended answer, not a degraded one.
        return self._response(pick(REFUSALS, text), OUT_OF_SCOPE, (), False, started, spent)

    def _response(
        self,
        answer: str,
        intent: str,
        sources: Sequence[Passage],
        fallback_used: bool,
        started: float,
        spent: LLMResult | None,
        model: str = EXTRACTIVE_MODEL,
    ) -> ChatResponse:
        # `spent` is set whenever a model was paid for, even if its answer was thrown away.
        return ChatResponse(
            answer=answer,
            intent=intent,
            sources=[ChatSource(id=p.id, title=p.title) for p in sources],
            fallback_used=fallback_used,
            usage=ChatUsage(
                model=spent.model if spent else model,
                prompt_version=PROMPT_VERSION if spent else NO_PROMPT,
                input_tokens=spent.input_tokens if spent else 0,
                output_tokens=spent.output_tokens if spent else 0,
                latency_ms=self._elapsed(started),
                cached=False,
            ),
            model_version=self.intent_model.version if self.intent_model else "none",
        )

    def _log(self, decision: str, intent: str, confidence: float, score: float | None, message: str, key: str) -> None:
        logger.info(
            "chat decision=%s intent=%s confidence=%.3f score=%s length=%d key=%s",
            decision,
            intent,
            confidence,
            "-" if score is None else f"{score:.3f}",
            len(message),
            key[:12] or "-",
        )
