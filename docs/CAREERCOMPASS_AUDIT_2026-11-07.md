# CareerCompass AI — Audit & Fix Pass (2026-11-07, macOS)

Branch `careercompass-local-update` (main checkout), on top of the existing uncommitted NEET / prediction-card WIP, which was preserved. Nothing has been committed.

Method: ran every test suite and build, mapped all 293 backend routes against the frontend's API calls (260 matched; the remainder were page links / query-string fragments, not missing endpoints), smoke-tested ~95 endpoints as public / student / admin, then drove each module in the browser.

## 1. Issues found and fixed

### Environment / run-ability
| # | Issue | Fix |
|---|---|---|
| E1 | **Web dev server served 404s for its own JS/CSS** — every page unstyled and non-interactive. A `next build` at 16:49 overwrote `.next` under the dev server started at 16:25. | `next.config.js` now uses `distDir: '.next-dev'` for `next dev` (phase-aware), `.next` for builds; `.next-dev/` git-ignored. Restarted the dev server. |
| E2 | **AI service could not start**: `.venv` had been copied from another path (interpreter symlinks became 7-byte files, shebangs pointed to `/Users/iranna/career-compass-ai/…`). | Recreated `.venv` from `requirements.txt`. |
| E3 | AI service DB unreachable: `.env` pointed at :5434 (nothing listening); local Postgres 15 lacks pgvector (Homebrew pgvector only ships for 17/18). | Started Postgres 17 on :5434 (`LC_ALL` needed); `DATABASE_URL` now includes the DB user (under launchers asyncpg otherwise used `root`). |
| E4 | Configured LLM `gemini-1.5-flash` is retired (404). | Default/`.env` → `gemini-3.8-flash` (Google's named replacement). Key moved from `?key=` to `x-goog-api-key` header (it was embedded in every error message). Timeout configurable (`LLM_TIMEOUT_SECONDS`, default 60). One retry on 429/503. |
| E5 | Knowledge-base endpoints returned an opaque 500 when Postgres was down/misconfigured. | 503 with an actionable message. |
| E6 | `src/database/seed.ts` (the README's Quick Start step) `deleteMany`s exams, colleges, cutoffs and scholarships — would wipe the 30.8k imported official cutoffs. | Refuses a non-empty DB unless `SEED_FORCE=true`. |
| E7 | README only covered the API. | Quick Start rewritten for all three services, both Docker and Homebrew. |

### Tests (were red)
| # | Issue | Fix |
|---|---|---|
| T1 | 20 API tests failed: global `afterEach` in `test/jest-setup.ts` wiped every collection, deleting fixtures suites seed in `beforeAll`. | Removed the global wipe (suites own their data). |
| T2 | 4 COMEDK PDF-parser tests failed: `pdfjs-dist` needs `--experimental-vm-modules` under Jest. | `npm test` / `test:cov` run Jest with the flag (cross-platform `node … jest.js`). |
| T3 | NEET workbook test failed: needs `~/Karnataka_NEET_MBBS_Real_Cutoffs_2024_2025_Partial.xlsx`, not on this machine. | Skips with a clear message when the workbook is absent (`NEET_WORKBOOK_PATH` override). |
| T4 | 6 AI tests failed: fallback wording drift (4), a monkeypatch typo (1), and a real bug (T5). | Tests aligned to current wording; typo fixed. |
| T5 | Degraded (fallback) answers were shown with *every* context record as a citation while saying "I don't have a verified record". | Degraded answers cite only records they actually reference. |

### Colleges / data accuracy
| # | Issue | Fix |
|---|---|---|
| C1 | **Default "Best NIRF Rank" sort put unranked colleges first** (Mongo sorts missing values first ascending) — page 1 showed no ranked college. "Lowest fee" listed undisclosed (₹0) fees first. "Highest placement" sorted on `medianPackage`, which ~3 records have (data uses `averagePackage`) — effectively unsorted. | Sparse-field sorts via a computed key: values-present first, then value, stable `name/_id` tiebreak. Placement uses best median-or-average package. |
| C2 | Fee-range filter counted 645 colleges with fee `0` (= "not disclosed", as the card renders it). | Fee filters require `> 0`. |
| C3 | **25 flagship colleges (RVCE, BMSCE, MSRIT, PES, NIE, UVCE…) had no `slug`** (seed inserted via raw collection, bypassing the schema's `required`). 7 pages linked `/colleges/${slug}` → `/colleges/undefined`. | Backfilled slugs in both local DBs (`scripts/backfill_college_slugs.js`, dry-run by default, additive). Seed now generates slugs. New `collegeHref()` used by all college links. |
| C4 | Search "RV College" did not find "R.V. College of Engineering". | Punctuation/spacing-tolerant name & alias matching. |
| C5 | Malformed college ids → 500 on cutoff endpoints; public `search` param fed raw into `new RegExp` (500 / ReDoS). | `exists()` guards non-ObjectIds (→ 404); global filter maps Mongoose `CastError` → 400; `search` escaped. |
| C6 | Leftover test record "Audit Test Institute of Technology" (audit DB only) topped the placement sort. | Archived (soft-delete, restorable from Admin). |

### AI Counsellor (RAG integration)
| # | Issue | Fix |
|---|---|---|
| A1 | **College context never reached the AI for natural questions**: the aggregator searched college names with the *whole sentence*, which matches nothing. | `CollegeRepository.findMentionedInText()` finds colleges named in the question (normalised names + short aliases, address-like aliases ignored). |
| A2 | Cutoff context depended only on a saved exam profile; the question's own exam/category/branch were ignored. | Detects exam (KCET/COMEDK/NEET), category codes (GM, 2AG, KKR…; "St." is not ST) and branch from the question; adds verified rows with the official source file, or an explicit `cutoff_missing` item. |
| A3 | With the LLM unavailable, the fallback said "no verified record" even when one existed. | Fallback lists the verified cutoff rows verbatim with `[S#]` citations, or says what it checked and found nothing — never estimates. |
| A4 | College context printed `undefined% placed, median package ₹undefined`. | Uses the fields the data has; omits missing ones. |

Verified end to end on the audit DB: *"What was the KCET closing rank for CSE at RV College of Engineering for GM?"* → RVCE CSE 2023 R1 242 / R2 310 / R3 360 (+ CSE-Cyber Security, CSE-Data Science), citing `ENGG_CUTOFF_2023_GENenglish.pdf`.

### Financial Planning / Scholarships / Admin
| # | Issue | Fix |
|---|---|---|
| F1 | **ROI used a silent 5 LPA salary for almost every college** (`medianPackage ?? 5`). RVCE CSE showed ₹5 L vs its recorded 15.24 LPA. | Median, else average, else default — returned as `packageBasis`. Cached ROI rows computed before the fix are recomputed. |
| F2 | Placement estimate returned `null`s (NaN from missing fields). | Real ranges; upper bound = recorded highest package. |
| F3 | **Students with no category "matched" every scholarship** (incl. SC/ST-only), inflating savings to 100% of tuition and net burden to ~₹0.8 L. `GM` profiles also missed all `General` schemes. | Unknown category → open/unrestricted schemes only; `GM` ≡ `General`. RVCE example: savings ₹8.8 L → ₹4.9 L, net burden ₹0.79 L → ₹4.69 L. |
| S1 | **Admin → Reports crashed (blank page)**: ROI cache rows in `predictions` produced a `null` band; `BarChart` called `.length` on it. | Report excludes ROI cache rows; `BarChart` labels null groups "Not set". |

### Frontend
| # | Issue | Fix |
|---|---|---|
| W1 | Header nav overlapped Login/Admin buttons between 861–1080px (e.g. 1024px laptops/tablets). | Hamburger breakpoint 860 → 1080px. |
| W2 | Four permanently disabled "Soon" OAuth buttons (Microsoft/GitHub/Apple/LinkedIn). | Removed; only the real Google flow remains (shows "unavailable" until `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set). |
| W3 | Prediction form kept showing "Select at least one preferred course" after a course was chosen. | Hidden once a course is selected (minimal change to WIP file). |

## 2. Module status after this pass
| Module | Status |
|---|---|
| Colleges | Listing (1,215 active), search, filters, sorts, profile, cutoffs section with real KCET/COMEDK data — working. |
| College Prediction | KCET/COMEDK predictions with verified branch-wise closing ranks — working (133 colleges for KCET GM CSE @ 5,000). Probability column shows "Insufficient data" (one cutoff year per exam; intended by WIP design/tests). |
| AI Counsellor | UI → API → ai-service → answer, sessions, suggestions, citations — working; degraded mode (see limitations). |
| Scholarships | Listing, featured, recommended, matched, eligibility, bookmarks — working. |
| Financial Planning | Dashboard, fee breakdown, ROI, EMI — working with corrected salary/scholarship logic. |
| Career Roadmaps | 34 careers, generate (6 phases / 23 milestones), progress, analytics, recommendations, share link — working. |
| Admin Portal | Login, dashboard and all 15 admin pages load without errors; Reports fixed. |
| Auth | Student register/login, admin login, JWT-protected routes, middleware redirects — working. |

## 3. Remaining issues / limitations
1. **No working LLM right now.** Gemini key is valid, but every current model returned 503 "high demand", empty 404s or timeouts during this session; no local Ollama. The runtime override `llm_provider_override=fallback` (set in Aug) is left in place — switching to Gemini now would make each message hang up to 60s before falling back. Switch under *Admin → AI Configuration* once Gemini responds. Comparison/explanation questions get generic offline guidance until then.
2. **Cutoff data covers one year per exam** (KCET 2023, COMEDK 2024) in `career-compass-audit`; `career-compass-dev` (what `apps/api/.env` uses) has 12 sample rows. The KCET year dropdown still offers 2025/2024 (clear "no verified evidence" error).
3. Knowledge base has one live document (RVCE FAQ); RAG retrieval is mostly structured context from Mongo.
4. Scholarship savings still **sum** all matched awards (capped at 100% of fees, as the tests specify); schemes for girls / PwD / sports / ex-servicemen aren't tagged with the existing `genderSpecific` / `pwdOnly` fields, so they match everyone. A student without exam profiles also matches NEET-only schemes. Junk record "qwert" in dev DB scholarships.
5. Course-name facets list near-duplicates ("AI & Data Science" / "AI and Data Science" / …) — needs a canonical branch mapping.
6. Hostel/mess cost shows ₹0 where a college has no hostel fee data.
7. Two API dev watchers (user terminal → dev DB; an earlier Claude session → audit DB) race for :3000 on every API file change. Stopping the stale one was not permitted from this session.
8. Web lint: 0 errors (fixed a real `rules-of-hooks` bug in `roadmap/components/Journey3D.tsx` and 4 unescaped-entity errors); 30 warnings remain (`<img>` vs `next/image`, hook dependency lists).

## 4. Test & build results (final run)
| Check | Before | After |
|---|---|---|
| API unit tests (`apps/api`, Jest, in-memory Mongo) | 620 / 645 pass, 7 suites failing | **661 pass, 1 skipped** (NEET workbook absent), 0 failing |
| AI service tests (`pytest`, `career_compass_rag_test`) | could not run (broken venv); 173 / 179 once fixed | **188 / 188** |
| Web tests (Vitest) | 64 / 64 | **64 / 64** |
| API type-check + `npm run build` | pass | **pass** |
| Web `tsc --noEmit` + `next build` | pass (but dev server broken by it) | **pass**; dev server unaffected |
| Shared packages build | pass | **pass** |
| Web lint | 6 errors | **0 errors** |

New tests: `college.repository.spec.ts` (+6: loose name search, sparse sorts, undisclosed fees, placement sort, mention detection, `exists()`), `context-aggregator.verified-cutoffs.spec.ts` (6), `scholarship.repository.matching.spec.ts` (3), `prediction.service.roi.spec.ts` (+2), AI `test_llm_providers.py` (+6), `test_main_pipeline.py` (+1), `test_citation_service.py` (+2).

## 5. Commands
See README "Quick Start". Local (Homebrew) specifics used here:
```bash
LC_ALL=en_US.UTF-8 /opt/homebrew/opt/postgresql@17/bin/pg_ctl -D /opt/homebrew/var/postgresql@17 -o "-p 5434" -l /opt/homebrew/var/log/postgresql@17.log start
cd apps/ai-service && .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000
cd apps/api && MONGO_URI=mongodb://127.0.0.1:27017/career-compass-audit npm run start:dev   # real cutoff data
cd apps/web && npm run dev
```
