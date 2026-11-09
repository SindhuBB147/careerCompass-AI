import respx
from httpx import Response

from rag.llm.base import LlmMessage
from rag.llm.fallback_provider import FallbackTemplateProvider
from rag.llm.gemini_provider import GeminiProvider
from rag.llm.ollama_provider import OllamaProvider
from rag.llm.openai_provider import OpenAiProvider

HISTORY = [LlmMessage(role="user", content="hi")]


# ── OpenAI ────────────────────────────────────────────────────────────────────

@respx.mock
async def test_openai_generate_returns_text_and_token_usage():
    respx.post("https://api.openai.com/v1/chat/completions").mock(
        return_value=Response(200, json={
            "choices": [{"message": {"content": "RVCE's CSE cutoff is around 5000."}}],
            "model": "gpt-4o-mini",
            "usage": {"prompt_tokens": 120, "completion_tokens": 30},
        })
    )
    provider = OpenAiProvider(api_key="sk-test", model="gpt-4o-mini")
    result = await provider.generate("system prompt", HISTORY, "What's RVCE's cutoff?")
    assert result.text == "RVCE's CSE cutoff is around 5000."
    assert result.tokens_in == 120
    assert result.tokens_out == 30
    assert result.provider == "openai"


@respx.mock
async def test_openai_generate_stream_yields_deltas_and_fills_usage_sink():
    body = (
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":" world"}}]}\n\n'
        'data: {"choices":[],"usage":{"prompt_tokens":15,"completion_tokens":5}}\n\n'
        'data: [DONE]\n\n'
    )
    respx.post("https://api.openai.com/v1/chat/completions").mock(return_value=Response(200, text=body))

    provider = OpenAiProvider(api_key="sk-test", model="gpt-4o-mini")
    usage_sink: dict = {}
    chunks = [c async for c in provider.generate_stream("system", HISTORY, "query", usage_sink=usage_sink)]
    assert "".join(chunks) == "Hello world"
    assert usage_sink == {"tokens_in": 15, "tokens_out": 5}


@respx.mock
async def test_azure_openai_uses_deployment_path_and_api_key_header():
    route = respx.post(
        "https://my-resource.openai.azure.com/openai/deployments/my-deployment/chat/completions"
    ).mock(return_value=Response(200, json={
        "choices": [{"message": {"content": "Azure answer"}}],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1},
    }))
    provider = OpenAiProvider(
        api_key="azure-key", model="my-deployment", base_url="https://my-resource.openai.azure.com",
        api_version="2024-06-01", is_azure=True,
    )
    result = await provider.generate("system", HISTORY, "query")
    assert result.text == "Azure answer"
    assert result.provider == "azure_openai"
    assert route.calls.last.request.headers["api-key"] == "azure-key"


# ── Gemini ────────────────────────────────────────────────────────────────────

@respx.mock
async def test_gemini_generate_returns_text_and_token_usage():
    respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent").mock(
        return_value=Response(200, json={
            "candidates": [{"content": {"parts": [{"text": "Gemini's answer."}]}}],
            "usageMetadata": {"promptTokenCount": 40, "candidatesTokenCount": 10},
        })
    )
    provider = GeminiProvider(api_key="gm-test", model="gemini-1.5-flash")
    result = await provider.generate("system", HISTORY, "query")
    assert result.text == "Gemini's answer."
    assert result.tokens_in == 40
    assert result.tokens_out == 10


@respx.mock
async def test_gemini_generate_stream_falls_back_to_base_default_and_fills_usage_sink():
    respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent").mock(
        return_value=Response(200, json={
            "candidates": [{"content": {"parts": [{"text": "full answer"}]}}],
            "usageMetadata": {"promptTokenCount": 3, "candidatesTokenCount": 7},
        })
    )
    provider = GeminiProvider(api_key="gm-test", model="gemini-1.5-flash")
    usage_sink: dict = {}
    chunks = [c async for c in provider.generate_stream("system", HISTORY, "query", usage_sink=usage_sink)]
    assert chunks == ["full answer"]  # base default: one chunk, the whole answer
    assert usage_sink == {"tokens_in": 3, "tokens_out": 7}


@respx.mock
async def test_gemini_rejects_empty_or_malformed_candidate_for_pipeline_fallback():
    respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent").mock(
        return_value=Response(200, json={"candidates": []})
    )
    provider = GeminiProvider(api_key="gm-test", model="gemini-1.5-flash")
    import pytest
    with pytest.raises(ValueError, match="no usable candidate"):
        await provider.generate("system", HISTORY, "query")


@respx.mock
async def test_gemini_sends_key_in_header_not_query_string():
    route = respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent").mock(
        return_value=Response(200, json={"candidates": [{"content": {"parts": [{"text": "ok"}]}}]})
    )
    provider = GeminiProvider(api_key="gm-test")
    await provider.generate("system", HISTORY, "query")
    request = route.calls.last.request
    assert request.headers["x-goog-api-key"] == "gm-test"
    assert "key=" not in str(request.url)


@respx.mock
async def test_gemini_retries_on_high_demand_503(monkeypatch):
    monkeypatch.setattr("rag.llm.gemini_provider._RETRY_DELAYS", (0.0, 0.0, 0.0))
    route = respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent").mock(
        side_effect=[
            Response(503, json={"error": {"code": 503, "status": "UNAVAILABLE"}}),
            Response(200, json={"candidates": [{"content": {"parts": [{"text": "after retry"}]}}]}),
        ]
    )
    provider = GeminiProvider(api_key="gm-test")
    result = await provider.generate("system", HISTORY, "query")
    assert result.text == "after retry"
    assert route.call_count == 2


@respx.mock
async def test_gemini_raises_after_retries_exhausted_so_pipeline_can_fall_back(monkeypatch):
    monkeypatch.setattr("rag.llm.gemini_provider._RETRY_DELAYS", (0.0, 0.0, 0.0))
    import httpx
    import pytest
    respx.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent").mock(
        return_value=Response(503, json={"error": {"code": 503}})
    )
    provider = GeminiProvider(api_key="gm-test")
    with pytest.raises(httpx.HTTPStatusError):
        await provider.generate("system", HISTORY, "query")


# ── Ollama ────────────────────────────────────────────────────────────────────

@respx.mock
async def test_ollama_generate_returns_text_and_token_usage():
    respx.post("http://localhost:11434/api/chat").mock(
        return_value=Response(200, json={
            "message": {"content": "Ollama's answer."},
            "prompt_eval_count": 22, "eval_count": 9,
        })
    )
    provider = OllamaProvider(model="llama3.1")
    result = await provider.generate("system", HISTORY, "query")
    assert result.text == "Ollama's answer."
    assert result.tokens_in == 22
    assert result.tokens_out == 9


@respx.mock
async def test_ollama_generate_stream_yields_deltas_and_fills_usage_sink_from_done_line():
    body = (
        '{"message":{"content":"Hello"}}\n'
        '{"message":{"content":" there"}}\n'
        '{"done":true,"prompt_eval_count":6,"eval_count":4}\n'
    )
    respx.post("http://localhost:11434/api/chat").mock(return_value=Response(200, text=body))

    provider = OllamaProvider(model="llama3.1")
    usage_sink: dict = {}
    chunks = [c async for c in provider.generate_stream("system", HISTORY, "query", usage_sink=usage_sink)]
    assert "".join(chunks) == "Hello there"
    assert usage_sink == {"tokens_in": 6, "tokens_out": 4}


# ── Fallback (no HTTP, no mocking needed) ────────────────────────────────────

async def test_fallback_provider_answers_from_context_block_and_is_degraded():
    system_prompt = (
        "Header text.\n\n## Student Profile\nNo profile.\n\n"
        "## Context\n[S1] (college) RVCE: closing rank 5000."
    )
    provider = FallbackTemplateProvider()
    result = await provider.generate(system_prompt, HISTORY, "Which college can I get?")
    assert "verified record" in result.text
    assert "RVCE" not in result.text
    assert result.degraded is True
    assert result.provider == "fallback"


async def test_fallback_provider_admits_no_data_when_context_heading_absent():
    system_prompt = "Header text with no context section in this prompt at all."
    provider = FallbackTemplateProvider()
    result = await provider.generate(system_prompt, HISTORY, "Some question")
    assert "temporarily unavailable" in result.text


async def test_fallback_provider_quotes_question_specific_documents_when_no_guidance_matches():
    provider = FallbackTemplateProvider(documents=[("S2", "Biotech careers", "Biotechnology graduates work in pharma and research.")])
    result = await provider.generate("", [], "Is biotechnology good for pharma research?")
    assert "[S2]" in result.text and "Biotechnology graduates" in result.text


async def test_fallback_provider_gives_basic_kcet_comedk_guidance_without_cutoff_claims():
    provider = FallbackTemplateProvider()
    prompt = "## Context\n(no relevant data retrieved for this query)"
    result = await provider.generate(prompt, [], "Explain the difference between KCET and COMEDK.")
    assert "## KCET vs COMEDK" in result.text
    assert "Rule-based offline guidance" not in result.text
    assert "Available CareerCompass context" not in result.text
    assert "KEA" in result.text and "separate entrance" in result.text
    assert "closing rank" not in result.text
    assert result.provider == "fallback" and result.degraded is True


async def test_fallback_provider_explains_cutoff_concept_but_never_invents_a_rank():
    provider = FallbackTemplateProvider()
    result = await provider.generate(
        "## Context\n(no relevant data retrieved for this query)", [], "What does closing rank mean?"
    )
    assert "last allotted rank" in result.text
    assert "cannot guarantee" in result.text
    assert "verified record" in result.text
    # Answers are Markdown (rendered by the web chat) — headings are expected.
    assert result.text.startswith("## Comparing ranks and cutoffs")


async def test_fallback_provider_answers_branch_and_skill_questions():
    provider = FallbackTemplateProvider()
    prompt = "## Context\n(no relevant data retrieved for this query)"
    cse_ise = await provider.generate(prompt, [], "What is the difference between CSE and ISE?")
    software = await provider.generate(prompt, [], "Which skills should I learn for software development?")
    assert "## CSE vs ISE" in cse_ise.text and "programming" in cse_ise.text
    assert "Git" in software.text and "data structures" in software.text


async def test_fallback_provider_has_relevant_roadmaps_and_never_echoes_internal_prompt():
    provider = FallbackTemplateProvider()
    for query, expected in [
        ("Give me a Java developer roadmap", "Java developer roadmap"),
        ("How do I prepare for a software interview?", "Software interview preparation"),
        # A resume-for-internship question gets the more specific resume guidance.
        ("How can I prepare my resume for an internship?", "Resume improvement"),
        ("How do I get an internship?", "Internship preparation"),
        ("How do I start learning cybersecurity?", "Cybersecurity roadmap"),
    ]:
        result = await provider.generate("## Context\nINTERNAL MEMORY: hidden", [], query)
        assert expected.lower() in result.text.lower()
        assert "INTERNAL MEMORY" not in result.text
        assert "system prompt" not in result.text.lower()


async def test_fallback_unsupported_question_asks_for_clarification_without_inventing():
    provider = FallbackTemplateProvider()
    result = await provider.generate("", [], "What is the exact 2027 scholarship cutoff for X?")
    assert "verified record" in result.text
    assert "chance" not in result.text.lower()


async def test_fallback_provider_stream_uses_base_default_and_zero_usage():
    provider = FallbackTemplateProvider()
    usage_sink: dict = {}
    system_prompt = "Header.\n\n## Student Profile\nNone.\n\n## Context\n[S1] (college) X: details."
    chunks = [c async for c in provider.generate_stream(system_prompt, HISTORY, "q", usage_sink=usage_sink)]
    assert len(chunks) == 1
    assert usage_sink == {"tokens_in": 0, "tokens_out": 0}


async def test_fallback_lists_verified_cutoff_records_with_citation_tags():
    provider = FallbackTemplateProvider(verified_records=[
        ("S2", "Verified KCET GM Computer Science closing ranks at R.V. College of Engineering",
         "Computer Science Engineering (2023): R1 242, R2 260."),
    ])
    result = await provider.generate("", [], "What was the KCET closing rank for CSE at RVCE for GM?")
    assert result.text.startswith("## Verified cutoff records")
    assert "R1 242, R2 260" in result.text and "[S2]" in result.text
    assert "cannot guarantee" in result.text
    assert "don’t have a verified record" not in result.text
    assert result.degraded is True


async def test_fallback_ignores_records_for_non_cutoff_questions():
    provider = FallbackTemplateProvider(verified_records=[("S1", "Verified cutoff", "CSE (2023): R1 242.")])
    result = await provider.generate("", [], "How do I prepare for a software interview?")
    assert "R1 242" not in result.text
    assert "Software interview preparation" in result.text


async def test_fallback_reports_checked_but_missing_cutoffs_without_estimating():
    provider = FallbackTemplateProvider(missing_records=[("S3", "No verified COMEDK GM Electronics & Communication cutoff at B.M.S. College of Engineering")])
    result = await provider.generate("", [], "COMEDK GM cutoff for ECE at BMSCE?")
    assert "Verified cutoff records" not in result.text
    assert "I checked CareerCompass’s verified cutoff data" in result.text and "[S3]" in result.text
    assert "won’t estimate" in result.text


MARKS_CARD = (
    "Karnataka PUC Board - Marks Card 2026\n"
    "Student: Test Student\n"
    "Physics 88\n"
    "Chemistry 91\n"
    "Mathematics 95"
)
FENCE = "`" * 3


async def test_fallback_quotes_the_attached_file_verbatim_when_asked_to_summarise_it():
    provider = FallbackTemplateProvider(attachments=[("S1", "Attached file: marks-card.pdf (PDF, 1 page)", MARKS_CARD)])
    result = await provider.generate("", [], "summarise my attached marks card")
    assert result.text.startswith("## Attached file: marks-card.pdf (PDF, 1 page) [S1]")
    assert f"{FENCE}text\n{MARKS_CARD}\n{FENCE}" in result.text
    assert "can’t summarise or interpret files" in result.text
    assert result.degraded is True and result.provider == "fallback"


async def test_fallback_quotes_only_matching_lines_for_a_specific_follow_up():
    provider = FallbackTemplateProvider(attachments=[("S2", "Attached file: marks-card.pdf (PDF, 1 page)", MARKS_CARD)])
    result = await provider.generate("", [], "what did I score in chemistry?")
    assert "Lines in your file that mention “chemistry”" in result.text
    assert f"{FENCE}text\nChemistry 91\n{FENCE}" in result.text
    assert "Physics 88" not in result.text
    assert "[S2]" in result.text


async def test_fallback_keeps_normal_guidance_when_the_question_is_not_about_the_file():
    provider = FallbackTemplateProvider(attachments=[("S1", "Attached file: resume.docx (DOCX)", "Skills: Java, SQL")])
    result = await provider.generate("", [], "How do I prepare for a software interview?")
    assert "Skills: Java" not in result.text
    assert "Software interview preparation" in result.text


async def test_fallback_without_attachments_never_claims_to_have_read_a_file():
    result = await FallbackTemplateProvider().generate("", [], "summarise my attached marks card")
    assert "word for word" not in result.text
    assert "Lines in your file" not in result.text


async def test_fallback_limits_long_files_and_neutralises_markdown_in_them():
    long_file = "\n".join(f"Row {i}: value" for i in range(60)) + "\n" + FENCE + "\n# not a heading"
    provider = FallbackTemplateProvider(attachments=[("S1", "Attached file: notes.txt (TXT)", long_file)])
    result = await provider.generate("", [], "read my uploaded file")
    assert "Showing the first 20 of 62 lines." in result.text
    assert "Row 19: value" in result.text and "Row 20: value" not in result.text
    assert result.text.count(FENCE) == 2  # the file cannot close the quote block early


async def test_fallback_does_not_hijack_admissions_questions_that_mention_documents():
    provider = FallbackTemplateProvider(attachments=[("S1", "Attached file: marks-card.pdf (PDF, 1 page)", MARKS_CARD)])
    for query in ("What documents do I need for KCET counselling?", "How do I write a good resume?"):
        result = await provider.generate("", [], query)
        assert "word for word" not in result.text and "Lines in your file" not in result.text, query


async def test_fallback_finds_lines_for_a_question_about_my_resume():
    provider = FallbackTemplateProvider(attachments=[("S1", "Attached file: resume.docx (DOCX)", "Projects: Campus app\nSkills: Java, SQL")])
    result = await provider.generate("", [], "what does my resume say about projects?")
    assert "Lines in your file that mention “projects”" in result.text
    assert "Projects: Campus app" in result.text and "Skills: Java" not in result.text


# ── Fallback: answers written by Nest's counsellor tools ────────────────────

async def test_fallback_provider_returns_tool_answer_verbatim_and_cites_its_records():
    summary = "## Colleges for KCET rank 5,000 · GM · CSE\n- **Alpha College** — closing rank 5,600 · Target"
    provider = FallbackTemplateProvider(tool_answer=summary, tool_sources=["S2"])
    result = await provider.generate("## Context\n(irrelevant)", [], "I got 5000 rank in KCET. Suggest colleges for CSE.")
    assert result.text.startswith(summary)
    assert "[S2]" in result.text
    assert result.degraded is True and result.provider == "fallback"


async def test_fallback_provider_tool_answer_without_records_has_no_citation():
    provider = FallbackTemplateProvider(tool_answer="To check which colleges fit you, I need your **rank**.")
    result = await provider.generate("", [], "Which colleges can I get?")
    assert result.text == "To check which colleges fit you, I need your **rank**."


async def test_fallback_provider_prefers_quoting_the_students_file_over_tool_answer():
    provider = FallbackTemplateProvider(
        tool_answer="## Scholarships", attachments=[("S1", "Attached file: marks.txt (TXT)", "Physics 88\nChemistry 91")],
    )
    result = await provider.generate("", [], "what does my attached marks card say about chemistry?")
    assert "Chemistry 91" in result.text
    assert "## Scholarships" not in result.text


@respx.mock
async def test_gemini_moves_to_next_model_when_daily_quota_exhausted(monkeypatch):
    monkeypatch.setattr("rag.llm.gemini_provider._RETRY_DELAYS", (0.0, 0.0, 0.0))
    base = "https://generativelanguage.googleapis.com/v1beta/models/"
    respx.post(base + "main-model:generateContent").mock(return_value=Response(429, text="GenerateRequestsPerDayPerProjectPerModel"))
    respx.post(base + "lite-model:generateContent").mock(return_value=Response(200, json={"candidates": [{"content": {"parts": [{"text": "from lite"}]}}]}))
    provider = GeminiProvider(api_key="k", model="main-model", fallback_models=["lite-model"])
    result = await provider.generate("s", [], "q")
    assert result.text == "from lite" and result.model == "lite-model"
