"""Storage schema (PRD §7) plus UI-driven fields (pause/escalate/manual cases).

SQLite in dev, Postgres (Supabase) later — everything here is portable.
`embedding` columns are nullable JSON placeholders reserving the pgvector
upgrade path; M1 search is keyword-based.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Float, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


# ── corpus ──────────────────────────────────────────────────────────────


class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        UniqueConstraint("ext_id", "product", name="uq_reviews_ext_product"),
        Index("ix_reviews_product_created", "product", "created_at"),
        Index("ix_reviews_product_rating_created", "product", "rating", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(32), default="play_store", index=True)
    ext_id: Mapped[str] = mapped_column(String(64), index=True)
    rating: Mapped[int] = mapped_column(Integer, index=True)
    text: Mapped[str] = mapped_column(Text)
    version: Mapped[str | None] = mapped_column(String(32), index=True)
    os_version: Mapped[str | None] = mapped_column(String(32), index=True)
    created_at: Mapped[datetime] = mapped_column(index=True)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True, deferred=True)
    # v1.0: which tracked product/app this row belongs to (package name)
    product: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    # Detected language ("en", "es", "und" = undetermined) and, for non-English
    # reviews, an English translation. Analysis reads text_en when present;
    # quotes always show `text`, verbatim.
    lang: Mapped[str | None] = mapped_column(String(8), nullable=True, index=True)
    text_en: Mapped[str | None] = mapped_column(Text, nullable=True)


class Issue(Base):
    __tablename__ = "issues"
    __table_args__ = (Index("ix_issues_product_created", "product", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # Repo-qualified ("owner/repo#123") and NOT globally unique: two tracked
    # repos legitimately both have an issue #1. Uniqueness is per (ext_id,
    # product), enforced by the collector's scoped lookup.
    ext_id: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(Text)
    body_snippet: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(16), default="open")
    reactions: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(index=True)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True, deferred=True)
    labels: Mapped[list | None] = mapped_column(JSON, nullable=True)  # v1.0 GitHub labels
    product: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)


class Post(Base):
    __tablename__ = "posts"
    __table_args__ = (UniqueConstraint("ext_id", "product", name="uq_posts_ext_product"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(32), default="reddit")
    ext_id: Mapped[str] = mapped_column(String(64), index=True)
    subreddit: Mapped[str | None] = mapped_column(String(64))
    text_snippet: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(index=True)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True, deferred=True)
    product: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)


class FeedbackEntry(Base):
    """v10: the channels that aren't stores, trackers or social — support
    tickets, in-app feedback, community forums.

    Deliberately generic. Every new channel that arrives shaped like "someone
    said something at a time" lands here instead of earning its own table, and
    feedback.collect_items normalises it alongside the older three.
    """
    __tablename__ = "feedback_entries"
    __table_args__ = (
        UniqueConstraint("ext_id", "product", name="uq_feedback_entries_ext_product"),
        Index("ix_feedback_entries_product_created", "product", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    channel: Mapped[str] = mapped_column(String(32), index=True)  # support|in_app|forum
    ext_id: Mapped[str] = mapped_column(String(96), index=True)
    text: Mapped[str] = mapped_column(Text)
    product: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    author_kind: Mapped[str] = mapped_column(String(16), default="user")
    priority: Mapped[str | None] = mapped_column(String(16), nullable=True)  # p0..p3
    status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(index=True)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True, deferred=True)
    meta_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class KnowledgeEdge(Base):
    """v12: one learned cause->effect belief about how THIS product breaks.

    "Changes to <subsystem> tend to cause <symptom>." Mined from confirmed
    findings, then self-calibrated: every time a new problem in the subsystem
    does or does not show the symptom, the edge is reinforced or decayed, so a
    cause that stops holding retires itself instead of lingering as folklore.
    """
    __tablename__ = "knowledge_edges"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    subsystem: Mapped[str] = mapped_column(String(48), index=True)   # sync, onboarding, ...
    symptom: Mapped[str] = mapped_column(String(48), index=True)     # battery-drain, churn, ...
    # evidence tallies — the edge's whole justification
    supports: Mapped[int] = mapped_column(Integer, default=0)   # confirmed times it held
    refutes: Mapped[int] = mapped_column(Integer, default=0)    # times predicted, didn't hold
    verified_count: Mapped[int] = mapped_column(Integer, default=0)  # distinct confirmed fixes
    case_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)   # findings behind it
    # Every investigation already GRADED against this edge. Distinct from
    # case_ids (which is provenance — the confirmed fixes that mined it) because
    # calibrate_from_history must never score the same case twice: it used to
    # re-grade the whole corpus on every call, so pressing "rebuild" five times
    # manufactured corroboration out of nothing.
    graded_case_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)
    terms: Mapped[list | None] = mapped_column(JSON, nullable=True)      # matching vocabulary
    last_seen: Mapped[datetime | None] = mapped_column(nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="active")   # active|retired
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class Release(Base):
    __tablename__ = "releases"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Not globally unique: two products can both ship "v1.0.0". The version
    # string stays bare because get_release_notes prefix-matches it.
    version: Mapped[str] = mapped_column(String(32), index=True)
    notes: Mapped[str] = mapped_column(Text)
    released_at: Mapped[datetime] = mapped_column(index=True)
    product: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)


# ── v1.0 operational tables ─────────────────────────────────────────────


class Product(Base):
    """v8.0: the tenant of everything. Each product owns its own sources, corpus
    slice, anomalies, cases, patterns and budgets — nothing is global anymore."""
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    package_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    github_repo: Mapped[str | None] = mapped_column(String(256), nullable=True)
    is_demo: Mapped[bool] = mapped_column(default=False)
    # per-product budget overrides; falls back to the global defaults
    limits_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class CollectorState(Base):
    """One row per configured collector — its incremental watermark and health
    (PRD/roadmap v1.0). Lets ingestion be idempotent and observable."""
    __tablename__ = "collector_state"

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(32), index=True)      # play_store|github|reddit
    identifier: Mapped[str] = mapped_column(String(256))            # package / repo / subreddit
    product: Mapped[str | None] = mapped_column(String(128), nullable=True)
    watermark: Mapped[str | None] = mapped_column(String(64), nullable=True)  # ISO ts or ext_id cursor
    status: Mapped[str] = mapped_column(String(16), default="idle")  # idle|running|healthy|error
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_run_at: Mapped[datetime | None] = mapped_column(nullable=True)
    items_last_run: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(default=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)


class Setting(Base):
    """Workspace-level key/value settings (e.g. adjustable budget limits)."""
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)


class User(Base):
    """Auth principal with an RBAC role (v1.0). Passwords are bcrypt-hashed."""
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(256), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(16), default="viewer")  # admin|reviewer|viewer
    # v8.0: which product this user was last looking at (server-side, so a refresh
    # lands them back on it instead of re-showing the wizard)
    last_active_product_id: Mapped[int | None] = mapped_column(nullable=True)
    # Bumped when the password changes. Every token carries the version it was
    # issued under, so a reset ends sessions everywhere instead of leaving a
    # stolen token valid for its full lifetime. NULL (rows from before) == 0.
    session_version: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class PasswordReset(Base):
    """A single-use link to set a password: a reset, or an invite to a new
    account. Only the token's SHA-256 is stored, so a database read cannot be
    turned into a working link."""
    __tablename__ = "password_resets"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    purpose: Mapped[str] = mapped_column(String(16), default="reset")   # reset|invite
    expires_at: Mapped[datetime] = mapped_column()
    used_at: Mapped[datetime | None] = mapped_column(nullable=True)
    created_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class AccessRequest(Base):
    """Someone without an account asking to use EchoLens ("Request access")."""
    __tablename__ = "access_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(256), index=True)
    app: Mapped[str] = mapped_column(String(256), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class SavedView(Base):
    """A user's named Cases filters, private to one product."""
    __tablename__ = "saved_views"
    __table_args__ = (UniqueConstraint("user_id", "product_id", "name",
                                       name="uq_saved_views_owner_product_name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # Like other author ids, this also supports the synthetic dev principal (0).
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


# ── investigation state ────────────────────────────────────────────────


class AnomalyEvent(Base):
    __tablename__ = "anomaly_events"
    __table_args__ = (
        Index("ix_anomaly_events_prod_status_merged", "product_id", "status", "merged_into_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str | None] = mapped_column(String(64), unique=True)  # "demo1"
    type: Mapped[str] = mapped_column(String(64))  # negative_review_spike, ...
    metric: Mapped[str] = mapped_column(String(128))
    delta: Mapped[float] = mapped_column(Float)
    z: Mapped[float] = mapped_column(Float)
    window: Mapped[str] = mapped_column(String(64))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="pending")  # pending|triaged|investigating|closed
    # v6.0: for a regression anomaly, the original resolved case it re-opens.
    parent_case_id: Mapped[int | None] = mapped_column(nullable=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    # v8.0 dedupe key: one anomaly per (product, metric, type, window)
    window_start: Mapped[datetime | None] = mapped_column(nullable=True)
    window_end: Mapped[datetime | None] = mapped_column(nullable=True)
    # when this row was superseded/merged into another anomaly
    merged_into_id: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class QueuedInvestigation(Base):
    """v10: one queue for everything waiting to be investigated.

    Per-theme "Investigate" buttons fought the daily budget — each click either
    started a run or was silently refused, and you had to click one at a time.
    Selections now become queue rows the orchestrator drains: it merges them with
    anomaly-driven work, orders by severity then by the order you picked, and
    stops at the daily cap instead of dropping the remainder on the floor.
    """
    __tablename__ = "investigation_queue"
    __table_args__ = (
        Index("ix_inv_queue_prod_status_order", "product_id", "status", "priority", "selection_order"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    anomaly_id: Mapped[int | None] = mapped_column(ForeignKey("anomaly_events.id"), index=True)
    # queued|running|done|cancelled|failed
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    # anomaly|manual_theme — manual picks rank below real spikes
    source: Mapped[str] = mapped_column(String(24), default="anomaly")
    # severity band first, then the order the user selected them in
    priority: Mapped[int] = mapped_column(Integer, default=100)
    selection_order: Mapped[int] = mapped_column(Integer, default=0)
    budget_tier: Mapped[str] = mapped_column(String(16), default="quick")
    title: Mapped[str] = mapped_column(Text, default="")
    # set once the orchestrator starts it, so the feed can link to the live case
    investigation_id: Mapped[int | None] = mapped_column(nullable=True)
    # why it is still waiting, e.g. "daily limit reached — runs tomorrow"
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(nullable=True)
    # "Investigate now anyway": who bypassed the daily cap for this one row,
    # when, and the cost estimate they were shown. Auditable after the fact.
    override_by: Mapped[str | None] = mapped_column(String(256), nullable=True)
    override_at: Mapped[datetime | None] = mapped_column(nullable=True)
    override_estimate_usd: Mapped[float | None] = mapped_column(Float, nullable=True)


class WorkerJob(Base):
    """Work the web process hands to a separate `echolens worker`.

    With RUN_INVESTIGATIONS_IN_WEB=false the API no longer starts a thread per
    investigation; it records the call here and returns. A worker claims a row
    with one conditional UPDATE (status queued -> running), so two workers can
    never run the same job, and runs the same function the thread would have.
    """
    __tablename__ = "worker_jobs"
    __table_args__ = (Index("ix_worker_jobs_status_id", "status", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # run|claimed|extend|resume|challenge|slack_challenge — see api/app.py _job_targets
    kind: Mapped[str] = mapped_column(String(32))
    args: Mapped[list] = mapped_column(JSON, default=list)
    # queued|running|done|failed
    status: Mapped[str] = mapped_column(String(16), default="queued", index=True)
    claimed_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    claimed_at: Mapped[datetime | None] = mapped_column(nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ThemeOverride(Base):
    """A person's correction to a discovered theme, per product.

    Discovery is re-run on new data and its names are generated, so a rename
    typed into the UI cannot live on the theme itself — it would be gone on the
    next refresh. Overrides sit beside discovery and are applied after it:

    * label        — display name instead of the generated statement
    * merged_into  — fold this theme's reviews into another theme's slug
    * muted        — hidden from lists, and the detector stops raising new
                     signals for its terms
    """
    __tablename__ = "theme_overrides"
    __table_args__ = (UniqueConstraint("product_id", "slug", name="uq_theme_override"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    slug: Mapped[str] = mapped_column(String(128))
    label: Mapped[str | None] = mapped_column(Text, nullable=True)
    merged_into: Mapped[str | None] = mapped_column(String(128), nullable=True)
    muted: Mapped[bool] = mapped_column(default=False)
    updated_by: Mapped[str | None] = mapped_column(String(256), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)


class FixWatch(Base):
    """v6.0 closed-loop verification: links a finding's GitHub issue to the metric
    it should fix, then watches whether the fix actually worked.

    Lifecycle: issue_open → (issue closes) [waiting_for_release →] watching → confirmed | persists_reopened,
    and later possibly → regressed if the fixed theme re-spikes."""
    __tablename__ = "fix_watches"
    __table_args__ = (Index("ix_fix_watches_prod_status", "product_id", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id"), index=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    repo: Mapped[str] = mapped_column(String(256))
    issue_number: Mapped[int] = mapped_column(Integer, index=True)
    issue_url: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(24), default="issue_open")
    terms: Mapped[list] = mapped_column(JSON, default=list)   # theme keywords being watched
    metric: Mapped[str] = mapped_column(String(160), default="")
    window_days: Mapped[int] = mapped_column(Integer, default=14)
    fix_date: Mapped[datetime | None] = mapped_column(nullable=True)      # when the issue closed
    baseline_rate: Mapped[float | None] = mapped_column(Float, nullable=True)  # pre-fix complaint rate
    post_rate: Mapped[float | None] = mapped_column(Float, nullable=True)      # post-fix complaint rate
    confirmed_at: Mapped[datetime | None] = mapped_column(nullable=True)
    chart_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # before/after series
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    # Version-aware verification: the app version carrying the fix. When set, the
    # post-fix window opens at the first review on that version (release_seen_at)
    # rather than at issue close, because a mobile release takes days to reach users.
    fixed_in_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    release_seen_at: Mapped[datetime | None] = mapped_column(nullable=True)
    shipped_at: Mapped[datetime | None] = mapped_column(nullable=True)
    shipped_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class TriageDecision(Base):
    """One orchestrator ruling on one anomaly (PRD §4.1): investigate / ignore /
    merge. First-class so Cases can show *why* something was not pursued."""
    __tablename__ = "triage_decisions"

    id: Mapped[int] = mapped_column(primary_key=True)
    anomaly_id: Mapped[int] = mapped_column(ForeignKey("anomaly_events.id"), index=True)
    decision: Mapped[str] = mapped_column(String(16))  # investigate|ignore|merge
    reason: Mapped[str] = mapped_column(Text, default="")
    budget_tier: Mapped[str | None] = mapped_column(String(16), nullable=True)
    merge_into_anomaly_id: Mapped[int | None] = mapped_column(
        ForeignKey("anomaly_events.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class Investigation(Base):
    __tablename__ = "investigations"
    __table_args__ = (
        Index("ix_investigations_prod_status_created", "product_id", "status", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    anomaly_id: Mapped[int | None] = mapped_column(ForeignKey("anomaly_events.id"), index=True)
    status: Mapped[str] = mapped_column(String(32), default="running")
    # running|resolved|insufficient_evidence|needs_human|budget_exhausted
    opened_by: Mapped[str] = mapped_column(String(16), default="anomaly")  # anomaly|manual
    budget_tier: Mapped[str] = mapped_column(String(16), default="standard")
    budget_json: Mapped[dict] = mapped_column(JSON, default=dict)
    paused: Mapped[bool] = mapped_column(default=False)
    escalated: Mapped[bool] = mapped_column(default=False)
    # set when this case was re-opened by a human challenge (PRD §4.1)
    reopens_investigation_id: Mapped[int | None] = mapped_column(nullable=True)
    # v1.0 recovery: serialized loop state, refreshed each iteration
    checkpoint_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # v3.0: data-availability caveats captured at start (e.g. a stale source), so
    # the finding can disclose what was unavailable during the investigation.
    data_notes: Mapped[list | None] = mapped_column(JSON, nullable=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    # v9.0 cross-product transfer: the validated pattern this case started from,
    # if any. Recorded so the shortcut can be MEASURED (seeded vs cold cases)
    # rather than asserted.
    seeded_from_pattern: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Reviewer-granted budget extensions, [{at, n, by}], for the case History.
    # Not in checkpoint_json: the investigator rewrites that wholesale each step.
    extensions_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(nullable=True)


class HypothesisRow(Base):
    __tablename__ = "hypotheses"

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    hid: Mapped[str] = mapped_column(String(8))  # "H1"
    statement: Mapped[str] = mapped_column(Text)
    confidence: Mapped[float] = mapped_column(Float, default=0.5)
    status: Mapped[str] = mapped_column(String(16), default="active")  # active|supported|rejected
    json: Mapped[dict] = mapped_column(JSON, default=dict)  # evidence_for/against, next_test


class EvidenceRow(Base):
    __tablename__ = "evidence"

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    eid: Mapped[str] = mapped_column(String(12))  # "ev_007"
    source: Mapped[str] = mapped_column(String(32))
    ref: Mapped[str] = mapped_column(String(128))  # re-retrievable pointer
    snippet: Mapped[str] = mapped_column(Text)
    retrieved_by: Mapped[str] = mapped_column(Text)
    json: Mapped[dict] = mapped_column(JSON, default=dict)  # supports/contradicts


class TraceStep(Base):
    __tablename__ = "trace_steps"
    __table_args__ = (Index("ix_trace_steps_inv_seq", "investigation_id", "seq"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(8))  # THINK|TOOL|EVID|UPDT|FAIL|CHECK
    content_json: Mapped[dict] = mapped_column(JSON, default=dict)
    tokens: Mapped[int] = mapped_column(Integer, default=0)
    ms: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class Finding(Base):
    __tablename__ = "findings"
    __table_args__ = (Index("ix_findings_prod_created", "product_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    summary: Mapped[str] = mapped_column(Text)
    confidence: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(16), default="draft")  # draft|approved|challenged
    json: Mapped[dict] = mapped_column(JSON, default=dict)  # prose, claim->evidence map, what_would_settle_it
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class SentAlert(Base):
    """Successful incident delivery, scoped to one product/channel/24h window.

    Member ids let a later, stronger signal join an already delivered incident
    without changing its identity and sending the same incident again.
    """
    __tablename__ = "sent_alerts"
    __table_args__ = (UniqueConstraint("incident_key", "window_start", "channel", "kind",
                                      name="uq_sent_alert_window"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int | None] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=True, index=True)
    incident_key: Mapped[str] = mapped_column(String(96), index=True)
    window_start: Mapped[datetime] = mapped_column(index=True)
    channel: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))  # instant|digest
    member_ids: Mapped[list] = mapped_column(JSON, default=list)
    finding_ids: Mapped[list] = mapped_column(JSON, default=list)


class Recommendation(Base):
    __tablename__ = "recommendations"

    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id"), index=True)
    action: Mapped[str] = mapped_column(Text)
    rationale: Mapped[str] = mapped_column(Text, default="")
    effort: Mapped[str] = mapped_column(String(8), default="MED")
    impact: Mapped[str] = mapped_column(String(8), default="MED")
    rank: Mapped[int] = mapped_column(Integer, default=1)


class ReviewFeedback(Base):
    __tablename__ = "review_feedback"

    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id"), index=True)
    action: Mapped[str] = mapped_column(String(16))  # approve|challenge
    note: Mapped[str] = mapped_column(Text, default="")
    user_id: Mapped[int | None] = mapped_column(nullable=True)  # v1.0 audit: who acted
    # v5.0 challenge autopsy: structured reason category (wrong_cause|weak_evidence|
    # wrong_severity|already_knew) so failure modes roll up into visible weak spots.
    reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    actual_cause: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class HumanRule(Base):
    """A team's editable hints, kept separate from evidence-derived knowledge."""
    __tablename__ = "human_rules"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    text: Mapped[str] = mapped_column(Text)
    author: Mapped[str | None] = mapped_column(String(256), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="active")
    case_id: Mapped[int | None] = mapped_column(nullable=True)
    # Unique source identity makes lazy legacy import safe on repeated reads.
    feedback_id: Mapped[int | None] = mapped_column(ForeignKey("review_feedback.id"),
                                                    nullable=True, unique=True)
    origin: Mapped[str] = mapped_column(String(16), default="team")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow)


class PlanExport(Base):
    """Durable per-item claims: an uncertain remote write must never repeat blindly."""
    __tablename__ = "plan_exports"
    __table_args__ = (UniqueConstraint("product_id", "tracker", "destination", "item_key",
                                      name="uq_plan_export_item"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    tracker: Mapped[str] = mapped_column(String(16))
    destination: Mapped[str] = mapped_column(String(256))
    item_key: Mapped[str] = mapped_column(String(96))
    status: Mapped[str] = mapped_column(String(16), default="pending")
    url: Mapped[str | None] = mapped_column(Text, nullable=True)
    number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class CaseMerge(Base):
    """A duplicate's evidence stays on its case; this link makes it related."""
    __tablename__ = "case_merges"

    id: Mapped[int] = mapped_column(primary_key=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), unique=True)
    target_id: Mapped[int] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class Comment(Base):
    """v5.0: a threaded discussion on a case.

    Anchored to the INVESTIGATION, not the finding. A challenged case re-opens
    as a new investigation with a new finding, and the discussion that led to
    the challenge is exactly the context the next reviewer needs — anchoring to
    the finding would strand it on the superseded row.

    `product_id` is denormalised from the investigation so comments can be
    scoped and filtered without a join, the same way findings are.
    """
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    # Threading is one level deep on purpose: a reply-to-a-reply chain buries
    # the decision a PM is looking for. Replies hang off a top-level comment.
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("comments.id"),
                                                  nullable=True, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"),
                                                nullable=True, index=True)
    body: Mapped[str] = mapped_column(Text)
    # Soft delete: removing the row would orphan its replies and silently
    # rewrite the audit trail a challenge decision was based on.
    deleted_at: Mapped[datetime | None] = mapped_column(nullable=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"),
                                                   nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)
    edited_at: Mapped[datetime | None] = mapped_column(nullable=True)


class Mention(Base):
    """v5.0: one @mention, resolved to a real user at write time.

    Stored rather than re-parsed on read: the body is editable, and an inbox
    that recomputed mentions would silently un-notify someone when a typo was
    fixed. Resolution happens once, against the users table, so a mention of a
    non-existent handle is dropped instead of becoming a dangling notification.
    """
    __tablename__ = "mentions"

    id: Mapped[int] = mapped_column(primary_key=True)
    comment_id: Mapped[int] = mapped_column(ForeignKey("comments.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    read_at: Mapped[datetime | None] = mapped_column(nullable=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"),
                                                   nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class ReviewRequest(Base):
    """v5.0: an explicit ask for a named person to sign off a case.

    The existing approve/challenge is a single reviewer acting alone. This adds
    the step before it — "who is meant to look at this, and are they done?" —
    without changing what approve/challenge mean, so the honesty guarantees
    around a finding's status are untouched.
    """
    __tablename__ = "review_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id"), index=True)
    requested_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    requested_of_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"),
                                                        nullable=True, index=True)
    note: Mapped[str] = mapped_column(Text, default="")
    # pending | approved | changes_requested | cancelled
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    resolved_at: Mapped[datetime | None] = mapped_column(nullable=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"),
                                                   nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class LLMCall(Base):
    __tablename__ = "llm_calls"
    __table_args__ = (
        Index("ix_llm_calls_prod_created", "product_id", "created_at"),
        Index("ix_llm_calls_inv_created", "investigation_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int | None] = mapped_column(ForeignKey("investigations.id"), index=True)
    # Calls made OUTSIDE a case (chat, triage, theme discovery, the feedback
    # graph) have no investigation to attribute them to; without this they
    # were invisible to per-product costs and to the monthly budget.
    product_id: Mapped[int | None] = mapped_column(Integer, index=True, nullable=True)
    agent: Mapped[str] = mapped_column(String(32))  # investigator.plan, orchestrator, ...
    model: Mapped[str] = mapped_column(String(64), default="")
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0.0)
    ms: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class FindingDecision(Base):
    """v15: the PRODUCT decision on a finding, separate from its accuracy review.

    Approve/Challenge answers "is this true?". This answers "what are we doing
    about it?" — fix now, park until a date, or won't fix (by design, not worth
    it). Append-only: the latest row is the decision in force, earlier rows are
    the audit trail History reads back.
    """
    __tablename__ = "finding_decisions"

    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id"), index=True)
    investigation_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    decision: Mapped[str] = mapped_column(String(16))   # fix_now|park|wont_fix|cleared
    revisit_by: Mapped[datetime | None] = mapped_column(nullable=True)  # park only
    reason: Mapped[str] = mapped_column(Text, default="")
    user_id: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class ShareLink(Base):
    """v15: a revocable, read-only public link to ONE finding's brief.

    The token is the whole credential (secrets.token_urlsafe), so it is unique
    and never derived from an id. Revoking sets revoked_at rather than deleting,
    so "who shared this, and when was it pulled" stays answerable.
    """
    __tablename__ = "share_links"

    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id"), index=True)
    product_id: Mapped[int | None] = mapped_column(nullable=True, index=True)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_by: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(nullable=True)
