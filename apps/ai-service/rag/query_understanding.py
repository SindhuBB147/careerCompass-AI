"""Query understanding: domain relevance + fine-grained intent, decided per
question before anything is retrieved or generated.

The language model classifies the question with the conversation in view (so
"what about Bengaluru?" is understood as a follow-up, misspellings and
abbreviations are handled, and a question that never names an exam can still
be in scope). When no model is reachable, a lexical scorer gives a
conservative answer: it only rejects a question when it clearly matches an
off-topic pattern and nothing in it or the recent conversation is about
education or careers.
"""

import asyncio
import json
import logging
import re
from dataclasses import dataclass, field
from typing import List, Optional

from rag.llm.base import LLMProvider, LlmMessage

logger = logging.getLogger(__name__)

INTENTS = {
    "admission_prediction": "which colleges/branches a rank or score can get, admission chances",
    "college_discovery": "finding or listing colleges by location, branch, type, quality",
    "college_comparison": "comparing specific colleges, or government vs private / types of colleges",
    "branch_selection": "choosing or comparing branches, courses, specialisations (CSE vs ISE, AI&ML)",
    "kcet_counselling": "KCET/KEA exam, counselling rounds, option entry, documents",
    "comedk_counselling": "COMEDK UGET exam and counselling",
    "neet_counselling": "NEET, MCC/KEA medical counselling, MBBS/BDS/AYUSH admissions",
    "eligibility_reservation": "eligibility criteria, quotas, categories, reservation, domicile",
    "cutoff_analysis": "historical cutoffs or closing ranks",
    "scholarship": "scholarships, fee waivers, financial aid",
    "financial_planning": "fees, cost of study, hostel, loans, budgeting, ROI",
    "placements": "placements, packages, recruiters, college outcomes",
    "career_exploration": "career options and scope after a course or in a field",
    "skill_development": "skills, certifications, internships, interview prep",
    "career_roadmap": "step-by-step path to become a specific role",
    "higher_education": "postgraduate study, MS/MTech/MBA/MD, GATE, studying abroad",
    "general_guidance": "other education/student guidance (exam prep, study plans, what an exam is)",
    "follow_up": "continues or refines the previous question using earlier details",
}

# Legacy buckets that the retriever's doc-type hints and suggestion_service
# templates are keyed on.
LEGACY_BUCKET = {
    "admission_prediction": "admissions", "college_discovery": "admissions", "cutoff_analysis": "admissions",
    "kcet_counselling": "process", "comedk_counselling": "process", "neet_counselling": "process",
    "eligibility_reservation": "process", "college_comparison": "college_info", "placements": "college_info",
    "branch_selection": "admissions", "scholarship": "scholarship", "financial_planning": "financial",
    "career_exploration": "career", "skill_development": "career", "career_roadmap": "career",
    "higher_education": "career", "general_guidance": "general", "follow_up": "general",
    "out_of_domain": "general",
}

OUT_OF_DOMAIN_REPLY = (
    "I'm designed to help with college admissions, KCET, COMEDK, NEET, scholarships, education planning, "
    "and career guidance. I can help you with questions in these areas. What would you like to explore?"
)


@dataclass
class QueryUnderstanding:
    in_domain: bool
    intent: str
    standalone_query: str
    declined_part: str = ""
    missing_info: List[str] = field(default_factory=list)
    source: str = "heuristic"  # "llm" | "heuristic"

    @property
    def legacy_bucket(self) -> str:
        return LEGACY_BUCKET.get(self.intent, "general")


# ── LLM classifier ───────────────────────────────────────────────────────────

_CLASSIFIER_PROMPT = """You route questions for CareerCompass AI, a guidance assistant for Indian students
(mainly Karnataka) about: KCET, COMEDK, NEET and other entrance exams; engineering, medical and other
colleges; courses and branches; admissions, eligibility, quotas, reservation, counselling; cutoffs;
fees, costs, scholarships, education loans; placements; careers, skills, career roadmaps; higher studies.

A question is IN DOMAIN if it concerns education, admissions, colleges, courses, exams, studying,
student finances, careers, jobs, skills or professional development — even if it names no exam.
Short follow-ups ("what about Bengaluru?", "and for 2A?") are in domain when the conversation is.
It is OUT OF DOMAIN only when it is clearly about something else (poems, jokes, recipes, weather,
sports results, crypto trading, entertainment, politics, general coding tasks unrelated to learning).
If part of the question is in domain and part is not, it is in domain; put the unrelated part in
"declined_part". If you are unsure, treat it as in domain.

Intents (pick the single best one):
{intents}

Reply with ONLY a JSON object, no prose:
{{"in_domain": true|false, "intent": "<intent or out_of_domain>",
 "standalone_query": "<the question rewritten to stand alone, carrying over rank, exam, category,
   branch, location and other details stated earlier in the conversation; corrected spelling>",
 "declined_part": "<unrelated part of a mixed question, else empty>",
 "missing_info": ["<details genuinely required to answer well that the student has not given anywhere,
   e.g. rank, exam, category; empty if none>"]}}"""


def _classifier_prompt() -> str:
    lines = "\n".join(f"- {name}: {desc}" for name, desc in INTENTS.items())
    return _CLASSIFIER_PROMPT.format(intents=lines)


def _parse_json(text: str) -> Optional[dict]:
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


async def _classify_with_llm(provider: LLMProvider, query: str, history: List[LlmMessage], timeout: float) -> Optional[QueryUnderstanding]:
    # Only the last few turns matter for resolving references; keep it cheap.
    convo = "\n".join(f"{t.role}: {t.content[:400]}" for t in history[-6:]) or "(no earlier messages)"
    prompt = f"Conversation so far:\n{convo}\n\nNew student message:\n{query}"
    result = await asyncio.wait_for(provider.generate(_classifier_prompt(), [], prompt), timeout=timeout)
    data = _parse_json(result.text)
    if not data or "in_domain" not in data:
        return None
    in_domain = bool(data.get("in_domain"))
    intent = str(data.get("intent") or "").strip()
    if not in_domain:
        intent = "out_of_domain"
    elif intent not in INTENTS:
        intent = "general_guidance"
    standalone = str(data.get("standalone_query") or "").strip() or query
    missing = [str(m) for m in (data.get("missing_info") or []) if str(m).strip()][:4]
    return QueryUnderstanding(
        in_domain=in_domain, intent=intent, standalone_query=standalone[:1000],
        declined_part=str(data.get("declined_part") or "").strip()[:300], missing_info=missing, source="llm",
    )


# ── Heuristic backup ─────────────────────────────────────────────────────────

_DOMAIN_TERMS = re.compile(
    r"\b(kcet|cet|comedk|neet|jee|gate|cat|kea|mcc|nta|uget|exam\w*|entrance|counsel+ing|rank|cutoffs?|closing|"
    r"colleges?|universit\w+|institut\w+|campus|admissions?|admit|seats?|quota|reservation|category|domicile|"
    r"eligib\w+|branch\w*|courses?|degree|b\.?e|b\.?tech|m\.?tech|mbbs|bds|bams|nursing|pharmacy|engineer\w*|"
    r"medic\w+|cse|ise|ece|eee|aiml|ai|ml|mechanical|civil|biotech\w*|computer science|data scien\w+|"
    r"scholarships?|fees?|tuition|hostel|loan|budget|cost|afford|placements?|packages?|recruit\w*|nirf|naac|"
    r"careers?|jobs?|roles?|skills?|internships?|interview|resume|roadmap|become|scope|specialis\w+|specializ\w+|"
    r"higher stud\w+|masters|ms|mba|md|ms abroad|study|studies|student|syllabus|subjects?|semester|marks|pu|puc|"
    r"12th|class 12|board|documents?|government|private|aided)\b",
    re.IGNORECASE,
)
_OFF_TOPIC = re.compile(
    r"\b(poem|poetry|joke|jokes|recipe|cook\w*|weather|forecast|cricket|football|ipl|match score|who won|"
    r"crypto\w*|bitcoin|stock tips?|trading|movie|film|song|lyrics|celebrity|politic\w*|election|horoscope|"
    r"dating|romantic|love letter|story about|game in python|write a game)\b",
    re.IGNORECASE,
)
_HEURISTIC_INTENTS = [
    ("career_roadmap", r"\b(roadmap|how (do|can|to) (i )?become|steps to become|path to become|become an? )"),
    ("neet_counselling", r"\b(neet|mbbs|bds|medical counsel|mcc)\b"),
    ("comedk_counselling", r"\bcomedk\b"),
    ("scholarship", r"\b(scholarship|fee waiver|financial aid|freeship|stipend)"),
    ("financial_planning", r"\b(cost|fees?|expense|budget|loan|emi|afford|how much|tuition|hostel)\b"),
    ("college_comparison", r"\b(compare|comparison|vs\.?|versus|difference between|better)\b.*\bcolleges?\b|\bgovernment (and|vs|or) private\b"),
    ("branch_selection", r"\b(difference between|compare|vs\.?|versus|which branch|choose (a |the )?branch|cse|ise|ece|aiml|ai ?& ?ml)\b"),
    ("cutoff_analysis", r"\b(cutoffs?|closing rank)\b"),
    ("admission_prediction", r"\b(rank|chances?|can i get|will i get|admission chance)\b"),
    ("eligibility_reservation", r"\b(eligib\w+|reservation|quota|category|domicile)\b"),
    ("kcet_counselling", r"\b(kcet|kea|option entry|counsel+ing)\b"),
    ("placements", r"\b(placements?|packages?|recruiters?)\b"),
    ("career_exploration", r"\b(career|scope|job opportunit|after (b\.?e|btech|biotech))"),
    ("skill_development", r"\b(skills?|certification|internship|interview|resume)\b"),
    ("higher_education", r"\b(masters|ms abroad|mtech|m\.tech|mba|gate|higher stud|postgrad)"),
    ("college_discovery", r"\bcolleges?\b"),
]


def heuristic_understanding(query: str, history: List[LlmMessage]) -> QueryUnderstanding:
    q = query.lower()
    domain_hits = len(_DOMAIN_TERMS.findall(q))
    off_topic = bool(_OFF_TOPIC.search(q))
    recent = " ".join(t.content for t in history[-4:])
    convo_in_domain = bool(_DOMAIN_TERMS.search(recent))
    short_follow_up = len(q.split()) <= 8 and convo_in_domain and bool(
        re.search(r"^(what about|how about|and|also|in|for|then|what if)\b|\b(those|these|them|that|it)\b", q.strip())
    )

    if off_topic and domain_hits == 0:
        return QueryUnderstanding(False, "out_of_domain", query)
    if domain_hits == 0 and not short_follow_up and not convo_in_domain:
        # Nothing educational and no conversation to lean on: only reject
        # obvious small-talk; otherwise let the answer step ask what they mean.
        if re.search(r"\b(weather|time is it|news|joke|poem|recipe|song)\b", q):
            return QueryUnderstanding(False, "out_of_domain", query)

    intent = "follow_up" if short_follow_up else "general_guidance"
    for name, pattern in _HEURISTIC_INTENTS:
        if re.search(pattern, q):
            intent = name if not short_follow_up else "follow_up"
            break
    declined = ""
    if off_topic and domain_hits:
        m = _OFF_TOPIC.search(q)
        declined = m.group(0) if m else ""
    return QueryUnderstanding(True, intent, query, declined_part=declined)


async def understand_query(
    provider: Optional[LLMProvider], query: str, history: List[LlmMessage], timeout: float = 15.0,
) -> QueryUnderstanding:
    if provider is not None and getattr(provider, "name", "fallback") != "fallback":
        try:
            understood = await _classify_with_llm(provider, query, history, timeout)
            if understood:
                return understood
        except Exception as exc:  # noqa: BLE001 — classification is best-effort
            logger.warning("LLM query classification failed; using heuristic (%s)", type(exc).__name__)
    return heuristic_understanding(query, history)
