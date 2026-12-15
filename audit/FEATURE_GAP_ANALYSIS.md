# EchoLens — Feature Gap Analysis

This analysis evaluates missing or incomplete capabilities from a real product manager / engineering lead's perspective, avoiding feature bloat and focusing strictly on gaps that affect adoption, retention, reliability, or commercial readiness.

---

## Must Have (Blocks Commercial Multi-Tenant / Reliable Production Use)

### GAP-01 · Separate Worker Deployment Enabled by Default
- **Current State:** `backend/echolens/worker.py` is implemented, but `RUN_INVESTIGATIONS_IN_WEB=true` is the default and `docker-compose.yml` lacks a `worker` service.
- **User Problem Solved:** Prevents long-running investigations from dying mid-flight during API redeploys or memory spikes, ensuring PMs never wait 15 minutes for zombie recovery.

### GAP-02 · Expiring & Hashed Public Share Links
- **Current State:** `ShareLink` supports manual revocation only; tokens are stored in plaintext and never auto-expire.
- **User Problem Solved:** Lets PMs safely share executive briefs with leadership or external stakeholders with automatic expiration (e.g., 7/30/90 days) and honest `410 Expired` vs `404 Unavailable` states.

### GAP-03 · Proxy-Safe Distributed Rate Limiting
- **Current State:** `slowapi` runs in-memory on raw client socket IP (`ratelimit.py`).
- **User Problem Solved:** Prevents teams behind a corporate NAT or reverse proxy from triggering false `429 Too Many Requests` errors, while protecting OpenAI credit budgets across multiple API replicas.

### GAP-04 · Full 102/102 Idea A Visual Verification Gallery & CI Browser Smoke Gate
- **Current State:** All 102 canonical references are implemented and mapped in `review.mjs`, but only 71/102 are published in `frontend/artifacts/idea-a/index.html`, and `ci.yml` has no Playwright browser check.
- **User Problem Solved:** Guarantees zero visual regressions (clipping, tour overlaps, mobile composer misalignment) before every production release.

---

## Should Have (Needed for Paid Team / Commercial SaaS Growth)

### GAP-05 · Multi-Tenant Organizations & Per-Product Access Control
- **Current State:** Single workspace namespace; all signed-in users see all products.
- **User Problem Solved:** Enables selling EchoLens as hosted multi-tenant SaaS (or allowing large companies to isolate business-unit products and sensitive customer feedback).

### GAP-06 · Native `pgvector` Semantic Search (Replacing 2,000-Row Python Scan)
- **Current State:** Embeddings stored as JSON; semantic search caps at `SCAN_CAP = 2000` newest rows in Python.
- **User Problem Solved:** Ensures high-volume apps (10,000+ monthly reviews) don't miss recurring historical patterns or slow down the API during active investigations.

### GAP-07 · Self-Serve Integration Setup (GitHub App / Linear / Jira / Slack OAuth)
- **Current State:** Integrations (Slack webhook, GitHub token, Linear/Jira credentials) are configured via server environment variables (`alert_settings.py`, `ENV_SETUP.md`).
- **User Problem Solved:** Eliminates DevOps friction for PMs trying to connect their own GitHub/Linear/Jira/Slack workspace from the Settings → Integrations UI.

### GAP-08 · Commit-SHA Verified Deployments (`deploy.yml`)
- **Current State:** `deploy.yml` polls `/health` for HTTP 200, which can pass against the previous container while a new build is still rolling out or silently failed.
- **User Problem Solved:** Guarantees the team knows with certainty which commit is live in production.

---

## Could Have (High-Value Differentiation Post-Launch)

### GAP-09 · Automated Customer Reply Localization (Opt-In Translation)
- **Current State:** `ReplyPanel.tsx` accurately flags non-English reviews as `TRANSLATION REQUIRED` rather than fabricating translations.
- **User Problem Solved:** Adds an explicit, budgeted "Draft translated reply" button for non-English reviews while preserving human review and draft-only safety.

### GAP-10 · Scheduled Digest & Alert Configuration per Product (UI-Editable Recipients/Channels)
- **Current State:** Alert severity thresholds exist, but destination channels are global env vars.
- **User Problem Solved:** Lets multi-product teams route Product A's critical spikes to `#team-a-alerts` and Product B's to `#team-b-alerts`.

### GAP-11 · In-App Data Export & Retention Self-Service
- **Current State:** Case history exports JSON and Plan exports Markdown/trackers; raw retention is an env var (`RETENTION_DAYS`).
- **User Problem Solved:** Helps enterprise security/compliance reviews (GDPR/SOC2) with per-product retention controls and full workspace export.

---

## Not Required (Explicitly Out of Scope — Avoid Bloat)

- **Autonomous Posting of Customer Replies:** Directly violates EchoLens's human-in-the-loop safety model; draft-and-copy is the right boundary.
- **Generic BI / Custom SQL Dashboard Builder:** Dilutes the "precision forensic instrument" identity into a generic SaaS dashboard.
- **Replacing the Tech Stack (e.g., Next.js / Microservices):** FastAPI + SQLAlchemy + LangGraph + React 19 + Vite is already fast, typed, and cohesive; modularizing inside the current stack delivers 10x better ROI.
