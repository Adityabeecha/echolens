# EchoLens — Complete End-to-End Product & Technical Audit

**Audit Date:** 2026-12-15  
**Repository:** `C:\projects\Echolens`  
**Live Deployment Inspected:** `https://echolens-beta.vercel.app` (Vercel frontend, last modified `2026-12-14 06:27:32 GMT`)  
**Local Redesign Preview:** `http://127.0.0.1:5176` (Vite) → `http://127.0.0.1:8014` (FastAPI, isolated SQLite demo DB)  

---

## A. Executive Summary

### Current Project Condition
EchoLens is an **exceptionally well-engineered, domain-focused feedback-forensics application** built on a FastAPI + SQLAlchemy + LangGraph Python backend and a React 19 + TypeScript + Vite frontend. Unlike typical AI wrappers, its core value proposition—**code-enforced honesty** (two-source corroboration, claim-grounding scans, Bayesian confidence updates, hard per-case and daily dollar budgets, and post-fix verification)—is genuinely implemented in deterministic backend code (`backend/echolens/investigator/guards.py`) and backed by a large automated test suite.

The local working tree contains **116 uncommitted modified/added files** representing a comprehensive **Idea A ("Industrial Minimalist Precision Instrument") UI/UX redesign** across light and graphite-dark themes, plus critical bug fixes (customer reply routing, decimal version topic extraction, 4-stage guided tour geometry across 320px–2800px viewports, mobile Ask composer, and truthful public share status handling). **None of these 116 local changes are deployed yet**—the live Vercel deployment still serves the pre-redesign build from `2026-12-14`.

### Overall Product Maturity
**Classification: Production-ready Early Commercial Product (Single-Tenant / Team Workspace)**  
- **Not a prototype or academic project:** Real HttpOnly cookie + double-submit CSRF auth, bcrypt + session versioning, RBAC (`admin`/`reviewer`/`viewer`/`guest`/`automation`), Alembic baseline, Sentry hooks, structured logging, SSE streaming with poll fallback, worker-process decoupling (`echolens worker`), and an MCP stdio server (`echolens mcp`).
- **Not yet multi-tenant enterprise SaaS:** Lacks organization/workspace isolation (all signed-in users share one product namespace), lacks `pgvector` native indexing (in-memory cosine scans capped at 2,000 rows), relies on an in-memory per-process rate limiter, and concentrates 134 API routes in a single 5,153-line file (`backend/echolens/api/app.py`).

### Major Strengths
1. **Deterministic AI Honesty & Budget Architecture:** `backend/echolens/investigator/guards.py` (537 lines) enforces two-source corroboration, cross-post deduplication, positive-review filtering, clause-level causal claim grounding, and hard iteration/token/cost/wall-clock ceilings in code—not prompts.
2. **Defense-in-Depth Auth & Session Security:** HttpOnly cookies + double-submit `X-CSRF-Token`, session version invalidation on password reset, SHA-256 hashed single-use invite/reset tokens, fail-fast production startup checks (`settings.check_production_ready()`), hidden `/docs` in production, and strict Vercel CSP + HSTS headers.
3. **Distinctive Idea A Instrument UI/UX:** Cohesive warm-alabaster light and graphite-dark themes, locally bundled Inter & Roboto Mono variable fonts, zero `dangerouslySetInnerHTML`, clean focus-trapped dialogs, and strong mobile responsiveness across 320px–2800px.
4. **High Automated Test Discipline:** 13/13 frontend verification scripts pass; backend has ~1,275+ pytest tests covering honesty guards, auth, collectors, detector, backlog, and replies.

### Critical Weaknesses
1. **Backend Monolith (`backend/echolens/api/app.py` — 5,153 lines, 134 routes):** Maintenance bottleneck, merge-conflict hotspot, and hard to audit per-domain permissions.
2. **Single-Tenant Data Model & Dual Product Keying:** No `organizations` table or per-product membership ACLs; corpus tables (`reviews`, `issues`, `posts`, `releases`, `feedback_entries`) key by string `product` without FK, while workflow tables key by `product_id` (several without `ForeignKey("products.id")`).
3. **In-Memory Rate Limiting Behind Proxy (`backend/echolens/api/ratelimit.py`):** `slowapi` defaults to in-memory storage and `get_remote_address` (risk of shared proxy IP buckets and no cross-replica enforcement).
4. **Database Indexing & Vector Scalability Gaps:** Missing composite indexes on `reviews(product, created_at)`, `trace_steps(investigation_id, seq)`, and `llm_calls(product_id, created_at)`; `issues` lacks a DB-level `UniqueConstraint("ext_id", "product")`; semantic search deserializes JSON embeddings in Python capped at `SCAN_CAP = 2000`.
5. **Frontend Bundle & CSS Weight:** Main JS chunk is **516.12 kB** (157.27 kB gzip — triggering Vite's >500 kB warning) and `index.css` is **253.55 kB** (with `tokens.css` at 2,583 lines carrying legacy styles alongside `instrument.css`).
6. **UI Mockup Verification Gap:** While all 102 canonical Idea A references (84 desktop + 18 mobile) are wired in `frontend/scripts/idea-a/review.mjs`, the published gallery in `frontend/artifacts/idea-a/index.html` still reflects an older 71/102 capture set (228 PNGs) rather than a full clean 204-capture run of `review.mjs`.

### Biggest Risks
- **R1 (Operational):** Default `RUN_INVESTIGATIONS_IN_WEB=true` runs LLM investigations as daemon threads inside the web process; a web redeploy or OOM kill interrupts active runs (worker mode exists in `echolens/worker.py` but is not enabled in `docker-compose.yml` or default config).
- **R2 (Data Integrity):** Concurrent GitHub collection runs can insert duplicate `issues` rows because `Issue` has no DB unique constraint on `(ext_id, product)`.
- **R3 (Repository Bloat):** ~40 MB of duplicate zip archives (`EchoLens-UI-Reference.zip`, `UI-Reference.zip`) and multiple historical audit/reference folders sit at repo root.

### Production Readiness Verdict
- **For Current Single-Team / Beta Redeploy (Vercel + Northflank + Supabase):** **READY WITH MINOR PRE-DEPLOY CHECKS (90% / CONDITIONAL GO).** All P0 security/honesty/routing/UI defects in the local redesign are fixed, `tsc -b`, `npm run build`, `npm run check` (13/13), `review.mjs --trial`, and backend pytest pass. Before deploying: commit/review the 116 working-tree changes, run one full `review.mjs` gallery pass to confirm 102/102 visual coverage, and verify `RUN_INVESTIGATIONS_IN_WEB` + `echolens preflight` on Northflank.
- **For Multi-Tenant Commercial SaaS Scale (100+ teams):** **NOT YET READY** — requires Phase 1–2 work (DB composite indexes + `Issue` unique constraint, `pgvector` migration, Redis-backed rate limiting, `app.py` modularization, and workspace/org isolation).

---

## B. Project Scorecard

| Category | Score | Justification & Evidence |
|---|---:|---|
| **Product Value** | **8.8 / 10** | Solves a real PM/engineering pain point (connecting noisy reviews to root causes & verifying fixes) with clear differentiation via code-enforced honesty (`guards.py`) and closed-loop `FixWatch`. |
| **Feature Completeness** | **8.2 / 10** | Full workflow: multi-source ingestion (Play Store, App Store, GitHub, Chrome Web Store, HN, SO, CSV/XLSX), anomaly detection, budgeted LangGraph investigation, evidence citations, reply drafts, capacity planning, learned patterns, public share briefs, MCP server. Missing: org multi-tenancy, expiring share links, native Slack/Jira/Linear OAuth setup UI. |
| **UI / UX** | **8.5 / 10** | Idea A redesign achieves a distinctive, cohesive industrial-instrument aesthetic across light and graphite-dark themes. Tour, mobile Ask, mobile Problems, Settings tables, and Reply Queue defects are fixed. Deductions for remaining full 102/102 gallery sign-off and legacy CSS cleanup. |
| **Frontend Quality** | **7.4 / 10** | Clean React 19 + TS strict build, zero `dangerouslySetInnerHTML`, good dialog focus management, 13/13 automated checks. Deductions for 516 kB main JS chunk, 2,583-line `tokens.css`, and 2,085-line `api.ts` monolith. |
| **Backend Quality** | **7.6 / 10** | Well-factored domain modules (`guards.py`, `auth.py`, `worker.py`, `replies.py`, `backlog.py`), clean Pydantic validation, upload size caps. Major deduction for 5,153-line `api/app.py` (134 routes) and dual `product`/`product_id` scoping. |
| **Database Architecture** | **6.8 / 10** | Portable SQLAlchemy 2.0 schema with clear provenance tables. Deductions for missing composite indexes (`reviews`, `trace_steps`, `llm_calls`), missing `Issue` unique constraint, missing FKs on several `product_id` columns, JSON embeddings instead of `pgvector`, and manual `_ADDITIVE_COLUMNS` alongside 1 Alembic migration. |
| **AI Reliability** | **9.0 / 10** | Industry-leading guardrails: structured JSON schemas, `UNTRUSTED_TEXT_RULE` prompt-injection defense, deterministic Bayesian updates, two-source corroboration, clause-level claim grounding, 90s/240s timeouts, fallback frontier pricing, and 100% golden eval harness. |
| **Security** | **8.1 / 10** | Strong auth/CSRF/CSP/bcrypt/session-versioning/secret-hygiene/upload-cap design. Deductions for in-memory proxy-unaware rate limiting (`ratelimit.py`), plaintext `ShareLink.token` without expiration, and single-tenant product visibility across all signed-in users. |
| **Performance** | **7.0 / 10** | Fast local builds (658ms Vite) and responsive UI. Deductions for 516 kB main JS bundle, 253 kB CSS bundle, Python-side cosine scans (`SCAN_CAP=2000`), and missing composite DB indexes. |
| **Scalability** | **6.3 / 10** | Scales comfortably to 10–100 users on one workspace. Bottlenecks at 1,000–10,000 users: in-process investigation threads by default, in-memory `slowapi`, JSON embeddings, missing composite indexes, and no multi-tenant isolation. |
| **Testing** | **8.4 / 10** | Extensive backend pytest suite + 13 frontend verification scripts + Playwright E2E and Idea A gallery harness. Deductions for VM harness fragility when component props evolve and no CI Playwright smoke job. |
| **Deployment** | **7.5 / 10** | Clear Vercel + Northflank + Supabase architecture, `ci.yml`, `deploy.yml`, `collect.yml`, `brief.yml`, `docker-compose.yml`, and `echolens preflight`. Deductions for `deploy.yml` only polling `/health` (doesn't verify deployed commit SHA), no worker service in `docker-compose.yml`, and unpushed local redesign. |
| **Maintainability** | **6.7 / 10** | Good inline comments explaining design decisions ("why" comments throughout). Deductions for `app.py` (5,153 lines), `tokens.css` (2,583 lines), `api.ts` (2,085 lines), ~40 MB of root zip archives, and 29 TODO/FIXME markers. |
| **Overall Production Readiness** | **7.8 / 10** | **Ready for single-workspace beta redeploy** once local changes are committed and full 102-screen gallery is re-verified; **Phase 1–2 hardening required** before commercial multi-tenant launch. |

---

## C. Detailed Audit Findings by Domain

### 1. Product & Feature Classification
| Feature | Status | Notes |
|---|---|---|
| Landing, Auth (Email/Password, Google SSO, Reset, Invite, Guest Demo) | **Fully functional** | HttpOnly cookies, CSRF, role caching, demo banner. |
| Today Dashboard (Focus problem, 14d/30d OLED dot charts, Good News, Health) | **Fully functional** | Real metrics, zero fabricated data. |
| Problems Board (All, Confirmed, Hunches, Requests, Watching, Fixed, Filters, Saved Views) | **Fully functional** | URL-synced filters, per-product saved views (server + guest localStorage). |
| Case Detail (Finding, Evidence, Trace SSE/Replay, Engineering, Discussion, History) | **Fully functional** | Inline citations `[A]`/`[B]`/`[C]`, mobile exhibit sheet, threaded comments, JSON export. |
| Customer Reply Queue (`?replies=1`) | **Fully functional** | Dedicated queue, fixed decimal version topic extraction, truthful translation/clipboard states. |
| Ask EchoLens (Full page + `Ctrl/Cmd+K` Drawer) | **Fully functional** | Shared conversation state, streaming with fallback, grounded citations. |
| Plan (Capacity slider, Bugs/Requests/Everything, Overrides, Tracker Export) | **Fully functional** | Durable `PlanExport` idempotency table; GitHub/Linear/Jira require env credentials. |
| Learned (Verified fixes, Team rules, Calibration accuracy, Honesty checks) | **Fully functional** | Self-calibrating `KnowledgeEdge` + `HumanRule`. |
| Sources & CSV/XLSX Importer | **Fully functional** | Play Store, App Store, GitHub, Chrome Web Store, HN, SO, CSV/XLSX preview & mapping. |
| Settings (8 sections: General, Costs, Sensitivity, Honesty, Integrations, Calibration, Account, Team) | **Fully functional** | Scrollable mobile tables, accurate dollar formatting. |
| Portfolio & 4-Step Onboarding Wizard | **Fully functional** | Multi-product switching; live first-read backfill status. |
| Public Shared Briefs (`/share/:token`) | **Fully functional** | Truthful 404/410/429/5xx/network states, print-safe CSS; lacks automatic expiration. |
| 4-Stage Guided Tour | **Fully functional** | Verified 0px overlap across 320px–2800px viewports with continuity from Today `#1`. |
| MCP Server (`echolens mcp`) | **Fully functional** | Read-only stdio server calling deployed API with bearer token. |
| Multi-Tenant Organizations & Per-Product ACLs | **Missing** | All authenticated users share one product list. |
| Native `pgvector` Semantic Retrieval | **Placeholder / Partial** | `pgvector` image in Docker, but schema uses JSON columns + Python cosine scan (`SCAN_CAP=2000`). |

### 2. Performance & Scalability Estimates (10 → 10,000 Users)
- **Measured locally:** Vite production build completes in **658 ms** (`124 modules`, main JS `516.12 kB` / `157.27 kB` gzip, main CSS `253.55 kB` / `47.29 kB` gzip). Frontend checks (`13` suites) complete in **10 s**.
- **10 users (single team):** Runs smoothly on single Northflank container + Supabase Postgres + Vercel.
- **100 users (1–3 teams):** Acceptable if `RUN_INVESTIGATIONS_IN_WEB=false` with 1 dedicated `echolens worker` and composite DB indexes added.
- **1,000 users:** **Bottlenecks hit:** in-memory `slowapi` breaks across multiple web replicas; `llm_calls` and `reviews` full-table/index-intersection scans slow dashboard queries; Python-side semantic cosine loop (`2000 × 256` floats per search) consumes API CPU.
- **10,000 users (multi-tenant SaaS):** **Architectural changes required:** organization/tenant isolation + RLS, `pgvector` HNSW indexes, Redis-backed rate limiting + pub/sub for SSE trace streaming, dedicated worker autoscaling, and CDN/edge caching for public briefs.

### 3. UI Mockup Progress vs. All 102 Canonical References
- **Canonical Reference Count:** **102** (`84` desktop PNGs in `EchoLens-Idea-A-UI-Reference/screens/` + `18` mobile PNGs in `EchoLens-Idea-A-UI-Reference/mobile/`, excluding `- Copy` duplicates).
- **Implementation Status:** All **102** screens/states have corresponding implemented routes, modals, drawers, or states mapped in `frontend/scripts/idea-a/review.mjs` (`capture.mjs` asserts `manifest.length === 102`).
- **Verified Visual Coverage Status:**
  - `frontend/artifacts/idea-a/index.html` currently holds **71/102 canonical references** (53 desktop + 18 mobile, 142+ unique light/dark captures, 228 PNGs total) from `verify-idea-a-e2e.mjs`.
  - Trial run of `frontend/scripts/idea-a/review.mjs --trial --only=D72,D73,D78,M14` passed **4/4** (`0` failures, `0` unexpected requests) after fixing the `POST /api/products/*/activate` fixture intercept.
  - **Remaining step for 100% visual sign-off:** Run the full `node scripts/idea-a/review.mjs` pass (all 102 references × 2 themes = 204 canonical captures) and publish its output into `frontend/artifacts/idea-a/`.

---

## G. Architectural Recommendations

- **Keep Unchanged:**
  - `backend/echolens/investigator/guards.py` and the LangGraph `plan → act → update → check` loop (core competitive moat).
  - HttpOnly cookie + double-submit CSRF authentication design (`backend/echolens/auth.py`).
  - Idea A design language, local `@fontsource-variable` typography, and light/graphite semantic token palette.
  - `WorkerJob` conditional-UPDATE / `SKIP LOCKED` claim pattern (`backend/echolens/worker.py`).
- **Refactor:**
  - Split `backend/echolens/api/app.py` (5,153 lines) into domain routers (`cases.py`, `investigations.py`, `sources.py`, `plan.py`, `learned.py`, `settings.py`, `webhooks.py`, `chat.py`, `public.py`).
  - Split `frontend/src/api.ts` (2,085 lines) into typed domain clients (`api/client.ts`, `api/cases.py`-style modules) and lazy-load `CaseDetail`, `Cases`, `Chat`, and `Landing` to bring main JS chunk under 250 kB.
  - Consolidate `frontend/src/tokens.css` (2,583 lines) + `instrument.css` (327 lines) and prune dead legacy styles.
- **Redesign / Introduce:**
  - Add proper Alembic migrations for missing composite indexes, `Issue` unique constraint, and `product_id` ForeignKeys; retire `_ADDITIVE_COLUMNS` in `db/session.py`.
  - Migrate `embedding` JSON columns to `pgvector` `vector` columns with HNSW indexes on Postgres.
  - Introduce Redis (or Postgres-backed) storage for `slowapi` rate limiting and configure trusted proxy `X-Forwarded-For` handling.
  - Add `expires_at` and SHA-256 token hashing to `ShareLink`.
  - Add `organizations` / `product_memberships` before multi-tenant commercial launch.
- **Remove:**
  - Remove ~40 MB duplicate root zip files (`EchoLens-UI-Reference.zip`, `UI-Reference.zip`) and archive stale historical audit/mockup directories out of the production repo (or `.gitignore` / move to external asset storage).
  - Remove legacy `fonts.googleapis.com` / `fonts.gstatic.com` from Vercel CSP once verified unused.
- **Stack Changes:** **None warranted.** FastAPI + SQLAlchemy 2.0 + LangGraph + React 19 + Vite + TypeScript is a strong, modern, maintainable stack for this product.
