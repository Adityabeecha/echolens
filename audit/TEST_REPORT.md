# EchoLens — Testing & Verification Report

**Run Date:** 2026-12-15  
**Environment:** Windows, Python 3.12 (`.venv`), Node.js 22+, Playwright Chromium, isolated in-memory/scratch SQLite DB (zero production DB or external API writes)

---

## 1. Summary of Executed Test Suites

| Suite | Command | Result | Details |
|---|---|---|---|
| **Backend Unit & Integration (`pytest`)** | `python -m pytest backend/tests -q --tb=short` (isolated scratch dir, `ECHOLENS_DB_URL=sqlite://`, `OPENAI_API_KEY=`, `ECHOLENS_ENV=dev`) | **PASS** | **1,307 passed, 1 skipped, 0 failed** (246.15s; 27 warnings) |
| **Frontend TypeScript Check** | `npx tsc -b` | **PASS** | **0 errors** |
| **Frontend Production Build** | `npm run build` (`vite build`) | **PASS** | **124 modules**, built in 658ms; 1 Vite chunk-size warning (`index-*.js` = 516.12 kB) |
| **Frontend Verification Suite (`npm run check`)** | `node scripts/run-checks.mjs` | **PASS** | **13 / 13 suites passed** (10s) |
| **Idea A Gallery Trial (`review.mjs`)** | `node scripts/idea-a/review.mjs --trial --only=D72,D73,D78,M14` | **PASS** | **4 / 4 canonical captures + 2 supplements, 0 failures, 0 unexpected requests** |
| **Idea A Playwright E2E (`verify-idea-a-e2e.mjs`)** | Executed against local isolated stack (`127.0.0.1:5176` → `127.0.0.1:8014`) | **PASS** | **142+ unique light/dark captures** (53/84 desktop + 18/18 mobile = 71/102 canonical refs); 4-stage Guided Tour verified 0px overlap across `320×700` to `2560×1440`; Reply Queue routing & clipboard verified |
| **Live Deployment Non-Destructive Check** | `curl -sI https://echolens-beta.vercel.app` | **CHECKED** | HTTP 200 OK; `Last-Modified: Mon, 14 Dec 2026 06:27:32 GMT` (pre-redesign build); strict CSP + HSTS + `X-Frame-Options: DENY` confirmed |

---

## 2. Breakdown of `npm run check` (13 / 13 Passed)

All 13 automated frontend checks passed after fixing 3 VM test harness mismatches introduced by recent component/hook refactors (no test assertions were weakened):

1. `PASS scripts/verify-approved-look.mjs`
2. `PASS scripts/verify-ask-views.mjs` *(fixed VM stub for `./api` pulled in transitively via `DemoFinding.tsx` → `hooks.ts`)*
3. `PASS scripts/verify-fe-platform.mjs`
4. `PASS scripts/verify-ops-reset.mjs`
5. `PASS scripts/verify-polish.mjs` *(fixed missing `isGuest` stub in `casesFixture`, `import.meta.env.VITE_API_BASE` replacement, and `./api` stub)*
6. `PASS scripts/verify-responsive-contract.mjs`
7. `PASS scripts/verify-sidebar-state.mjs`
8. `PASS scripts/verify-theme-mode.mjs`
9. `PASS scripts/verify-typesafe-regressions.mjs` *(updated `PlanExport` test props to new `items: PlanItem[]` signature and added `useDialog` stub)*
10. `PASS scripts/onboarding-progress.test.mjs`
11. `PASS src/screens/learned/model.test.mjs`
12. `PASS src/screens/plan/model.test.mjs`
13. `PASS src/screens/today/model.test.mjs`

---

## 3. Defects Fixed During This Verification Pass

1. **`frontend/scripts/idea-a/overlays.mjs` (`D72`, `D73`):** Intercepted `POST /api/products/*/activate` in the simulated first-read fixture so `onProductCreated` does not trigger `Unexpected request POST /api/products` in `browser.mjs`.
2. **`frontend/scripts/verify-ask-views.mjs`, `verify-polish.mjs`, `verify-typesafe-regressions.mjs`:** Updated stale VM stubs to match the current `DemoFinding` / `Cases` / `PlanExport` imports and props without weakening any behavioral assertions.
3. **Previously verified fixes preserved and confirmed passing:**
   - Decimal version topic extraction (`backend/echolens/replies.py` + `backend/tests/test_reply_topic.py`)
   - Customer Reply Queue single authoritative `?replies=1` URL state (`App.tsx`, `MoreTab.tsx`, `EngineeringTab.tsx`, `ReplyPanel.tsx`)
   - Large-monitor coordinate fix (`tokens.css` replacing `html { zoom }` with `--el-frame` / `--el-gutter`)
   - 4-stage Guided Tour responsiveness, continuity, and focus trapping (`FirstRunTour.tsx`)
   - Mobile Ask composer row alignment (`Chat.tsx`, `ask.css`) and Mobile Problems header stacking (`Cases.tsx`, `cases.css`)
   - Truthful Public Shared Brief HTTP status handling (`SharedBrief.tsx`, `api.ts`)

---

## 4. Warnings Observed in Backend `pytest`

- `backend/echolens/exporting.py:53` (`SAWarning`): `session.get(AnomalyEvent, inv.anomaly_id)` called when `inv.anomaly_id` is `None` (manual investigation). Should guard with `if inv and inv.anomaly_id`.
- `sentry_sdk`: `DeprecationWarning: The send_default_pii option is deprecated. Use data_collection instead.`
- `pyjwt`: `InsecureKeyLengthWarning` in unit test fixtures using short test secrets (production startup enforces strong `JWT_SECRET`).
- `fastapi.testclient`: `StarletteDeprecationWarning` regarding `httpx` / `httpx2`.

---

## 5. What Could Not Be Verified & Environmental Limitations

- **Live External Integrations:** Live OpenAI API calls, Google Play Store / App Store live scraping, GitHub OAuth / issue creation, Linear / Jira exports, Slack webhook delivery, and SMTP email delivery were intentionally **not** executed (no production secrets or external writes permitted).
- **Live Production Database (Supabase Postgres):** Never accessed or modified per safety policy; Postgres-specific behavior (pooler keepalives, `FOR UPDATE SKIP LOCKED`, `pgvector`) was verified by static code inspection rather than live Postgres load testing.
- **Full 204-Capture `review.mjs` Run:** Only the targeted 4-screen trial (`D72, D73, D78, M14`) was executed in this pass; the full 102-reference × 2-theme (204-capture) run of `frontend/scripts/idea-a/review.mjs` remains to be executed to publish 100% side-by-side visual sign-off in `frontend/artifacts/idea-a/`.
- **Cross-Browser Testing:** Browser verification used Playwright Chromium only (Firefox and Safari/WebKit were not executed).
