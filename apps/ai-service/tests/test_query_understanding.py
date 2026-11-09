import asyncio

from rag.llm.base import LLMProvider, LlmMessage, LlmResult
from rag.prompt_builder import build_system_prompt
from rag.query_understanding import heuristic_understanding, understand_query


class _JsonProvider(LLMProvider):
    name = "fake"

    def __init__(self, text):
        self.text = text
        self.seen = None

    async def generate(self, system_prompt, history, user_query):
        self.seen = user_query
        return LlmResult(text=self.text, model="m", provider="fake")

    async def generate_stream(self, *a, **k):  # pragma: no cover
        yield ""


def test_llm_classification_is_used_and_carries_standalone_query():
    p = _JsonProvider('{"in_domain": true, "intent": "follow_up", "standalone_query": "KCET rank 12000 2A CSE colleges in Bengaluru", "declined_part": "", "missing_info": []}')
    history = [LlmMessage("user", "I got 12000 rank in KCET, 2A category")]
    u = asyncio.run(understand_query(p, "What about colleges in Bengaluru?", history))
    assert u.source == "llm" and u.intent == "follow_up" and "12000" in u.standalone_query
    assert "12000 rank" in p.seen  # history reached the classifier


def test_llm_out_of_domain():
    p = _JsonProvider('{"in_domain": false, "intent": "out_of_domain", "standalone_query": "poem"}')
    assert asyncio.run(understand_query(p, "Write a romantic poem", [])).in_domain is False


def test_unparseable_llm_output_falls_back_to_heuristic():
    u = asyncio.run(understand_query(_JsonProvider("sure!"), "How can I become a data scientist?", []))
    assert u.source == "heuristic" and u.intent == "career_roadmap"


def test_heuristic_rejects_off_topic_but_keeps_education_without_exam_names():
    assert not heuristic_understanding("Write a romantic poem", []).in_domain
    assert not heuristic_understanding("What is the weather today?", []).in_domain
    for q in ["What is the scope of biotechnology?", "Is a private college worth the cost?", "What skills should I learn to become a software engineer?"]:
        assert heuristic_understanding(q, []).in_domain, q


def test_heuristic_follow_up_and_mixed():
    hist = [LlmMessage("user", "My KCET rank is 12000")]
    assert heuristic_understanding("What about colleges in Bengaluru?", hist).intent == "follow_up"
    mixed = heuristic_understanding("Tell me a joke and explain KCET counselling", [])
    assert mixed.in_domain and mixed.declined_part


def test_intents_change_prompt_guidance():
    a = build_system_prompt({}, [], intent="branch_selection")
    b = build_system_prompt({}, [], intent="scholarship")
    assert "Detected intent: branch_selection" in a and "Detected intent: scholarship" in b
    assert a != b
