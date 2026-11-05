import json

from fastapi.testclient import TestClient

import main
from rag.llm.fallback_provider import FallbackTemplateProvider
from schemas import RagQueryRequest

REQUEST_BODY = {
    "query": "Which college can I get?",
    "student_context": {"rank": 5000, "category": "General"},
    "structured_context": [
        {"type": "college", "id": "c1", "title": "RVCE", "content": "RVCE CSE closing rank around 5200."},
    ],
    "conversation_history": [],
}


async def _fake_resolve_llm_provider(pool, settings):
    return FallbackTemplateProvider()


def test_rag_query_end_to_end_with_stubbed_provider(monkeypatch):
    """First API-level test for main.py: exercises the whole pipeline —
    intent classification, retrieval (merging the caller-supplied
    structured_context), prompt building, the LLM call, response
    validation, citations, and suggestions — through the real HTTP layer.
    The LLM provider is stubbed to avoid a real network call; retrieval
    still runs for real against the test database.
    """
    monkeypatch.setattr(main, "resolve_llm_provider", _fake_resolve_llm_provider)
    monkeypatch.setattr(main.settings, "internal_token", None)

    with TestClient(main.app) as client:
        resp = client.post("/rag/query", json=REQUEST_BODY)

    assert resp.status_code == 200
    data = resp.json()
    assert "verified record" in data["answer"]
    assert "RVCE" not in data["answer"]
    assert data["reasoning"] == ""
    assert data["provider"] == "fallback"
    assert data["degraded"] is True
    assert data["tokens_in"] == 0
    assert data["tokens_out"] == 0
    assert 0.0 <= data["confidence_score"] <= 1.0
    assert data["sources_cited"] == []


def test_health_endpoint_reports_providers():
    with TestClient(main.app) as client:
        resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "llm_provider" in body and "embedding_provider" in body


def test_rag_query_stream_final_frame_includes_token_usage(monkeypatch):
    monkeypatch.setattr(main, "resolve_llm_provider", _fake_resolve_llm_provider)
    monkeypatch.setattr(main.settings, "internal_token", None)

    with TestClient(main.app) as client:
        with client.stream("POST", "/rag/query/stream", json=REQUEST_BODY) as resp:
            assert resp.status_code == 200
            body = "".join(resp.iter_text())

    assert "event: done" in body
    done_data_line = next(
        line for line in body.splitlines() if line.startswith("data:") and "tokens_in" in line
    )
    payload = json.loads(done_data_line[len("data:"):].strip())
    assert payload["tokens_in"] == 0
    assert payload["tokens_out"] == 0
    assert payload["provider"] == "fallback"


def test_rag_query_rejects_missing_internal_token_when_configured(monkeypatch):
    monkeypatch.setattr(main.settings, "internal_token", "a-real-secret")
    with TestClient(main.app) as client:
        resp = client.post("/rag/query", json=REQUEST_BODY)
    assert resp.status_code == 401


class UnavailableProvider:
    name = "gemini"

    async def generate(self, *_args, **_kwargs):
        raise RuntimeError("provider unavailable")

    async def generate_stream(self, *_args, **_kwargs):
        raise RuntimeError("provider unavailable")
        yield ""  # Make this an async generator.


async def _stub_pool():
    return object()


async def _stub_retrieval(*_args, **_kwargs):
    from types import SimpleNamespace
    return SimpleNamespace(items=[], vector_matches=[])


async def _stub_prompt_header(_pool):
    return None


async def _stub_log_retrieval(*_args, **_kwargs):
    return None


async def _stub_failing_provider(_pool, _settings):
    return UnavailableProvider()


async def test_configured_provider_failure_uses_rule_based_fallback(monkeypatch):
    monkeypatch.setattr(main, "get_pool", _stub_pool)
    monkeypatch.setattr(main, "resolve_llm_provider", _stub_failing_provider)
    monkeypatch.setattr(main, "retrieve", _stub_retrieval)
    monkeypatch.setattr(main, "_active_prompt_header", _stub_prompt_header)
    monkeypatch.setattr(main, "log_retrieval", _stub_log_retrieval)

    response = await main._run_rag_pipeline(RagQueryRequest(query="Explain KCET and COMEDK."))
    assert response.provider == "fallback"
    assert response.degraded is True
    assert "## KCET vs COMEDK" in response.answer
    assert "Rule-based offline guidance" not in response.answer


async def test_streaming_provider_failure_returns_a_replacement_fallback_answer(monkeypatch):
    monkeypatch.setattr(main, "get_pool", _stub_pool)
    monkeypatch.setattr(main, "resolve_llm_provider", _stub_failing_provider)
    monkeypatch.setattr(main, "retrieve", _stub_retrieval)
    monkeypatch.setattr(main, "_active_prompt_header", _stub_prompt_header)
    monkeypatch.setattr(main, "log_retrieval", _stub_log_retrieval)
    monkeypatch.setattr(main.settings, "internal_token", None)

    response = await main.rag_query_stream(RagQueryRequest(query="What does closing rank mean?"))
    body = "".join([chunk async for chunk in response.body_iterator])
    assert "event: replace" in body
    assert "event: done" in body
    assert '"provider": "fallback"' in body
    assert "does not guarantee" in body


async def test_streaming_answers_basic_questions_when_postgres_is_unavailable(monkeypatch):
    async def unavailable_pool():
        raise ConnectionError("test database unavailable")

    monkeypatch.setattr(main, "get_pool", unavailable_pool)
    monkeypatch.setattr(main, "build_llm_provider", lambda _settings: FallbackTemplateProvider())
    monkeypatch.setattr(main.settings, "internal_token", None)

    questions = [
        "Explain the difference between KCET and COMEDK.",
        "What is the difference between CSE and ISE?",
        "What does closing rank mean?",
        "What is the difference between GM and KKR?",
        "Which skills should I learn for software development?",
    ]
    for question in questions:
        response = await main.rag_query_stream(RagQueryRequest(query=question))
        body = "".join([chunk async for chunk in response.body_iterator])
        assert "event: done" in body
        assert '"provider": "fallback"' in body
        assert "Rule-based offline guidance" not in body
        assert '"degraded": true' in body


async def test_streaming_falls_back_when_vector_retrieval_fails(monkeypatch):
    monkeypatch.setattr(main, "get_pool", _stub_pool)
    monkeypatch.setattr(main, "resolve_llm_provider", _fake_resolve_llm_provider)

    async def unavailable_retrieval(*_args, **_kwargs):
        raise TimeoutError("embedding service timeout")

    monkeypatch.setattr(main, "retrieve", unavailable_retrieval)
    monkeypatch.setattr(main, "_active_prompt_header", _stub_prompt_header)
    monkeypatch.setattr(main, "settings.internal_token", None)

    response = await main.rag_query_stream(RagQueryRequest(query="What does closing rank mean?"))
    body = "".join([chunk async for chunk in response.body_iterator])
    assert "event: done" in body
    assert '"provider": "fallback"' in body
    assert "Rule-based offline guidance" not in body
