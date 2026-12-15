# EchoLens — Detailed Issue Register

Severity scale:
- **P0 — Critical:** Security, data loss, or core functionality failure
- **P1 — High:** Significant functionality, integrity, or reliability problem
- **P2 — Medium:** Usability, performance, scalability, or maintainability problem
- **P3 — Low:** Polish, cleanup, or minor improvement

---

### ISS-001 · Database / Data Integrity · Missing DB-level Unique Constraint on `issues(ext_id, product)`
- **Severity:** P1 — High | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/models.py` (`Issue`, lines 48–64)
- **Evidence:** `Review`, `Post`, and `FeedbackEntry` all define `UniqueConstraint("ext_id", "product")`, whereas `Issue` has no `UniqueConstraint` and relies on an inline comment: *"enforced by the collector's scoped lookup."*
- **Root Cause:** Historical schema evolution left `Issue` deduplication in application code only.
- **Impact:** Concurrent scheduled/manual GitHub collection runs can insert duplicate issue rows for the same `(ext_id, product)`, skewing anomaly counts and evidence lists.
- **Recommended Solution:** Deduplicate any existing rows in an Alembic migration and add `UniqueConstraint("ext_id", "product", name="uq_issues_ext_product")`.
- **Effort:** S (2–4h) | **Dependencies:** Alembic migration setup
- **Acceptance Criteria:** Attempting to insert two `Issue` rows with identical `(ext_id, product)` raises `IntegrityError`; collector handles upsert/conflict cleanly.

---

### ISS-002 · Security / Scalability · In-Memory, Proxy-Unaware Rate Limiter
- **Severity:** P1 — High | **Confidence:** Confirmed
- **Affected:** `backend/echolens/api/ratelimit.py` (lines 1–6)
- **Evidence:** `limiter = Limiter(key_func=get_remote_address, default_limits=["240/minute"])` uses slowapi's default in-memory backend and raw `request.client.host`.
- **Root Cause:** Single-instance MVP configuration never upgraded for reverse-proxy / multi-replica deployments.
- **Impact:** Behind Northflank/Nginx proxies without trusted forwarded-header middleware, all users can share one IP bucket (causing false 429s); across multiple API replicas, per-IP limits multiply by replica count and reset on restart.
- **Recommended Solution:** Configure `uvicorn --proxy-headers --forwarded-allow-ips=<proxy>` (or custom `key_func` reading trusted `X-Forwarded-For` / authenticated user ID) and back `Limiter` with Redis (`storage_uri=settings.redis_url`) in production.
- **Effort:** M (0.5–1d) | **Dependencies:** Redis or shared store for multi-replica prod
- **Acceptance Criteria:** Rate-limit keys resolve to true client IP (or user ID) behind Nginx/Northflank and persist across restarts/replicas.

---

### ISS-003 · Reliability / Operations · Investigations Run Inside Web Process by Default
- **Severity:** P1 — High | **Confidence:** Confirmed
- **Affected:** `backend/echolens/config.py` (line 156: `run_investigations_in_web: bool = True`), `docker-compose.yml` (lines 21–35)
- **Evidence:** Although `backend/echolens/worker.py` implements a clean `WorkerJob` queue with `FOR UPDATE SKIP LOCKED`, the default config runs investigations in web daemon threads and `docker-compose.yml` defines no `worker` service.
- **Root Cause:** Backwards compatibility with free-tier single-container deploys.
- **Impact:** Any web container redeploy, restart, or OOM kill terminates running investigations mid-loop (forcing 15-minute zombie watchdog recovery) and couples LLM/tool CPU usage to API request latency.
- **Recommended Solution:** Add a `worker` service to `docker-compose.yml` (`echolens worker`), set `RUN_INVESTIGATIONS_IN_WEB=false` in production deployment templates (`DEPLOY.md`, Northflank), and alert on stale `worker_last_seen` from `/health`.
- **Effort:** S (2–4h) | **Dependencies:** None
- **Acceptance Criteria:** Production/Compose deploys run investigations exclusively in `echolens worker`; web restarts do not interrupt active investigations.

---

### ISS-004 · Architecture / Security · Single-Tenant Product Namespace (No Org/Workspace Isolation)
- **Severity:** P1 — High (for commercial multi-tenant launch; P3 for single-team internal deploy) | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/models.py` (`Product`, `User`), `backend/echolens/auth.py`
- **Evidence:** `Product` has no `organization_id`/`workspace_id`; every authenticated `viewer`/`reviewer`/`admin` can access all products in the database.
- **Root Cause:** EchoLens was designed as a single-organization deployment.
- **Impact:** Blocks multi-customer SaaS hosting on a shared database; any accidental onboarding of two companies into one instance exposes cross-company feedback and findings.
- **Recommended Solution:** Before multi-tenant SaaS launch, introduce `Organization` and `Membership` tables, scope all product queries by `org_id`, and enable Postgres Row-Level Security (RLS).
- **Effort:** L (1–2 weeks) | **Dependencies:** Alembic migrations, auth token org claim
- **Acceptance Criteria:** Users in Org A receive 403/404 for every product, case, review, and share link belonging to Org B, verified by cross-tenant isolation tests.

---

### ISS-005 · Deployment · Live Production Deployment Is Out of Date vs. Local Redesign
- **Severity:** P1 — High (Release Blocker until synced) | **Confidence:** Confirmed
- **Affected:** `https://echolens-beta.vercel.app`, local Git working tree (`116` uncommitted files)
- **Evidence:** Live Vercel `Last-Modified: Mon, 14 Dec 2026 06:27:32 GMT`; local workspace has 116 uncommitted files including the entire Idea A UI redesign, reply topic extraction fix (`replies.py`), tour responsiveness fix, and mobile Ask/Problems fixes.
- **Root Cause:** Work has not yet been committed, pushed, and redeployed pending final audit sign-off.
- **Impact:** Live users still experience the older UI and the confirmed bugs (e.g., `"Thanks for flagging The v3."`, tour overlap at 1920px/320px, `?replies=1` tab leakage).
- **Recommended Solution:** Complete final 102/102 gallery verification, review and commit changes in logical commits, push to `main`, and verify both Vercel and Northflank rollouts.
- **Effort:** S (1–2h) | **Dependencies:** User approval to commit/push/deploy
- **Acceptance Criteria:** Production frontend and API serve the new Idea A build and pass post-deploy smoke checks.

---

### ISS-006 · Backend Maintainability · 5,153-Line API Monolith (`api/app.py`)
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/api/app.py` (5,153 lines, 134 route decorators)
- **Evidence:** Only `api/routes/accounts.py` (11 routes) has been extracted; 134 routes, dozens of Pydantic models, lifespan hooks, and background helpers live in one file.
- **Root Cause:** Incremental feature additions over 15+ product milestones appended directly to `app.py`.
- **Impact:** High cognitive load, frequent merge conflicts, difficult RBAC/rate-limit auditing, slower onboarding for new engineers.
- **Recommended Solution:** Extract `APIRouter` modules by domain (`cases`, `investigations`, `sources`, `plan`, `learned`, `settings`, `chat`, `webhooks`, `public`) while keeping `app.py` focused on app factory, middleware, and router registration.
- **Effort:** M (2–3d) | **Dependencies:** None (existing pytest suite provides strong safety net)
- **Acceptance Criteria:** `app.py` < 400 lines; all 145 routes preserved with identical URLs/contracts and 100% pytest pass rate.

---

### ISS-007 · Database Performance · Missing Composite Indexes on High-Growth Tables
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/models.py` (`Review`, `TraceStep`, `LLMCall`, `Issue`)
- **Evidence:**
  - `Review` has single-column indexes only — no `(product, created_at)` or `(product, rating, created_at)`.
  - `TraceStep` has `investigation_id` only — no `(investigation_id, seq)`.
  - `LLMCall` has no index on `created_at` or `(product_id, created_at)`.
- **Root Cause:** Single-column `index=True` defaults were sufficient for small SQLite/demo datasets.
- **Impact:** As review volume reaches 100k+ rows and `llm_calls` grows, timeline charts, anomaly scans, SSE trace tailing, and monthly budget checks degrade to slow index intersections or sequential scans.
- **Recommended Solution:** Add Alembic migration creating `ix_reviews_product_created`, `ix_trace_steps_inv_seq`, `ix_llm_calls_product_created`, and `ix_issues_product_created`.
- **Effort:** S (2–4h) | **Dependencies:** Alembic migration
- **Acceptance Criteria:** `EXPLAIN ANALYZE` on Postgres shows Index Scan on time-windowed review queries, trace tailing, and monthly cost queries.

---

### ISS-008 · Database Integrity · Dual Product Keying (`product` String vs. `product_id` Integer) & Missing FKs
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/models.py` (`Review`, `Issue`, `Post`, `Release`, `FeedbackEntry`, `AnomalyEvent`, `Investigation`, `Finding`, `FixWatch`, `CollectorState`, `KnowledgeEdge`, `LLMCall`, `FindingDecision`, `ShareLink`)
- **Evidence:** Corpus tables reference products by string `product` (no FK); 9 workflow tables have `product_id: Mapped[int | None]` with no `ForeignKey("products.id")`.
- **Root Cause:** `Product` was introduced in v8.0 after corpus and investigation tables already existed.
- **Impact:** Renaming a product risks decoupling corpus rows if not updated everywhere; deleting a product relies entirely on application-level cleanup rather than DB referential integrity.
- **Recommended Solution:** Add `product_id` FK (with `ON DELETE CASCADE` or explicit cleanup policy) to workflow tables via Alembic, and plan a phased backfill of `product_id` onto corpus tables.
- **Effort:** M (2–3d) | **Dependencies:** Alembic migration + data backfill
- **Acceptance Criteria:** Foreign key constraints enforced on Postgres; product delete leaves zero orphaned rows.

---

### ISS-009 · AI / Search Scalability · In-Memory Python Cosine Similarity Capped at 2,000 Rows
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/search/semantic.py` (lines 60–90), `backend/echolens/db/models.py` (`embedding: JSON`)
- **Evidence:** `semantic_scores()` loads up to `SCAN_CAP = 2000` JSON float arrays per search call and computes cosine similarity in a Python loop, despite `docker-compose.yml` already using `pgvector/pgvector:pg16`.
- **Root Cause:** SQLite portability kept embeddings in JSON columns.
- **Impact:** At >2,000 reviews per product, older relevant complaints are silently invisible to semantic search, and each search call consumes significant API CPU and DB network bandwidth.
- **Recommended Solution:** On Postgres, use `pgvector` `vector(N)` columns with HNSW index and `<=>` cosine distance queries; keep Python fallback only for SQLite dev/tests.
- **Effort:** M (2–3d) | **Dependencies:** `pgvector` Python package + Alembic migration
- **Acceptance Criteria:** Postgres semantic search queries full corpus via HNSW index in <50 ms without loading embeddings into Python memory.

---

### ISS-010 · Frontend Performance · Main JS Bundle Exceeds 500 kB (`516.12 kB`) & Heavy CSS (`253.55 kB`)
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `frontend/src/App.tsx` (lines 12, 17–20), `frontend/src/tokens.css` (2,583 lines), `frontend/src/api.ts` (2,085 lines)
- **Evidence:** `npm run build` outputs `dist/assets/index-*.js 516.12 kB │ gzip: 157.27 kB` with Vite's `(!) Some chunks are larger than 500 kB after minification` warning, plus `dist/assets/index-*.css 253.55 kB`.
- **Root Cause:** `Landing`, `Today`, `Cases`, `CaseDetail`, and `Chat` are all eagerly imported in `App.tsx`, and `tokens.css` retains legacy pre-redesign rules alongside `instrument.css`.
- **Impact:** Slower initial Time-to-Interactive on mobile/3G networks, especially for first-time landing page visitors who download the full workspace (`Cases`, `CaseDetail`, `Chat`) before ever signing in.
- **Recommended Solution:** Lazy-load `Landing`, `Cases`, `CaseDetail`, and `Chat` via `React.lazy`, split `api.ts` into domain modules, and prune unused legacy selectors from `tokens.css`.
- **Effort:** M (1–2d) | **Dependencies:** None
- **Acceptance Criteria:** Main initial JS chunk < 250 kB minified (< 80 kB gzip); zero Vite chunk-size warnings; CSS bundle reduced by >25%.

---

### ISS-011 · Database Migrations · Dual Migration System (`_ADDITIVE_COLUMNS` + Single Alembic Baseline)
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/session.py` (lines 18–61), `backend/echolens/db/migrations/versions/0001_baseline.py`
- **Evidence:** `init_db()` runs a hand-maintained 42-tuple `_ADDITIVE_COLUMNS` `ALTER TABLE` loop on every startup alongside a single `0001_baseline.py` Alembic revision.
- **Root Cause:** Rapid iteration before Alembic was introduced.
- **Impact:** Schema drift risk between fresh databases (`create_all`), existing databases (`_ADDITIVE_COLUMNS`), and Alembic history; cannot safely express constraints, indexes, or column type changes.
- **Recommended Solution:** Freeze `_ADDITIVE_COLUMNS` as legacy-only and route all new schema/index/constraint changes strictly through Alembic revisions.
- **Effort:** S (0.5d) | **Dependencies:** None
- **Acceptance Criteria:** All new migrations live in `alembic/versions/` and run cleanly on both empty and upgraded Postgres DBs.

---

### ISS-012 · Security / Privacy · `ShareLink` Tokens Stored Plaintext Without Expiration
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `backend/echolens/db/models.py` (`ShareLink`, lines 702–717)
- **Evidence:** Unlike `PasswordReset` (which stores `token_hash` SHA-256 and `expires_at`), `ShareLink` stores plaintext `token` and has no `expires_at` column.
- **Root Cause:** Initial v15 share-link implementation prioritized manual revocation only.
- **Impact:** Shared briefs remain publicly accessible indefinitely unless manually revoked, and a DB read/backup exposes active share URLs.
- **Recommended Solution:** Add optional `expires_at` (default 30 days, configurable) and store `token_hash` (returning plaintext token only at creation time). Update `SharedBrief.tsx` to display explicit expiration when backend returns HTTP 410.
- **Effort:** S (0.5d) | **Dependencies:** Alembic migration
- **Acceptance Criteria:** Expired share links return HTTP 410 and render the expired state; DB stores only SHA-256 hash of new tokens.

---

### ISS-013 · CI/CD & Verification · `deploy.yml` Doesn't Verify Deployed Commit SHA & CI Lacks Browser Smoke Test
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `.github/workflows/deploy.yml` (lines 31–44), `.github/workflows/ci.yml`
- **Evidence:** `deploy.yml` explicitly notes: *"The old build may keep answering 200 while the new one rolls out, so this confirms the service is up, not which build it is."* `ci.yml` runs `npm run check` (VM harnesses) but no Playwright browser smoke test.
- **Root Cause:** Lightweight initial CI setup.
- **Impact:** Silent failed rollouts on Northflank can appear green in `deploy.yml`; CSS/layout regressions (like the tour overlap or mobile Ask composer bug) are only caught by manual Playwright runs.
- **Recommended Solution:** Expose `git_sha` in `GET /health` (injected at Docker build time) and assert it in `deploy.yml`; add a fast Playwright smoke job (desktop + mobile light/dark) to `ci.yml`.
- **Effort:** S (0.5–1d) | **Dependencies:** Dockerfile `ARG GIT_SHA`
- **Acceptance Criteria:** `deploy.yml` fails if `/health` does not report the pushed commit SHA within timeout; `ci.yml` runs core Playwright assertions on PRs.

---

### ISS-014 · UI/UX Verification · Full 102/102 Idea A Visual Gallery Not Yet Published to `frontend/artifacts/idea-a/`
- **Severity:** P2 — Medium | **Confidence:** Confirmed
- **Affected:** `frontend/artifacts/idea-a/index.html`, `frontend/scripts/idea-a/review.mjs`
- **Evidence:** `frontend/artifacts/idea-a/` currently contains 228 PNGs covering 71/102 canonical references from `verify-idea-a-e2e.mjs`. The newer `review.mjs` script covers all 102 canonical references (`manifest.length === 102`) and passed our trial run (`D72,D73,D78,M14`: 0 failures), but its full 204-capture run has not yet been published into `frontend/artifacts/idea-a/`.
- **Root Cause:** Iterative development of `review.mjs` was still in trial mode.
- **Impact:** 31 canonical desktop/mobile references do not yet have published side-by-side Light + Graphite screenshots in the review gallery.
- **Recommended Solution:** Run full `node scripts/idea-a/review.mjs` against the local preview stack and publish the generated 204+ capture gallery to `frontend/artifacts/idea-a/`.
- **Effort:** S (1–2h) | **Dependencies:** Local preview server
- **Acceptance Criteria:** All 102 canonical references (84 desktop + 18 mobile) have verified Light and Graphite captures with 0 failures and 0 duplicate images.

---

### ISS-015 · Repository Hygiene · ~40 MB of Duplicate Reference Zips & Stale Folders in Repo Root
- **Severity:** P3 — Low | **Confidence:** Confirmed
- **Affected:** `EchoLens-UI-Reference.zip` (19.7 MB), `UI-Reference.zip` (19.7 MB), `UI-Reference/`, `echolens-ui-build/`, `typesafe_review_artifacts/`, `graphify-out/`
- **Evidence:** Directory listing confirms two ~19.7 MB zip archives plus multiple historical reference/artifact directories in the repo root.
- **Root Cause:** Design handoffs and audit outputs accumulated in the working directory.
- **Impact:** Bloats clones, search indexing, and context windows; risks accidental commits of large binaries.
- **Recommended Solution:** Add artifact/reference directories and `*.zip` to `.gitignore` (after confirming with the user before deleting any local reference files).
- **Effort:** XS (30m) | **Dependencies:** User approval
- **Acceptance Criteria:** Git repository contains no multi-megabyte binary zips or generated review artifacts.

---

### ISS-016 · Security Polish · Legacy Google Fonts Origins Still Allowed in Vercel CSP
- **Severity:** P3 — Low | **Confidence:** Confirmed
- **Affected:** `frontend/vercel.json` (line 13)
- **Evidence:** `style-src` and `font-src` still whitelist `https://fonts.googleapis.com` and `https://fonts.gstatic.com`, even though Inter and Roboto Mono are now self-hosted via `@fontsource-variable/*`.
- **Root Cause:** `vercel.json` CSP was not tightened after migrating to local fonts.
- **Impact:** Minimal security risk, slightly broader CSP than needed.
- **Recommended Solution:** Remove `https://fonts.googleapis.com` and `https://fonts.gstatic.com` from `frontend/vercel.json` CSP after confirming zero external font requests in browser DevTools.
- **Effort:** XS (15m) | **Dependencies:** None
- **Acceptance Criteria:** Zero CSP violations in browser console; fonts load 100% from `'self'`.

---

### ISS-017 · Code Hygiene · 29 Unresolved `TODO`/`FIXME` Comments & `notify.py` Hash Deep Links
- **Severity:** P3 — Low | **Confidence:** Confirmed
- **Affected:** Backend (18 markers), Frontend (11 markers), `backend/echolens/notify.py` (line 29: `f"{base}/#/cases/{investigation_id}"`)
- **Evidence:** `notify.py` still emits legacy hash URLs (`#/cases/1`). While `frontend/src/router.ts` maintains backwards compatibility via `hashchange`, canonical clean URLs (`/cases/{id}` or `/p/{pid}/cases/{id}`) are preferred for email/Slack links.
- **Root Cause:** Notification helper predates History API routing migration.
- **Impact:** Minor UX flicker on hash-to-path rewrite when opening links from Slack/email.
- **Recommended Solution:** Update `notify.deep_link()` to emit `/cases/{investigation_id}` (or `/p/{product_id}/cases/{investigation_id}` when `product_id` is known) while keeping `router.ts` hash fallback for old links.
- **Effort:** XS (30m) | **Dependencies:** None
- **Acceptance Criteria:** Slack and email links open directly on the clean path without hash redirect.
