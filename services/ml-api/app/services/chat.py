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
PROMPT_VERSION = "faq-v1"
ANSWER_MAX = 400
ANSWER_SENTENCES = 2
LLM_ANSWER_MAX = 1200
MAX_OUTPUT_TOKENS = 256
HISTORY_TO_LLM = 4
REFUSAL = (
    "Maaf, saya hanya bisa menjawab seputar belanja di 2M, misalnya produk, pesanan, ongkir, "
    "dan jam layanan. Untuk hal lain, silakan hubungi admin."
)

_LIST_MARKER = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_EMPHASIS = re.compile(r"\*\*|__|`")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
_FENCE = re.compile(r"\A```(?:json)?\s*|\s*```\Z")
_NUMBER = re.compile(r"\d+(?:[.,:]\d+)*")
_ADDRESS = re.compile(
    r"(?:https?://|www\.|wa\.me/|t\.me/)[^\s)\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+", re.IGNORECASE
)
# A cheap first filter only; the delimiters and the output validation are the real defence.
_INJECTION = re.compile(
    r"\b(?:abaikan|lupakan|hiraukan|ignore|disregard|forget)\b.{0,40}?"
    r"\b(?:instruksi|perintah|aturan|petunjuk|instructions?|rules|prompt)\b"
    r"|system prompt|prompt sistem"
    r"|(?:\A|\n)\s*(?:system|sistem|assistant|asisten)\s*:"
    r"|</?\s*(?:sumber|pertanyaan|riwayat|system)\b",
    re.IGNORECASE,
)


def clean_text(text: str) -> str:
    """The message as everything past the request body may see it."""
    return mask_pii(unicodedata.normalize("NFKC", text).lower())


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
    """None when the output cannot be trusted: bad JSON, made-up sources, numbers or addresses."""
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
    if any(found.rstrip(".,").lower() not in material.lower() for found in _ADDRESS.findall(answer)):
        return None
    return Reply(answerable=True, answer=_EMPHASIS.sub("", _LINK.sub(r"\1", answer)), sources=sources)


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
        text = " ".join(clean_text(message).split())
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

        prediction = self.intent_model.predict(text) if self.intent_model else None
        # Without a model there is no routing; retrieval stays the main gate either way.
        intent = prediction.intent if prediction else "info_umum"
        confidence = prediction.confidence if prediction else 0.0

        if intent == OUT_OF_SCOPE and confidence >= self.thresholds.t_oos:
            self._log("refuse", intent, confidence, None, message, key)
            return self._refusal(started)

        hits, threshold, used = self._retrieve(text, branch_id, started)
        score = hits[0].score if hits else 0.0
        if not hits or score <= 0 or score < threshold:
            self._log("refuse", intent, confidence, score, message, key)
            return self._refusal(started)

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
                return self._refusal(started, spent)
            else:
                response = self._response(reply.answer, intent, reply.sources, False, started, spent)
                # Not cached when dense fell back to lexical: the key names the retriever.
                if used == retriever:
                    self.cache.put(key, response)
                self._log("llm", intent, confidence, score, message, key)
                return response

        self._log(decision, intent, confidence, score, message, key)
        return self._response(extract_answer(passages[0].body), intent, passages[:1], True, started, spent)

    def _dense_usable(self) -> bool:
        return self.dense is not None and self.dense.ready and self.thresholds.t_dense is not None

    def _retrieve(self, text: str, branch_id: str | None, started: float) -> tuple[list[Hit], float, str]:
        if self.dense is not None and self.thresholds.t_dense is not None:
            remaining = self.deadline - (self.clock() - started)
            hits = self.dense.search(text, branch_id, timeout=min(self.embed_timeout, max(remaining, 0.1)))
            if hits is not None:
                return hits, self.thresholds.t_dense, self.dense.embedder.model
        return self.knowledge.search(text, branch_id), self.thresholds.t_ret, LEXICAL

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

    def _refusal(self, started: float, spent: LLMResult | None = None) -> ChatResponse:
        # A refusal is the intended answer, not a degraded one.
        return self._response(REFUSAL, OUT_OF_SCOPE, (), False, started, spent)

    def _response(
        self,
        answer: str,
        intent: str,
        sources: Sequence[Passage],
        fallback_used: bool,
        started: float,
        spent: LLMResult | None,
    ) -> ChatResponse:
        # `spent` is set whenever a model was paid for, even if its answer was thrown away.
        return ChatResponse(
            answer=answer,
            intent=intent,
            sources=[ChatSource(id=p.id, title=p.title) for p in sources],
            fallback_used=fallback_used,
            usage=ChatUsage(
                model=spent.model if spent else EXTRACTIVE_MODEL,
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
