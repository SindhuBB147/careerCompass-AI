import asyncio
from typing import List

import httpx

from .base import LLMProvider, LlmMessage, LlmResult

# Google retired gemini-1.5-* and closed gemini-2.5-flash to new keys; its
# 404 for those names points at this model as the replacement.
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
# Transient "high demand" / rate-limit statuses worth one quick retry before
# the pipeline gives up and uses the rule-based fallback.
_RETRYABLE_STATUSES = {429, 503}


class GeminiProvider(LLMProvider):
    """Google Gemini via the generativelanguage REST API."""

    name = "gemini"

    def __init__(self, api_key: str, model: str = DEFAULT_GEMINI_MODEL, timeout_seconds: float = 60.0):
        self.api_key = api_key
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.base_url = "https://generativelanguage.googleapis.com/v1beta"

    async def generate(self, system_prompt: str, history: List[LlmMessage], user_query: str) -> LlmResult:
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
            for attempt in range(2):
                resp = await client.post(
                    f"{self.base_url}/models/{self.model}:generateContent",
                    headers={"x-goog-api-key": self.api_key},
                    json=payload,
                )
                if resp.status_code in _RETRYABLE_STATUSES and attempt == 0:
                    await asyncio.sleep(1.5)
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
            model=self.model,
            tokens_in=usage.get("promptTokenCount", 0),
            tokens_out=usage.get("candidatesTokenCount", 0),
            provider=self.name,
        )
