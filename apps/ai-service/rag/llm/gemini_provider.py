import asyncio
import logging
from typing import List, Optional

import httpx

from .base import LLMProvider, LlmMessage, LlmResult

# Google retired gemini-1.5-* and closed gemini-2.5-flash to new keys; its
# 404 for those names points at this model as the replacement.
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash"
# Transient "high demand" / rate-limit statuses worth one quick retry before
# the pipeline gives up and uses the rule-based fallback.
_RETRYABLE_STATUSES = {429, 503}
_RETRY_DELAYS = (2.0, 6.0, 12.0)


logger = logging.getLogger(__name__)
_NEXT_MODEL_STATUSES = {404, 429, 500, 502, 503, 504}


class GeminiProvider(LLMProvider):
    """Google Gemini via the generativelanguage REST API."""

    name = "gemini"

    def __init__(
        self, api_key: str, model: str = DEFAULT_GEMINI_MODEL, timeout_seconds: float = 60.0,
        fallback_models: Optional[List[str]] = None, classifier_models: Optional[List[str]] = None,
    ):
        self.api_key = api_key
        self.model = model
        # Tried in order when a model is out of quota (429), unknown (404) or
        # failing (5xx/timeout). Free-tier keys get a small daily quota per
        # model, so one exhausted model must not push every answer onto the
        # rule-based templates.
        self.fallback_models = [m for m in (fallback_models or []) if m and m != model]
        self.classifier_models = [m for m in (classifier_models or []) if m]
        self.timeout_seconds = timeout_seconds
        self.base_url = "https://generativelanguage.googleapis.com/v1beta"

    def for_classification(self) -> "GeminiProvider":
        """A provider for the short routing call, on lighter models with their
        own quota so classification doesn't use up the answering model's."""
        models = self.classifier_models or [self.model]
        return GeminiProvider(self.api_key, models[0], min(self.timeout_seconds, 20.0),
                              fallback_models=models[1:] + [self.model])

    async def generate(self, system_prompt: str, history: List[LlmMessage], user_query: str) -> LlmResult:
        models = [self.model] + self.fallback_models
        last_exc: Optional[Exception] = None
        for index, model in enumerate(models):
            try:
                return await self._generate_with_model(model, system_prompt, history, user_query, retry=(index == len(models) - 1))
            except httpx.HTTPStatusError as exc:
                last_exc = exc
                if exc.response.status_code not in _NEXT_MODEL_STATUSES:
                    raise
            except (httpx.TimeoutException, ValueError) as exc:
                last_exc = exc
            if index + 1 < len(models):
                logger.warning("Gemini model %s unavailable (%s); trying %s", model, type(last_exc).__name__, models[index + 1])
        assert last_exc is not None
        raise last_exc

    async def _generate_with_model(self, model: str, system_prompt: str, history: List[LlmMessage], user_query: str, retry: bool = True) -> LlmResult:
        contents = []
        for turn in history:
            role = "model" if turn.role == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": turn.content}]})
        contents.append({"role": "user", "parts": [{"text": user_query}]})

        payload = {
            "contents": contents,
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "generationConfig": {"temperature": 0.2},
        }

        # Key goes in a header, not ?key= — a query-string key would be
        # embedded in every HTTPStatusError message (and any log of it).
        async with httpx.AsyncClient(timeout=httpx.Timeout(self.timeout_seconds, connect=5.0)) as client:
            delays = _RETRY_DELAYS if retry else (1.0,)
            for attempt in range(len(delays) + 1):
                resp = await client.post(
                    f"{self.base_url}/models/{model}:generateContent",
                    headers={"x-goog-api-key": self.api_key},
                    json=payload,
                )
                if resp.status_code in _RETRYABLE_STATUSES and attempt < len(delays):
                    if resp.status_code == 429 and "PerDay" in resp.text and not retry:
                        break  # daily quota: waiting won't help, move to the next model
                    # Per-minute quota and "high demand" errors clear quickly;
                    # back off instead of dropping straight to the rule-based
                    # templates (which answer every question much alike).
                    await asyncio.sleep(delays[attempt])
                    continue
                break
            resp.raise_for_status()
            data = resp.json()

        candidates = data.get("candidates") or []
        if not candidates or not isinstance(candidates[0].get("content"), dict):
            raise ValueError("Gemini returned no usable candidate")
        parts = candidates[0]["content"].get("parts") or []
        text = "".join(p.get("text", "") for p in parts if isinstance(p, dict) and isinstance(p.get("text"), str)).strip()
        if not text:
            raise ValueError("Gemini returned an empty response")
        usage = data.get("usageMetadata", {})
        return LlmResult(
            text=text,
            model=model,
            tokens_in=usage.get("promptTokenCount", 0),
            tokens_out=usage.get("candidatesTokenCount", 0),
            provider=self.name,
        )
