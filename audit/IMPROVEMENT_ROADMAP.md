# EchoLens — Prioritized Improvement Roadmap

---

## Quick Wins (High Impact, Low Effort — 1–2 Days Total)

| # | Action | Files | Effort | Impact |
|---|---|---|---|---|
| QW-1 | Run full `node scripts/idea-a/review.mjs` and publish 102/102 (204 captures) to `frontend/artifacts/idea-a/` | `frontend/scripts/idea-a/review.mjs` | 1–2h | 100% visual sign-off before redeploy |
| QW-2 | Add Alembic migration for `Issue` unique constraint + composite indexes (`reviews`, `trace_steps`, `llm_calls`) | `backend/echolens/db/models.py`, `migrations/` | 3h | Prevents duplicate issues & speeds up queries at scale |
| QW-3 | Expose `git_sha` in `/health` and assert it in `.github/workflows/deploy.yml` | `backend/echolens/api/app.py`, `.github/workflows/deploy.yml` | 1h | Eliminates silent failed Northflank rollouts |
| QW-4 | Update `notify.deep_link()` to emit clean `/cases/{id}` URLs instead of legacy `#/cases/{id}` | `backend/echolens/notify.py` | 30m | Eliminates hash-redirect flicker from Slack/email |
| QW-5 | Tighten `frontend/vercel.json` CSP by removing unused Google Fonts domains | `frontend/vercel.json` | 15m | Cleaner CSP aligned with self-hosted fonts |
| QW-6 | Add `worker` service to `docker-compose.yml` (`RUN_INVESTIGATIONS_IN_WEB=false`) | `docker-compose.yml` | 1h | Mirrors production worker decoupling locally |

---

## Phase 1: Critical Fixes, Release Sync & Stabilization (Week 1)
**Goal:** Ship the completed Idea A redesign safely and close P1 reliability/integrity gaps.
1. **Complete 102/102 Gallery Verification (ISS-014):** Run full `review.mjs` across Light + Graphite for all 84 desktop + 18 mobile references; verify 0 failures and 0 duplicates.
2. **Commit & Redeploy Local Redesign (ISS-005):** Review and commit the 116 local files in clean logical commits (with user approval), push to `main`, and verify Vercel + Northflank live endpoints (`echolens preflight` + `/health`).
3. **Database Integrity & Indexing Migration (ISS-001, ISS-007, ISS-011):** Add Alembic revision `0002` with `uq_issues_ext_product` and composite indexes on `reviews(product, created_at)`, `trace_steps(investigation_id, seq)`, `llm_calls(product_id, created_at)`. Freeze `_ADDITIVE_COLUMNS`.
4. **Enable Dedicated Worker Mode (ISS-003):** Run `echolens worker` as a separate Northflank/Docker service with `RUN_INVESTIGATIONS_IN_WEB=false`.

- **Dependencies:** User approval for commit/redeploy.
- **Completion Criteria:** Live app serves Idea A redesign; `deploy.yml` confirms exact commit SHA; Postgres `EXPLAIN` uses new composite indexes; zero investigations dropped during web restart.

---

## Phase 2: Core Reliability, Security & CI Hardening (Weeks 2–3)
**Goal:** Harden rate limiting, share links, and automated browser regression protection.
1. **Proxy-Aware & Distributed Rate Limiting (ISS-002):** Configure trusted proxy headers and Redis-backed `slowapi` storage in production.
2. **Expiring, Hashed Share Links (ISS-012):** Add `expires_at` and `token_hash` to `ShareLink`, returning HTTP 410 on expired links.
3. **CI Browser Smoke Gate (ISS-013):** Add a fast Playwright job to `.github/workflows/ci.yml` checking Today, Problems, Case Detail, Guided Tour (desktop + mobile), and Reply Queue in both themes.
4. **Foreign Key Hygiene (ISS-008):** Add `ForeignKey("products.id")` to workflow tables (`AnomalyEvent`, `Investigation`, `Finding`, `FixWatch`, `CollectorState`, `KnowledgeEdge`, `LLMCall`, `FindingDecision`, `ShareLink`).

- **Dependencies:** Phase 1 Alembic pipeline.
- **Completion Criteria:** Rate limits enforce per true client IP across replicas; expired share links return 410; PR CI catches layout/tour regressions automatically.

---

## Phase 3: Frontend Performance & Codebase Maintainability (Weeks 4–5)
**Goal:** Eliminate monolith bottlenecks and cut initial frontend bundle size in half.
1. **Frontend Code Splitting & CSS Cleanup (ISS-010):** Lazy-load `Landing`, `Cases`, `CaseDetail`, and `Chat` in `App.tsx`; prune dead pre-redesign selectors from `tokens.css` (2,583 lines); split `api.ts` (2,085 lines) into domain modules.
2. **Backend API Modularization (ISS-006):** Split `backend/echolens/api/app.py` (5,153 lines, 134 routes) into domain `APIRouter` modules (`cases`, `investigations`, `sources`, `plan`, `learned`, `settings`, `chat`, `webhooks`, `public`).
3. **Repository Hygiene (ISS-015, ISS-017):** Archive/gitignore the ~40 MB root zip files and stale reference folders; triage remaining 29 TODO/FIXME markers.

- **Dependencies:** None (covered by existing pytest + frontend check suites).
- **Completion Criteria:** Main JS chunk < 250 kB minified (0 Vite warnings); `app.py` < 400 lines; all 1,275+ backend tests and 13/13 frontend checks green.

---

## Phase 4: Product Differentiation & Self-Serve Onboarding (Weeks 6–8)
**Goal:** Reduce adoption friction for external teams.
1. **Self-Serve OAuth / Per-Product Integration Credentials (GAP-07):** Encrypted per-product storage for GitHub App / Linear / Jira / Slack connections configurable inside Settings → Integrations.
2. **Per-Product Alert Routing (GAP-10):** Route critical incident alerts and weekly digests per product channel.
3. **Opt-In Customer Reply Translation (GAP-09):** Budgeted, human-reviewed translation action for `TRANSLATION REQUIRED` drafts.

- **Dependencies:** Secret encryption key management (KMS / Fernet).
- **Completion Criteria:** A new team can connect GitHub, Slack, and Linear from the UI without editing server env vars.

---

## Phase 5: Performance, Scalability & Commercial Multi-Tenancy (Weeks 9–12)
**Goal:** Support 1,000–10,000 users across multiple customer organizations.
1. **Native `pgvector` Indexing (ISS-009):** Migrate JSON `embedding` columns to `pgvector` `vector` type with HNSW indexes; remove `SCAN_CAP = 2000` ceiling on Postgres.
2. **Multi-Tenant Organizations & RLS (ISS-004):** Add `Organization` and `Membership` tables, scope all queries and JWT claims by `org_id`, and enable Postgres Row-Level Security.
3. **Horizontal SSE & Caching:** Move SSE trace fan-out to Redis pub/sub for multi-replica API instances; cache read-only public briefs at edge.

- **Dependencies:** Phase 2 FK hygiene & Redis.
- **Completion Criteria:** Full cross-tenant isolation test suite passes; semantic search queries 100k+ reviews in <50 ms; load test sustains 1,000 concurrent users within SLA.
