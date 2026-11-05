import re
from typing import List

from .base import LLMProvider, LlmMessage, LlmResult


class FallbackTemplateProvider(LLMProvider):
    """Deterministic student guidance for use when an LLM is unavailable."""

    name = "fallback"

    async def generate(self, system_prompt: str, history: List[LlmMessage], user_query: str) -> LlmResult:
        guidance = self._guidance_for(user_query)
        if not guidance:
            guidance = (
                "I can help with entrance exams, counselling, engineering branches, and career preparation. "
                "What specific exam, branches, or career goal are you asking about?"
            )
        data_note = ""
        if self._needs_verified_data(user_query):
            data_note = (
                "\n\nI don’t have a verified record for the specific college, cutoff, or current rule you asked about, "
                "so I won’t estimate it. Compare the same exam, branch, category or seat type, year, and round in "
                "the Predictions page or the current official bulletin."
            )
        return LlmResult(text=guidance + data_note, model="fallback-template", provider=self.name, degraded=True)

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
