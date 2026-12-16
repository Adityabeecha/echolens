# EchoLens Idea A Verification & Comparison Gallery

Automated geometry, functional regression, and 102-reference visual comparison suite for the EchoLens Idea A UI.

## Prerequisites

- A local synthetic preview running at `http://127.0.0.1:5184` (override with `ECHOLENS_URL`, restricted to `127.0.0.1` / `localhost`, with `ALLOW_GUEST=true`).
- Isolated local account/team/signup fixtures are launched automatically in memory via `preview.py` on ephemeral localhost ports; no real user accounts, credentials, or external network calls are used.

## Commands (run from `frontend/`)

```powershell
# Full verification: geometry tour + functional regressions + 102x2 gallery capture, validation & publish
node scripts/verify-idea-a-e2e.mjs

# Quick geometry sanity check (light theme, 320/1280/1440 viewports only)
node scripts/verify-idea-a-e2e.mjs --quick

# Full geometry tour only (all viewports, both themes, rotation & reverse)
node scripts/verify-idea-a-e2e.mjs --geometry-only

# Functional regressions only (optional filter names + --trial for light-only)
node scripts/idea-a/regression.mjs
node scripts/idea-a/regression.mjs replies --trial

# Staging capture only (writes to temp dir, does not publish)
node scripts/idea-a/review.mjs --only=D47,D57,D79 --trial --flat
```

## Gallery Publishing & Integrity

- Reference manifest is parsed from `EchoLens-Idea-A-UI-Reference/UX-Flow.md` (84 desktop + 18 mobile = 102 references).
- `review.mjs` captures all 102 states in both Light and Graphite Dark plus scrollable pane supplements into a temporary staging directory.
- `publish.mjs` validates every staged PNG before publishing:
  - PNG signature and IHDR dimensions (`1440×900` desktop, `390×844` mobile)
  - SHA-256 hash match and zero duplicate canonical images
  - Complete 102 × 2 canonical coverage with 0 failures
  - Token/secret leak scan across generated HTML and `manifest.json`
  - Playwright check of the rendered gallery (combined filters, search, zoom/fit, Escape focus return, and Mobile lightbox `ArrowLeft` staying within mobile results)
- Validated runs are copied into a new versioned directory `frontend/artifacts/idea-a/runs/<runId>/` and `frontend/artifacts/idea-a/index.html` is updated only after all checks pass. Previous screenshots are never overwritten, and failed runs leave the existing gallery intact.

## Honest Scope & Known Limitations

- **Visually Reviewed vs. Captured:** Only references explicitly visually inspected against their original mockup are labeled `Visually Reviewed`; all other passing captures are labeled `Captured · Auto Only`.
- **D72–D73 (Onboarding progress / ready):** Scoped fixture simulation using actual local sample counts; no external collection starts.
- **M80 (Mobile exhibit sheet):** Displays matching negative reviews and cited crash issue evidence, not live device telemetry.
- **D55 (Calibration):** Read-only threshold display (`80%` / `50%`).
- **D71 (Unavailable share link):** Real HTTP 404 from local backend; 410/429/503/network client handling is tested in `regression.mjs`.
- **D40 / M40 / D63 (Ask):** Renders cited local sample answers in demo mode without external LLM calls.
- **D54 / D65 / D69 (Integrations & Exports):** Unconnected trackers in local preview; no external tickets or posts are created.
- **D79 / D38 / M38 (Customer Reply Queue):** Draft-only; English-only tone switching (`warm` default, `concise`, `formal`), client-side formula-safe CSV export, and manual local-only posted checklist that resets when leaving the queue.
