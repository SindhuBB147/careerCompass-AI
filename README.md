# CareerCompass AI

AI-driven college admissions and career guidance platform for Karnataka entrance exams (KCET, COMEDK, JEE, NEET).

## Quick Start

Three services: **web** (Next.js, :3001) → **api** (NestJS, :3000, MongoDB) → **ai-service** (FastAPI, :8000, Postgres + pgvector).

```bash
# 0. Databases — either Docker…
docker compose up -d mongodb postgres redis      # postgres = pgvector, host port 5434
# …or Homebrew (macOS): MongoDB + Postgres 17 (pgvector is built for @17/@18, not @15)
brew services start mongodb-community
LC_ALL=en_US.UTF-8 /opt/homebrew/opt/postgresql@17/bin/pg_ctl -D /opt/homebrew/var/postgresql@17 -o "-p 5434" -l /opt/homebrew/var/log/postgresql@17.log start

# 1. Install JS dependencies (npm workspaces) and build shared packages
npm install
npm run build:packages

# 2. Environment — copy each example and fill in secrets
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/ai-service/.env.example apps/ai-service/.env
# AI_SERVICE_INTERNAL_TOKEN must be identical in apps/api/.env and apps/ai-service/.env

# 3. Seed an EMPTY database (refuses to run on one that already has colleges —
#    it replaces exams/colleges/cutoffs/scholarships; SEED_FORCE=true overrides)
(cd apps/api && npx ts-node src/database/seed.ts)

# 4. AI service virtualenv (first time)
(cd apps/ai-service && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt)

# 5. Run (three terminals)
(cd apps/ai-service && .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000)
(cd apps/api && npm run start:dev)
(cd apps/web && npm run dev)
```

Open `http://localhost:3001`. The API is at `http://localhost:3000/api/v1`, health at `/api/v1/health`.

**AI Counsellor LLM.** Set one provider key in `apps/ai-service/.env` (`OPENAI_API_KEY`, `GEMINI_API_KEY` + `GEMINI_MODEL`, Azure, or `USE_OLLAMA=true`). Without a reachable LLM the counsellor answers in degraded mode: rule-based guidance plus the verified cutoff records the API looked up for the question (never estimated). An admin can switch the live provider under *Admin → AI Configuration*.

**Tests.** `cd apps/api && npm test` (in-memory MongoDB) · `cd apps/web && npm test` · `cd apps/ai-service && DATABASE_URL=postgresql://<user>@localhost:5434/career_compass_rag_test .venv/bin/python -m pytest` — always point the AI tests at a `_test` database: they truncate tables.

## Project Structure

```
career-compass-ai/
├── apps/api/src/
│   ├── modules/
│   │   ├── auth/          # JWT, RBAC, refresh rotation, forgot/reset password
│   │   ├── users/         # Student profile, exam profiles, email verification
│   │   ├── colleges/      # College CRUD, branches, placements, fees, audit log
│   │   ├── cutoffs/       # Exams, cutoff history, bulk upload, conflict resolution
│   │   ├── scholarships/  # Scholarship matching, admin CRUD
│   │   ├── predictions/   # Admission probability, choice-filling optimizer, ROI
│   │   ├── roadmap/       # Career roadmap generator
│   │   ├── counsellor/    # AI Counsellor (LLM + RAG sessions)
│   │   ├── analytics/     # Admin analytics dashboard
│   │   ├── notifications/ # Deadline alerts, scholarship alerts, B2B nudges
│   │   ├── admin/         # User management, audit logs, B2B roster
│   │   └── reporting/     # Platform & cohort reports
│   ├── common/            # Shared decorators, guards, filters, utils
│   ├── database/          # Connection module + seed script
│   ├── app.module.ts      # Root module wiring all features
│   └── main.ts            # Bootstrap
├── infra/
│   ├── terraform/         # AWS EKS, S3, VPC
│   └── k8s/               # Helm charts
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## API Endpoints Summary

| Area | Endpoints | Auth |
|---|---|---|
| Auth | POST /auth/login, /refresh, /logout, /password/forgot, /password/reset | Public (except logout) |
| Users | GET/PATCH /users/me, exam-profiles CRUD, notification-preferences, email verification | Student JWT |
| Colleges | GET /colleges (search), /:id (detail), /compare | Public |
| Admin Colleges | POST/PATCH /admin/colleges, courses CRUD, placement CRUD, fee update | data_manager+ |
| Cutoffs | GET /colleges/:id/cutoffs (trend) | Public |
| Admin Cutoffs | POST /admin/cutoffs/bulk-upload, GET/PATCH conflicts | data_manager+ |
| Scholarships | GET /scholarships/matched, /:id | Student JWT / Public |
| Predictions | GET /predictions, /shortlist, /roi, /placement, POST /choice-filling/optimize | Student JWT |
| Career Roadmap | GET /career-roadmap | Student JWT |
| AI Counsellor | POST /ai-counsellor/sessions, /messages, GET /sessions/:id | Student JWT |
| Notifications | GET /notifications, PATCH /:id/read | Student JWT |
| B2B | GET /b2b/students, POST /b2b/students/:id/nudge | b2b_account_manager |
| Analytics | GET /admin/analytics/dashboard | super_admin/data_manager |
| Admin | GET /admin/users, PATCH status, GET /admin/audit-logs | support_agent+ / super_admin |
| Reports | GET /admin/reports/platform, /cohort | super_admin/data_manager |
| Health | GET /health | Public |

## Scope

Karnataka entrance exams only: KCET, COMEDK, JEE (Main), NEET. All colleges in the database are Karnataka institutions.
