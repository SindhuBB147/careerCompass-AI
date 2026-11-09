import re
from typing import List, Optional, Sequence, Tuple

from .base import LLMProvider, LlmMessage, LlmResult

# Words that show the student is asking about a file they attached:
# "attached"/"uploaded" anywhere, or a file word owned by the student ("my
# marks card", "this pdf"). A bare "documents" ("what documents do I need for
# counselling?") is an admissions question, not a reference to the file.
# Keep in sync with ATTACHMENT_REFERENCE in Nest's context-aggregator.service.ts.
_ATTACHMENT_REFERENCE = re.compile(
    r"\b(attach\w*|upload\w*)\b"
    r"|\b(my|this|that)\s+(?:\w+\s+){0,2}(files?|documents?|docs?|docx|pdf|txt|marks? ?(card|sheet|memo)s?|"
    r"marksheets?|grade ?cards?|score ?cards?|transcripts?|resume|cv|report ?cards?)\b",
    re.IGNORECASE,
)
_QUERY_STOPWORDS = {
    "the", "and", "for", "are", "was", "what", "which", "who", "how", "why", "when", "where", "does", "did", "can",
    "could", "should", "would", "will", "with", "from", "this", "that", "these", "those", "there", "their", "about",
    "into", "your", "you", "have", "has", "had", "its", "not", "but", "all", "any", "tell", "give", "show", "please",
    "get", "got", "score", "scored", "marks", "mark", "much", "many", "say", "says", "said", "mention", "mentioned",
    "attached", "attachment", "attach", "file", "document", "doc", "pdf", "docx", "txt", "uploaded", "upload",
    "summarise", "summarize", "summary", "explain", "read", "check", "review", "see", "look", "based", "find",
}
_MAX_QUOTED_LINES = 20
_MAX_QUOTED_CHARS = 1500
_MAX_MATCHED_LINES = 8
_FENCE = "`" * 3


class FallbackTemplateProvider(LLMProvider):
    """Deterministic student guidance for use when an LLM is unavailable.

    `verified_records` are (tag, title, content) cutoff records that Nest
    looked up in CareerCompass's own database for this question (context
    items of type "cutoff"). They are real, verified data — so when the
    student asks for a cutoff and such records exist, they are listed
    verbatim with their [S#] tags (which become citations) instead of the
    template claiming no record exists. Nothing is estimated or invented.

    `attachments` are (tag, title, content) items of type "attachment": text
    Nest extracted from files the student attached to this conversation.
    Guidance mode cannot summarise or interpret a file. When the student
    asks about one, it quotes the matching lines (or the opening of the file)
    word for word, with the [S#] tag, and says plainly that it is quoting,
    not summarising.
    """

    name = "fallback"
    MAX_RECORDS = 3
    MAX_ATTACHMENTS = 2

    def __init__(
        self,
        verified_records: Optional[Sequence[Tuple[str, str, str]]] = None,
        missing_records: Optional[Sequence[Tuple[str, str]]] = None,
        attachments: Optional[Sequence[Tuple[str, str, str]]] = None,
        tool_answer: Optional[str] = None,
        tool_sources: Optional[Sequence[str]] = None,
        documents: Optional[Sequence[Tuple[str, str, str]]] = None,
    ):
        # (tag, title, content) knowledge-base chunks retrieved for this
        # question; quoted when no specific guidance applies, so degraded
        # answers still differ by question instead of repeating one template.
        self.documents = list(documents or [])[:2]
        self.tool_answer = (tool_answer or "").strip()
        self.tool_sources = list(tool_sources or [])
        self.verified_records = list(verified_records or [])[: self.MAX_RECORDS]
        # (tag, title) of lookups Nest ran that found no verified row.
        self.missing_records = list(missing_records or [])[: self.MAX_RECORDS]
        self.attachments = list(attachments or [])[: self.MAX_ATTACHMENTS]

    def _missing_note(self) -> str:
        checked = "; ".join(f"{title} [{tag}]" for tag, title in self.missing_records)
        return (
            f"\n\nI checked CareerCompass’s verified cutoff data: {checked}. I won’t estimate a rank for it — "
            "compare the same exam, branch, category or seat type, year, and round on the Predictions page or in the current official bulletin."
        )

    async def generate(self, system_prompt: str, history: List[LlmMessage], user_query: str) -> LlmResult:
        guidance = self._guidance_for(user_query)
        attachment_answer = self._attachment_answer(user_query, guidance)
        if attachment_answer:
            return LlmResult(text=attachment_answer, model="fallback-template", provider=self.name, degraded=True)
        if self.tool_answer:
            # Written by Nest from CareerCompass records for this exact
            # question; returned verbatim, never paraphrased.
            cite = " ".join(f"[{tag}]" for tag in self.tool_sources)
            text = self.tool_answer + (f"\n\nSource: CareerCompass verified records {cite}" if cite else "")
            return LlmResult(text=text, model="fallback-template", provider=self.name, degraded=True)
        relevant_docs = self._relevant_documents(user_query)
        if (not guidance or guidance.startswith("For a college or admission comparison")) and relevant_docs:
            excerpts = "\n\n".join(
                f"**{title}** [{tag}]\n> " + content.strip()[:600].replace("\n", "\n> ") for tag, title, content in relevant_docs
            )
            return LlmResult(
                text=("The AI counsellor model is temporarily unavailable, so I can't write a full answer right now. "
                      "Here is what CareerCompass's knowledge base says that is relevant to your question:\n\n" + excerpts +
                      "\n\nPlease ask again in a little while for a complete, personalised answer."),
                model="fallback-template", provider=self.name, degraded=True,
            )
        if not guidance:
            guidance = (
                "The AI counsellor model is temporarily unavailable, and I don't have a prepared answer for this question. "
                "Please try again in a little while, or ask about a specific exam, branch, college or career goal."
            )
        if self.verified_records and self._needs_verified_data(user_query):
            lines = "\n".join(f"- **{title}** [{tag}]: {content}" for tag, title, content in self.verified_records)
            text = (
                "## Verified cutoff records\n" + lines + "\n\n"
                "These are historical closing ranks for the exact exam, category, course and round shown — "
                "useful for a shortlist, but they cannot guarantee a future seat.\n\n" + guidance
            )
            if self.missing_records:
                text += self._missing_note()
            return LlmResult(text=text, model="fallback-template", provider=self.name, degraded=True)

        data_note = ""
        if self.missing_records and self._needs_verified_data(user_query):
            data_note = self._missing_note()
        elif self._needs_verified_data(user_query):
            data_note = (
                "\n\nI don’t have a verified record for the specific college, cutoff, or current rule you asked about, "
                "so I won’t estimate it. Compare the same exam, branch, category or seat type, year, and round in "
                "the Predictions page or the current official bulletin."
            )
        return LlmResult(text=guidance + data_note, model="fallback-template", provider=self.name, degraded=True)

    def _relevant_documents(self, query: str) -> List[Tuple[str, str, str]]:
        """Only passages that share real words with the question — vector
        search always returns its nearest chunks, even when none is about the
        question, and quoting those would be misleading."""
        terms = [t for t in self._query_terms(query) if t not in {"college", "colleges", "engineering", "students", "student"}]
        if not terms:
            return []
        need = 1 if len(terms) <= 2 else 2
        return [d for d in self.documents if sum(1 for t in terms if t in (d[1] + " " + d[2]).lower()) >= need]

    # ── Student attachments ──────────────────────────────────────────────────

    @staticmethod
    def _query_terms(query: str) -> List[str]:
        words = re.findall(r"[^\W_]+", query.lower())
        return list(dict.fromkeys(w for w in words if len(w) >= 3 and w not in _QUERY_STOPWORDS))

    @staticmethod
    def _file_lines(content: str) -> List[str]:
        # Drop Nest's excerpt note; keep the student's own text exactly.
        return [ln for ln in content.split("\n") if ln.strip() and not ln.startswith("(Excerpt — ")]

    @staticmethod
    def _quote(lines: List[str]) -> str:
        # A fenced block shows the file's text verbatim and stops any
        # markdown inside the student's file from being rendered.
        body = "\n".join(ln.replace(_FENCE, "'''") for ln in lines)
        return f"{_FENCE}text\n{body}\n{_FENCE}"

    def _attachment_answer(self, query: str, guidance: str) -> str:
        """Answer from the student's attached files, by quoting them.

        Runs when the question names a file ("my attached marks card"), or
        when it doesn't match any guidance topic but its specific words
        ("chemistry") appear in an attached file. Otherwise it returns ""
        and the normal guidance runs.
        """
        if not self.attachments:
            return ""
        refers = bool(_ATTACHMENT_REFERENCE.search(query))
        if not refers and guidance:
            return ""
        # "my attached marks card" names the file. Its words ("card") are
        # not what the student wants found inside it.
        terms = self._query_terms(_ATTACHMENT_REFERENCE.sub(" ", query))

        sections: List[str] = []
        for tag, title, content in self.attachments:
            lines = self._file_lines(content)
            matched = [ln for ln in lines if any(t in ln.lower() for t in terms)][:_MAX_MATCHED_LINES]
            if matched:
                shown = ", ".join(f"“{t}”" for t in terms[:4])
                sections.append(f"## {title} [{tag}]\nLines in your file that mention {shown}:\n\n{self._quote(matched)}")
            elif refers:
                opening: List[str] = []
                used = 0
                for ln in lines[:_MAX_QUOTED_LINES]:
                    if used + len(ln) > _MAX_QUOTED_CHARS and opening:
                        break
                    opening.append(ln)
                    used += len(ln)
                note = f"\n\nShowing the first {len(opening)} of {len(lines)} lines." if len(lines) > len(opening) else ""
                sections.append(
                    f"## {title} [{tag}]\nHere is the text I read from your file, word for word:\n\n{self._quote(opening)}{note}"
                )

        if not sections:
            return ""
        # No topic guidance is appended. The question is about the file, and
        # the keyword templates misfire on words like "summarise" (it
        # contains "ise").
        return "\n\n".join(sections) + (
            "\n\nGuidance mode can’t summarise or interpret files, so I’ve quoted your file exactly instead of guessing. "
            "Ask about a specific subject, mark, skill or section and I’ll show the lines that mention it."
        )

    @staticmethod
    def _needs_verified_data(query: str) -> bool:
        q = query.lower()
        return any(term in q for term in ("cutoff", "closing rank", "my rank", "my chance", "admission chance",
            "probability", "which college", "recommend a college", "recommend colleges", "college can i get",
            "seat in", "eligibility", "reservation", "seat type", "counselling date", "counseling date"))

    @staticmethod
    def _guidance_for(query: str) -> str:
        q = re.sub(r"[^a-z0-9]+", " ", query.lower()).strip()
        has = lambda *terms: any(t in q for t in terms)
        if "kcet" in q and "comedk" in q:
            return ("## KCET vs COMEDK\nKCET is Karnataka’s state entrance and counselling route managed by KEA. "
                "COMEDK UGET is a separate entrance and counselling route for participating institutions. "
                "Eligibility, participating seats, reservation rules, fees, and schedules differ. Check each exam’s "
                "current official bulletin and compare historical cutoffs only within the same exam, branch, seat type, year, and round.")
        if "kcet" in q and has("counselling", "counseling", "choice", "option entry", "seat allotment"):
            return ("## KCET counselling\nFollow the current KEA notification for registration, document verification, "
                "option entry, and allotment dates. Verify your details and category, arrange choices in your true "
                "preference order, review the official seat matrix and round rules, and track each KEA notice. "
                "Exact dates and eligibility depend on the current bulletin.")
        if "comedk" in q and has("counselling", "counseling", "choice", "seat allotment", "round"):
            return ("## COMEDK counselling\nUse the current COMEDK counselling schedule and official instructions. "
                "Complete registration and document checks, review participating colleges and seat types, order "
                "choices carefully, and follow the round-specific decision and fee deadlines. Verify current rules "
                "directly with COMEDK; KCET processes do not automatically apply.")
        if has("closing rank", "cutoff", "rank comparison", "historical rank"):
            return ("## Comparing ranks and cutoffs\nCompare the same exam, college, branch, category or seat type, "
                "counselling round, and year. A closing rank is the last allotted rank in that specific set of "
                "conditions; a lower numeric rank is stronger. Historical cutoffs can guide a shortlist but cannot guarantee a future seat.")
        if has("reservation", "category", "seat type", "kkr", "gm"):
            return ("## Categories and seat types\nCodes and eligibility are specific to the exam and counselling authority. "
                "Do not assume a KCET reservation category maps to a COMEDK seat type. Check the current official "
                "bulletin and compare only cutoff rows for your exact category or seat type; if no matching row exists, treat it as unavailable.")
        if has("cse", "ise", "computer science", "information science") and ("cse" in q or "ise" in q or has("difference", "compare")):
            return ("## CSE vs ISE\nBoth usually build strong programming and software foundations. CSE often covers a broader "
                "range of core computer science, while ISE commonly emphasizes applied computing and information "
                "systems. Curricula vary by college, so compare course lists, electives, labs, projects, and faculty. "
                "Choose based on the subjects you enjoy and the actual syllabus, not the branch label alone.")
        if has("ece", "eee", "electronics", "electrical"):
            return ("## ECE vs EEE\nECE focuses more on electronic devices, communication, embedded systems, and signal "
                "processing. EEE focuses more on electrical machines, power systems, and energy. There is overlap, "
                "including circuits and control. Compare each college’s syllabus and labs, then consider whether "
                "you prefer electronics and communication or power and electrical systems.")
        if has("mechanical", "civil") and ("mechanical" in q and "civil" in q or has("branch", "difference", "compare")):
            return ("## Mechanical vs Civil\nMechanical engineering centers on machines, design, manufacturing, and thermal "
                "systems. Civil engineering centers on structures, construction, transport, and water systems. "
                "Look at the day-to-day work and labs you would enjoy, and compare the actual curriculum and project options at your target colleges.")
        if "branch" in q and has("choose", "select", "best", "should i", "compare"):
            return ("## Choosing an engineering branch\n1. List subjects and activities you enjoy.\n2. Try a small project "
                "from each branch you are considering.\n3. Compare actual syllabi, labs, electives, and internships at your colleges.\n"
                "4. Weigh cost, location, and verified outcomes alongside interest.\nShare the branches and your favorite subjects for a more focused comparison.")
        if has("java"):
            return ("## Java developer roadmap\n1. Learn Java syntax, OOP, collections, exceptions, and testing.\n2. Practice "
                "data structures and algorithms.\n3. Build REST APIs with a framework such as Spring Boot and connect a SQL database.\n"
                "4. Learn Git, debugging, and basic deployment.\n5. Publish two or three complete projects with clear READMEs and tests.")
        if has("full stack", "full-stack", "fullstack"):
            return ("## Full-stack development\nStart with HTML, CSS, JavaScript, and a frontend framework. Learn HTTP, REST APIs, "
                "one backend language/framework, SQL, authentication basics, Git, and deployment. Build a small end-to-end app, then add tests, accessibility, and error handling. Focus on understanding how the pieces connect rather than collecting tools.")
        if has("data science", "data scientist"):
            return ("## Data science roadmap\nBuild foundations in Python, SQL, statistics, and data visualization. Practice cleaning "
                "realistic datasets, exploratory analysis, and communicating results. Then learn core machine-learning "
                "methods and evaluation. Create projects that explain the question, method, limitations, and findings; avoid presenting correlation as causation.")
        if has("artificial intelligence", "machine learning", " ai ", " ml "):
            return ("## AI and machine learning\nLearn Python, linear algebra basics, probability, and data handling first. Study "
                "supervised learning, validation, metrics, and model limitations. Build small projects with clean "
                "train/test splits, document data sources, and compare against a simple baseline. Add deep learning after the fundamentals are comfortable.")
        if has("cybersecurity", "cyber security", "security career"):
            return ("## Cybersecurity roadmap\nStart with networking, Linux, operating systems, and scripting. Learn security "
                "fundamentals, web vulnerabilities, and defensive practices in legal lab environments. Document "
                "writeups and projects, practice responsible disclosure, and explore a focus such as application security, cloud security, or incident response.")
        if has("cloud computing", "cloud engineer", "cloud career"):
            return ("## Cloud computing roadmap\nLearn Linux, networking, scripting, Git, and deployment basics. Choose one cloud "
                "platform to study, then practice compute, storage, identity and access, networking, monitoring, and cost controls. Deploy a small app with infrastructure documented as code and learn security fundamentals before expanding.")
        if has("interview", "placement preparation", "placement prep"):
            return ("## Software interview preparation\n1. Practice data structures and algorithms regularly and explain your reasoning aloud.\n"
                "2. Review language, OOP, SQL, and debugging fundamentals.\n3. Prepare two projects in depth: decisions, trade-offs, and what you would improve.\n"
                "4. Do mock interviews and behavioral examples.\n5. Track weak areas and revisit them each week.")
        if has("resume", "cv"):
            return ("## Resume improvement\nKeep it concise and tailored to the role. Put education and relevant skills near the top, "
                "then describe projects and experience with clear action, tools, and outcomes you can support. Add links "
                "to working demos or repositories, check spelling and dates, and remove skills you cannot discuss confidently.")
        if has("internship", "intern"):
            return ("## Internship preparation\nChoose a role area, build one relevant project, and prepare a concise resume and "
                "portfolio. Practice fundamentals used in that role, apply through verified company channels, and tailor "
                "each application. For interviews, be ready to explain your contribution and what you learned.")
        if has("competitive exam", "exam preparation", "study plan", "prepare for kcet", "prepare for comedk"):
            return ("## Exam preparation\nMap the official syllabus and exam format, then take a diagnostic test. Build a weekly "
                "plan that covers concepts, timed practice, and review of mistakes. Use current official materials "
                "for dates and rules, and adjust the plan based on your mock-test results.")
        if has("skill", "skills to learn"):
            return ("## Skills to build\nStart with one programming language, problem solving, data structures, Git, SQL, and "
                "clear communication. Build small projects to apply them, then choose a specialization such as web, "
                "data, security, or cloud based on what you enjoy. Consistent practice and demonstrable work matter more than a long tool list.")
        if has("counselling", "counseling", "seat allotment", "choice filling", "admission round", "round"):
            return ("## Admission rounds\nRound names, upgrades, choices, and deadlines depend on the exam authority and current year. "
                "Read the current official round rules before accepting, upgrading, or withdrawing a seat. Keep a "
                "record of choices and deadlines; share the exam and year if you want help interpreting a specific step.")
        if has("college", "admission", "rank"):
            return ("For a college or admission comparison, I need the exam, rank, branch, category or seat type, and "
                "counselling year/round. Share those details and I can help you compare verified historical records without treating them as a guarantee.")
        if has("career", "job", "roadmap"):
            return ("Start by choosing a role area you want to explore, then identify its core fundamentals and build a "
                "small project that demonstrates them. Share the role or subjects you enjoy and I can suggest a focused roadmap.")
        return ""
