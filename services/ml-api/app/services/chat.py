"""Answers one chat message from the knowledge base. No LLM yet: every answer is extractive.

Design: docs/design/wp-14-llm-rag.md. Logs never contain message or passage text.
"""

import logging
import re
import time
import unicodedata
from dataclasses import dataclass

from app.preprocess import mask_pii
from app.schemas.chat import ChatResponse, ChatSource, ChatUsage
from app.services.intent import IntentModel
from app.services.rag import KnowledgeBase, Thresholds

logger = logging.getLogger("ml-api")

OUT_OF_SCOPE = "di_luar_konteks"
EXTRACTIVE_MODEL = "extractive"
NO_PROMPT = "none"
ANSWER_MAX = 400
ANSWER_SENTENCES = 2
REFUSAL = (
    "Maaf, saya hanya bisa menjawab seputar belanja di 2M, misalnya produk, pesanan, ongkir, "
    "dan jam layanan. Untuk hal lain, silakan hubungi admin."
)

_LIST_MARKER = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_EMPHASIS = re.compile(r"\*\*|__|`")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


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


@dataclass(frozen=True)
class ChatService:
    knowledge: KnowledgeBase
    thresholds: Thresholds
    intent_model: IntentModel | None

    def answer(self, message: str, branch_id: str | None) -> ChatResponse:
        started = time.perf_counter()
        text = clean_text(message)
        prediction = self.intent_model.predict(text) if self.intent_model else None
        # Without a model there is no routing; retrieval stays the main gate either way.
        intent = prediction.intent if prediction else "info_umum"
        confidence = prediction.confidence if prediction else 0.0

        score: float | None = None
        passage = None
        if not (intent == OUT_OF_SCOPE and confidence >= self.thresholds.t_oos):
            hits = self.knowledge.search(text, branch_id)
            score = hits[0].score if hits else 0.0
            if hits and score > 0 and score >= self.thresholds.t_ret:
                passage = hits[0].passage

        logger.info(
            "chat decision=%s intent=%s confidence=%.3f score=%s length=%d",
            "extractive" if passage else "refuse",
            intent,
            confidence,
            "-" if score is None else f"{score:.3f}",
            len(message),
        )
        return ChatResponse(
            answer=extract_answer(passage.body) if passage else REFUSAL,
            intent=intent if passage else OUT_OF_SCOPE,
            sources=[ChatSource(id=passage.id, title=passage.title)] if passage else [],
            # A refusal is the intended answer, not a degraded one.
            fallback_used=passage is not None,
            usage=ChatUsage(
                model=EXTRACTIVE_MODEL,
                prompt_version=NO_PROMPT,
                input_tokens=0,
                output_tokens=0,
                latency_ms=int((time.perf_counter() - started) * 1000),
                cached=False,
            ),
            model_version=self.intent_model.version if self.intent_model else "none",
        )
