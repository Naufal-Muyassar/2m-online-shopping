"""LLM and embedding providers behind one interface (D3, D4): fake, Ollama, Gemini.

Providers only translate to and from their HTTP API. Deadlines, retries, the circuit breaker and
rate limits are the caller's job. Keys travel in a header; error messages carry no request text.
"""

import hashlib
import json
import re
import time
from dataclasses import dataclass
from typing import Protocol

import httpx

# Not "localhost": on Windows a new connection to it tries IPv6 first and spends about 2 s before falling back to
# IPv4, which alone pushed the first chat call past the Node timeout.
DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434"
# Connecting is local or a TLS handshake; most of the budget belongs to reading the answer.
CONNECT_TIMEOUT = 1.0
# Loading a 14B model from disk takes longer than any request may wait, so it happens once at boot.
WARM_UP_TIMEOUT = 120.0
DEFAULT_OLLAMA_LLM = "qwen2.5:14b"
DEFAULT_OLLAMA_EMBED = "nomic-embed-text"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta"
GEMINI_EMBED_BATCH = 50


# A little randomness so answers do not read like one template; parse_reply still checks every number.
LLM_TEMPERATURE = 0.5

class ProviderError(Exception):
    """The provider could not be reached or failed on its side (network, 5xx)."""


class ProviderTimeout(ProviderError):
    pass


class ProviderRejected(ProviderError):
    """4xx other than 429, e.g. a wrong key or model name: asking again cannot help."""


class QuotaExceeded(ProviderError):
    def __init__(self, message: str = "quota exceeded", retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


@dataclass(frozen=True)
class Prompt:
    system: str
    user: str


@dataclass(frozen=True)
class LLMResult:
    text: str
    model: str
    input_tokens: int
    output_tokens: int


class LLMProvider(Protocol):
    name: str
    model: str

    def generate(self, prompt: Prompt, *, max_tokens: int, timeout: float) -> LLMResult: ...


class Embedder(Protocol):
    model: str

    def embed(self, texts: list[str], *, query: bool, timeout: float) -> list[list[float]]: ...


def _post(client: httpx.Client, url: str, body: dict, timeout: float, headers: dict | None = None) -> dict:
    try:
        response = client.post(
            url, json=body, headers=headers, timeout=httpx.Timeout(timeout, connect=min(CONNECT_TIMEOUT, timeout))
        )
    except httpx.TimeoutException as exc:
        raise ProviderTimeout(type(exc).__name__) from exc
    except httpx.HTTPError as exc:
        raise ProviderError(type(exc).__name__) from exc
    status = response.status_code
    if status == 429:
        retry_after = response.headers.get("retry-after", "")
        raise QuotaExceeded("HTTP 429", float(retry_after) if retry_after.isdigit() else None)
    if status >= 500:
        raise ProviderError(f"HTTP {status}")
    if status >= 400:
        raise ProviderRejected(f"HTTP {status}")
    try:
        data = response.json()
    except ValueError as exc:
        raise ProviderError("response is not JSON") from exc
    if not isinstance(data, dict):
        raise ProviderError("unexpected response")
    return data


class OllamaLLM:
    name = "ollama"

    def __init__(
        self,
        model: str = DEFAULT_OLLAMA_LLM,
        url: str = DEFAULT_OLLAMA_URL,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.model = model
        self._url = url.rstrip("/")
        self._client = httpx.Client(transport=transport)

    def generate(self, prompt: Prompt, *, max_tokens: int, timeout: float) -> LLMResult:
        data = _post(
            self._client,
            f"{self._url}/api/chat",
            {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": prompt.system},
                    {"role": "user", "content": prompt.user},
                ],
                "stream": False,
                "format": "json",
                "keep_alive": "10m",
                "options": {"num_predict": max_tokens, "temperature": LLM_TEMPERATURE},
            },
            timeout,
        )
        return LLMResult(
            text=str((data.get("message") or {}).get("content") or ""),
            model=self.model,
            input_tokens=int(data.get("prompt_eval_count") or 0),
            output_tokens=int(data.get("eval_count") or 0),
        )


    def warm_up(self) -> None:
        """Loads the model into memory; an empty prompt makes Ollama load it without generating anything."""
        _post(self._client, f"{self._url}/api/generate", {"model": self.model, "keep_alive": "10m"}, WARM_UP_TIMEOUT)


class OllamaEmbedder:
    def __init__(
        self,
        model: str = DEFAULT_OLLAMA_EMBED,
        url: str = DEFAULT_OLLAMA_URL,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.model = model
        self._url = url.rstrip("/")
        self._client = httpx.Client(transport=transport)

    def embed(self, texts: list[str], *, query: bool, timeout: float) -> list[list[float]]:
        # nomic-embed-text is trained with these task prefixes.
        if self.model.startswith("nomic-embed"):
            prefix = "search_query: " if query else "search_document: "
            texts = [prefix + text for text in texts]
        data = _post(self._client, f"{self._url}/api/embed", {"model": self.model, "input": texts}, timeout)
        vectors = data.get("embeddings")
        if not isinstance(vectors, list) or len(vectors) != len(texts):
            raise ProviderError("unexpected embedding response")
        return vectors


class GeminiLLM:
    name = "gemini"

    def __init__(self, model: str, api_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self.model = model
        self._headers = {"x-goog-api-key": api_key}
        self._client = httpx.Client(transport=transport)

    def generate(self, prompt: Prompt, *, max_tokens: int, timeout: float) -> LLMResult:
        data = _post(
            self._client,
            f"{GEMINI_URL}/models/{self.model}:generateContent",
            {
                "systemInstruction": {"parts": [{"text": prompt.system}]},
                "contents": [{"role": "user", "parts": [{"text": prompt.user}]}],
                "generationConfig": {
                    "maxOutputTokens": max_tokens,
                    "temperature": LLM_TEMPERATURE,
                    "responseMimeType": "application/json",
                },
            },
            timeout,
            self._headers,
        )
        # A blocked answer has no parts: empty text, which the caller rejects like any bad output.
        candidates = data.get("candidates") or [{}]
        parts = (candidates[0].get("content") or {}).get("parts") or []
        usage = data.get("usageMetadata") or {}
        return LLMResult(
            text="".join(str(part.get("text") or "") for part in parts),
            model=self.model,
            input_tokens=int(usage.get("promptTokenCount") or 0),
            output_tokens=int(usage.get("candidatesTokenCount") or 0),
        )


class GeminiEmbedder:
    def __init__(self, model: str, api_key: str, transport: httpx.BaseTransport | None = None) -> None:
        self.model = model
        self._headers = {"x-goog-api-key": api_key}
        self._client = httpx.Client(transport=transport)

    def embed(self, texts: list[str], *, query: bool, timeout: float) -> list[list[float]]:
        task = "RETRIEVAL_QUERY" if query else "RETRIEVAL_DOCUMENT"
        vectors: list[list[float]] = []
        for start in range(0, len(texts), GEMINI_EMBED_BATCH):
            batch = texts[start : start + GEMINI_EMBED_BATCH]
            data = _post(
                self._client,
                f"{GEMINI_URL}/models/{self.model}:batchEmbedContents",
                {
                    "requests": [
                        {"model": f"models/{self.model}", "content": {"parts": [{"text": t}]}, "taskType": task}
                        for t in batch
                    ]
                },
                timeout,
                self._headers,
            )
            found = data.get("embeddings")
            if not isinstance(found, list) or len(found) != len(batch):
                raise ProviderError("unexpected embedding response")
            vectors.extend(item["values"] for item in found)
        return vectors


def create_llm(provider: str, model: str, ollama_url: str, gemini_api_key: str) -> LLMProvider | None:
    """None when no provider is configured. Raises ValueError on a half configuration."""
    if not provider:
        return None
    if provider == "fake":
        return FakeLLM()
    if provider == "ollama":
        return OllamaLLM(model or DEFAULT_OLLAMA_LLM, ollama_url)
    if provider == "gemini":
        # No default model name: Gemini names change, so it is chosen at deploy time.
        if not model or not gemini_api_key:
            raise ValueError("LLM_PROVIDER=gemini needs LLM_MODEL and GEMINI_API_KEY")
        return GeminiLLM(model, gemini_api_key)
    raise ValueError(f"unknown LLM_PROVIDER {provider!r}")


def create_embedder(provider: str, model: str, ollama_url: str, gemini_api_key: str) -> Embedder | None:
    if not provider:
        return None
    if provider == "fake":
        return FakeEmbedder()
    if provider == "ollama":
        return OllamaEmbedder(model or DEFAULT_OLLAMA_EMBED, ollama_url)
    if provider == "gemini":
        if not model or not gemini_api_key:
            raise ValueError("EMBED_PROVIDER=gemini needs EMBED_MODEL and GEMINI_API_KEY")
        return GeminiEmbedder(model, gemini_api_key)
    raise ValueError(f"unknown EMBED_PROVIDER {provider!r}")


_FAKE_SOURCE = re.compile(r'<sumber id="([^"]+)">\n(.*?)\n</sumber>', re.DOTALL)


class FakeLLM:
    """Scripted stand-in for tests and demos. Each script item is the reply text or an exception.

    With an empty script it answers from the first source with that source's title.
    """

    name = "fake"
    model = "fake"

    def __init__(self, script: list[str | Exception] | None = None, delay: float = 0.0) -> None:
        self.script = list(script or [])
        self.delay = delay
        self.prompts: list[Prompt] = []

    @property
    def calls(self) -> int:
        return len(self.prompts)

    def generate(self, prompt: Prompt, *, max_tokens: int, timeout: float) -> LLMResult:
        self.prompts.append(prompt)
        if self.delay > timeout:
            time.sleep(timeout)
            raise ProviderTimeout("fake timeout")
        time.sleep(self.delay)
        outcome = self.script.pop(0) if self.script else self._echo(prompt)
        if isinstance(outcome, Exception):
            raise outcome
        return LLMResult(text=outcome, model=self.model, input_tokens=10, output_tokens=5)

    @staticmethod
    def _echo(prompt: Prompt) -> str:
        found = _FAKE_SOURCE.search(prompt.user)
        if not found:
            return json.dumps({"answer": "", "source_ids": [], "answerable": False})
        title = found.group(2).splitlines()[0]
        return json.dumps({"answer": f"Lihat: {title}.", "source_ids": [found.group(1)], "answerable": True})


CHAOS_MODES = ("timeout", "quota", "down")


class ChaosLLM:
    """Fails every call the way a real provider would (AI_CHAOS), to demonstrate the fallback."""

    name = "chaos"

    def __init__(self, mode: str) -> None:
        if mode not in CHAOS_MODES:
            raise ValueError(f"unknown AI_CHAOS {mode!r}; use one of {', '.join(CHAOS_MODES)}")
        self.mode = mode
        self.model = f"chaos-{mode}"

    def generate(self, prompt: Prompt, *, max_tokens: int, timeout: float) -> LLMResult:
        if self.mode == "timeout":
            time.sleep(timeout)
            raise ProviderTimeout("AI_CHAOS=timeout")
        if self.mode == "quota":
            raise QuotaExceeded("AI_CHAOS=quota")
        raise ProviderError("AI_CHAOS=down")


class FakeEmbedder:
    """Deterministic bag-of-words vectors, so tests have a working dense index without a model."""

    model = "fake-embed"
    dimensions = 64

    def __init__(self) -> None:
        self.error: Exception | None = None
        self.calls = 0

    def embed(self, texts: list[str], *, query: bool, timeout: float) -> list[list[float]]:
        self.calls += 1
        if self.error:
            raise self.error
        vectors = []
        for text in texts:
            vector = [0.0] * self.dimensions
            for word in re.findall(r"[a-z0-9]+", text.lower()):
                vector[hashlib.sha256(word.encode()).digest()[0] % self.dimensions] += 1.0
            vectors.append(vector)
        return vectors
