"""Deterministic anomaly detector (PRD §4.1). Pure stats, no LLM, unit-tested.

Signals:
- negative_review_spike  — z-score of daily 1-star volume vs a trailing baseline
- theme_volume_surge     — jump in a term's share of negative reviews / posts
- issue_velocity_surge   — jump in GitHub issues/week matching a term

The detector only NOTICES anomalies and scores their severity. Deciding which
ones deserve an investigation is the orchestrator's judgment call (triage),
never the detector's — that split is the whole point of the architecture.
"""
from __future__ import annotations

import statistics
from collections import defaultdict
from dataclasses import dataclass, field
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from echolens.db.models import AnomalyEvent, Issue, Post, Review
from echolens.tools._util import match_score, terms_of
from echolens.translate import analysis_text

AS_OF = datetime(2026, 7, 17, tzinfo=timezone.utc)  # fallback only
RECENT_DAYS = 7
BASELINE_DAYS = 28

# v3.0 baseline quality guard: below this average daily review volume, a 7-day
# window is too noisy to trust, so the detector honestly WIDENS its windows
# instead of firing on statistical noise (and says so).
LOW_VOLUME_PER_DAY = 3
LOW_VOLUME_RECENT_DAYS = 14
LOW_VOLUME_BASELINE_DAYS = 56

# Very small apps: under this many reviews a week even across the widened
# 14d/56d windows, a z-score built from one or two reviews is an anecdote with
# a number attached. Such signals are dropped, and a theme only surfaces as a
# "low-volume watch" once WATCH_MIN_REVIEWS distinct reviews name it within
# WATCH_DAYS — labelled as a watch, never as a measured spike.
VERY_LOW_PER_WEEK = 10
MIN_REVIEWS_BEHIND_SIGNAL = 3
WATCH_DAYS = 14
WATCH_MIN_REVIEWS = 3


def reference_now(session: Session, product: str | None = None) -> datetime:
    """The 'now' we reason from: the latest review timestamp in the corpus. Works
    for both the frozen synthetic set and live real data — never a hardcoded date.

    Scoped by product. Unscoped, one product's healthy collector supplied the
    clock for a product whose own collector had stalled, so every window for the
    stalled product landed after its last review and silently measured zero —
    a dead source read as "no complaints" instead of "no data".
    """
    stmt = select(Review.created_at)
    if product:
        stmt = stmt.where(Review.product == product)
    latest = session.scalar(stmt.order_by(Review.created_at.desc()).limit(1))
    if latest is None and product:
        # this product has no corpus at all — fall back to the global clock
        latest = session.scalar(
            select(Review.created_at).order_by(Review.created_at.desc()).limit(1))
    if latest is None:
        return AS_OF
    return latest if latest.tzinfo else latest.replace(tzinfo=timezone.utc)


@dataclass
class Windows:
    """The recent/baseline window sizes a scan should use, widened automatically
    when the corpus is too sparse for a 7-day window to be meaningful."""
    recent: int = RECENT_DAYS
    baseline: int = BASELINE_DAYS
    low_volume: bool = False

    @property
    def note(self) -> str:
        return (f" (low review volume — widened to {self.recent}d/{self.baseline}d windows)"
                if self.low_volume else "")


def choose_windows(session: Session, as_of: datetime, product: str | None = None) -> Windows:
    """Pick window sizes from the corpus density near `as_of` (v3.0)."""
    span = BASELINE_DAYS + RECENT_DAYS
    start = as_of - timedelta(days=span)
    stmt = select(func.count(Review.id)).where(
        Review.created_at >= start, Review.created_at <= as_of)
    if product:
        stmt = stmt.where(Review.product == product)
    n = session.scalar(stmt) or 0
    if n / span < LOW_VOLUME_PER_DAY:
        return Windows(LOW_VOLUME_RECENT_DAYS, LOW_VOLUME_BASELINE_DAYS, low_volume=True)
    return Windows()

# What the detector watches. (term, human label). Kept small and explicit.
# Themes are DERIVED per product from its own feedback (see _derived_terms).
# These constants remain only as an explicit operator override via settings.
# They used to be the defaults, which meant every product on the system was
# scanned for the synthetic demo's themes — a brand-new product would reliably
# surface "sync/battery issue reports" it had never had.
POST_TERMS = [("slow", "'app is slow' mentions")]


def _derived_terms(texts: list[str], k: int = 5, product: str | None = None) -> list[tuple[str, str]]:
    """The themes THIS product's users actually complain about.

    Emergent, from the corpus in front of us, with no fixed keyword list — the
    same rule textkit.top_themes already follows. Lumo still finds battery and
    shipping because its reviews genuinely say so, not because they were baked
    into the detector.
    """
    from echolens.textkit import top_themes, tokenize
    usable = [t for t in texts if (t or "").strip()]
    if len(usable) < 5:
        return []   # too little to characterise; better silent than invented

    # Overlapping n-grams describe ONE problem, not several: "keep reloading",
    # "reloading switch" and "switch between" all came from the same sentence and
    # would otherwise open five near-identical cases for a single complaint.
    # A new term must share no word with one already accepted.
    out: list[tuple[str, str]] = []
    claimed: set[str] = set()
    # The product's own name is in every report ("brave browser" topped
    # Brave's issues) and says nothing about what is wrong.
    own = set(tokenize(product or ""))
    for th in top_themes(usable, k=k * 3):
        label = (th.get("label") or "").strip()
        if not label:
            continue
        words = set(tokenize(label))
        if not words or words & claimed or words <= own:
            continue
        claimed |= words
        out.append((label, f"'{label}' complaints"))
        if len(out) >= k:
            break
    return out

# Severity thresholds on the z-score.
SEV1_Z, SEV2_Z, SEV3_Z = 3.0, 2.0, 1.0
# Ceiling for the zero-variance fallback in _zscore. A perfectly stable baseline
# makes a true z-score undefined, and the effect-size substitute is a ratio that
# can be arbitrarily large — capped here so "the baseline was flat" can never
# read as stronger proof than a genuine multi-sigma spike.
ZERO_VAR_Z_CAP = 4.0
# Floor on the baseline standard deviation used in a z-score.
#
# An ALMOST-flat baseline is not evidence of precision, it is a small sample.
# 27 days at 5 and one at 6 gives stdev 0.19, so a recent mean of 6 — one extra
# review per day — scored z=5.1 and published as SEV1. The perfectly-flat branch
# below is already capped at 4.0 for exactly this reason; without a floor the
# near-flat case was treated as STRONGER evidence than the flat one.
#
# Half a review per day is the smallest movement worth calling a deviation.
MIN_BASELINE_STD = 0.5


@dataclass
class Candidate:
    slug: str
    type: str
    metric: str
    delta: float
    z: float
    window: str
    description: str
    severity: str = field(default="SEV3")
    # How many reviews in the recent window the signal rests on. None for
    # signals that are not built from reviews (issues, posts).
    support: int | None = None


def _severity(z: float) -> str:
    if z >= SEV1_Z:
        return "SEV1"
    if z >= SEV2_Z:
        return "SEV2"
    return "SEV3"


def _daily_counts(rows, key, start: datetime, end: datetime) -> list[float]:
    """Daily counts over (start, end] — start-exclusive, end-inclusive.

    Both ends used to be inclusive, so a 28+7 day span produced 36 buckets and
    the baseline slice was 29 days while every docstring, description string and
    window label said 28. One day of drift is small, but it made the emitted
    "vs trailing 28d baseline" text false.
    """
    daily: dict = defaultdict(float)
    d = start.date() + timedelta(days=1)
    while d <= end.date():
        daily[d] = 0.0
        d += timedelta(days=1)
    for r in rows:
        day = key(r)
        # `start.date() <` — start-EXCLUSIVE, matching the pre-fill above, which
        # begins at start.date()+1. The filter used `<=`, so a row landing
        # exactly on the boundary day created a 36th bucket and a 29-day
        # "trailing 28d baseline". Whether that happened depended on whether a
        # review happened to arrive on that one day, so the baseline length
        # silently varied between products and between runs.
        if start.date() < day <= end.date():
            daily[day] += 1
    return [daily[d] for d in sorted(daily)]


def _zscore(recent: list[float], baseline: list[float]) -> tuple[float, float]:
    """(z, delta_pct) of the recent mean against the baseline distribution.

    A zero-variance baseline used to return z=0.0, which every caller reads as
    "no signal" — so the CLEANEST possible evidence was the one guaranteed to be
    discarded. A product sitting at exactly 5.0 stars for a month and then
    collapsing to 1.0 has std_b == 0, and the collapse scored zero.

    When the baseline does not vary, a z-score is undefined rather than zero, so
    we fall back to a scale-free effect size: how large the shift is relative to
    the baseline level. It is deliberately conservative (a change has to be
    proportionally large to clear the same threshold) and it is capped, because
    a jump from a baseline of zero is unbounded and must not report as infinity.
    """
    if not recent or not baseline:
        return 0.0, 0.0
    mean_r, mean_b = statistics.mean(recent), statistics.mean(baseline)
    std_b = statistics.stdev(baseline) if len(baseline) > 1 else 0.0
    delta = (mean_r - mean_b) / mean_b if mean_b else 0.0

    if std_b > 0:
        # Floored: see MIN_BASELINE_STD. Also capped, so a near-flat baseline
        # cannot outscore the perfectly-flat branch below.
        z = (mean_r - mean_b) / max(std_b, MIN_BASELINE_STD)
        z = max(-ZERO_VAR_Z_CAP, min(ZERO_VAR_Z_CAP, z))
    elif mean_r == mean_b:
        z = 0.0                      # genuinely flat: no signal, correctly
    elif mean_b > 0:
        # Perfectly stable baseline. Treat one baseline-unit of movement as one
        # sigma; capped so a large ratio cannot masquerade as overwhelming proof.
        z = max(-ZERO_VAR_Z_CAP, min(ZERO_VAR_Z_CAP, (mean_r - mean_b) / mean_b))
    else:
        # Baseline of exactly zero (e.g. nobody ever complained about this).
        # Any sustained appearance is meaningful, but the ratio is undefined —
        # score it by absolute volume, still capped.
        z = min(ZERO_VAR_Z_CAP, mean_r) if mean_r > 0 else 0.0
    return round(z, 2), round(delta, 3)


def detect_volume_spike(session: Session, as_of: datetime | None = None,
                        win: Windows | None = None, product: str | None = None) -> Candidate | None:
    as_of = as_of or reference_now(session, product)
    win = win or Windows()
    start = as_of - timedelta(days=win.baseline + win.recent)
    end_dt = as_of + timedelta(days=1)
    stmt = select(Review.created_at).where(
        Review.rating == 1, Review.created_at >= start, Review.created_at <= end_dt)
    if product:
        stmt = stmt.where(Review.product == product)
    rows = session.scalars(stmt).all()
    series = _daily_counts(rows, lambda dt: dt.date(), start, as_of)
    if len(series) <= win.recent:
        return None
    baseline, recent = series[:-win.recent], series[-win.recent:]
    z, delta = _zscore(recent, baseline)
    if z < SEV3_Z:
        return None
    return Candidate(
        slug="auto-neg-review-spike", type="negative_review_spike",
        metric="daily 1-star review volume", delta=delta, z=z, window=f"{win.recent}d",
        description=f"1-star reviews {delta:+.0%} vs trailing {win.baseline}d baseline "
                    f"(z={z}); recent window ends {as_of.date()}.{win.note}",
        severity=_severity(z),
        support=int(sum(recent)),
    )


def _share_series(rows, text_of, day_of, terms, start, as_of, negatives_only):
    """Per-day share (%) of items mentioning the term, for days that HAVE data.

    A day with no reviews used to append 0.0 — a measured "0% of complaints were
    about this" — which is not what an empty day means. On a sparse corpus those
    zeros dragged the baseline toward nothing, and a theme mentioned by 100% of
    negatives on every day it appeared was reported as a SEV1 surge against a
    baseline it had never actually fallen below. Days without data are omitted,
    so the mean is over observations rather than over the calendar.
    """
    by_day_total: dict = defaultdict(int)
    by_day_hit: dict = defaultdict(int)
    for r in rows:
        day = day_of(r)
        if not (start.date() <= day <= as_of.date()):
            continue
        if negatives_only and getattr(r, "rating", 1) > 2:
            continue
        by_day_total[day] += 1
        if match_score(text_of(r), terms) > 0:
            by_day_hit[day] += 1
    d = start.date()
    series: list[tuple] = []
    while d <= as_of.date():
        tot = by_day_total.get(d, 0)
        if tot:
            series.append((d, 100 * by_day_hit.get(d, 0) / tot))
        d += timedelta(days=1)
    return series


def _split_by_date(series: list[tuple], as_of, recent_days: int):
    """(baseline, recent) shares split on the calendar, not on list position.

    Index slicing assumed one entry per day. Now that days without data are
    omitted, `series[-7:]` would silently reach back weeks on a sparse corpus.
    """
    cutoff = (as_of - timedelta(days=recent_days)).date()
    baseline = [v for d, v in series if d <= cutoff]
    recent = [v for d, v in series if d > cutoff]
    return baseline, recent


def detect_rating_drop(session: Session, as_of: datetime | None = None,
                       win: Windows | None = None, product: str | None = None) -> Candidate | None:
    """Theme-agnostic: a real drop in average star rating. Works for ANY app,
    no keyword list required."""
    as_of = as_of or reference_now(session, product)
    win = win or Windows()
    start = as_of - timedelta(days=win.baseline + win.recent)
    end_dt = as_of + timedelta(days=1)
    stmt = select(Review.created_at, Review.rating).where(
        Review.created_at >= start, Review.created_at <= end_dt)
    if product:
        stmt = stmt.where(Review.product == product)
    rows = session.execute(stmt).all()
    daily: dict = defaultdict(list)
    for created_at, rating in rows:
        if start.date() <= created_at.date() <= as_of.date():
            daily[created_at.date()].append(rating)
    # Split by DATE, not by row index. Slicing `series[-recent:]` took the last
    # 7 days-that-happened-to-have-reviews, which on a sparse corpus can span
    # months — while the description still claimed "the last 7 days".
    cutoff = (as_of - timedelta(days=win.recent)).date()
    baseline = [statistics.mean(daily[d]) for d in sorted(daily) if daily[d] and d <= cutoff]
    recent = [statistics.mean(daily[d]) for d in sorted(daily) if daily[d] and d > cutoff]
    if not baseline or not recent or len(baseline) < 2:
        return None
    mean_b, mean_r = statistics.mean(baseline), statistics.mean(recent)
    std_b = statistics.stdev(baseline)
    drop = mean_b - mean_r
    if drop < 0.3:                 # not a meaningful drop
        return None
    if std_b > 0:
        z = round(drop / std_b, 2)
    else:
        # Same zero-variance blind spot as _zscore: a rock-steady rating that
        # collapses is the strongest signal there is, and it scored zero.
        z = round(min(ZERO_VAR_Z_CAP, drop / mean_b) if mean_b else 0.0, 2)
    if z < SEV3_Z:
        return None
    return Candidate(
        slug="auto-rating-drop", type="rating_drop",
        metric="average star rating", delta=round(-drop / mean_b, 3), z=z, window=f"{win.recent}d",
        description=f"Average rating fell from {mean_b:.2f}★ to {mean_r:.2f}★ over the last "
                    f"{win.recent} days (z={z}).{win.note}",
        severity=_severity(z),
        support=sum(len(daily[d]) for d in daily if d > cutoff),
    )


def detect_theme_surges(session: Session, as_of: datetime | None = None,
                        win: Windows | None = None, product: str | None = None) -> list[Candidate]:
    as_of = as_of or reference_now(session, product)
    win = win or Windows()
    start = as_of - timedelta(days=win.baseline + win.recent)
    r_stmt = select(Review).where(Review.created_at >= start)
    p_stmt = select(Post).where(Post.created_at >= start)
    if product:
        r_stmt = r_stmt.where(Review.product == product)
        p_stmt = p_stmt.where(Post.product == product)
    reviews = session.scalars(r_stmt).all()
    posts = session.scalars(p_stmt).all()
    out: list[Candidate] = []

    from echolens.config import settings
    # A real product supplies its OWN themes; the built-in Lumo terms are only the
    # demo default and are dropped once a real operator configures their terms.
    extra = settings.extra_theme_terms
    theme_terms = ([(t, f"'{t}' complaints") for t in extra] if extra
                   else _derived_terms([analysis_text(r) for r in reviews if (r.rating or 5) <= 2],
                                       product=_own_words(session, product)))
    for term, label in theme_terms:
        terms = terms_of(term)
        # English translation when there is one, so a Spanish complaint about
        # the same theme counts toward its surge.
        series = _share_series(reviews, analysis_text, lambda r: r.created_at.date(),
                               terms, start, as_of, negatives_only=True)
        baseline, recent = _split_by_date(series, as_of, win.recent)
        # A baseline of fewer than two observed days cannot establish normal.
        if len(baseline) < 2 or not recent:
            continue
        z, delta = _zscore(recent, baseline)
        if z < SEV3_Z or statistics.mean(recent) < 3:
            continue
        cutoff = (as_of - timedelta(days=win.recent)).date()
        matched = [r for r in reviews
                   if (r.rating or 5) <= 2 and cutoff < r.created_at.date() <= as_of.date()
                   and match_score(analysis_text(r), terms) > 0]
        hits = len(matched)
        newest = max(matched, key=lambda r: r.created_at, default=None)
        out.append(Candidate(
            slug=f"auto-theme-{term.replace(' ', '-')}", type="theme_volume_surge",
            metric=f"{label} share of negative reviews", delta=delta, z=z, window=f"{win.recent}d",
            description=f"{label}: {statistics.mean(recent):.0f}% of recent negatives vs "
                        f"{statistics.mean(baseline):.0f}% baseline (z={z}).{win.note}"
                        + (f" Example: “{_example(newest.text)}”" if newest is not None else ""),
            severity=_severity(z),
            support=hits,
        ))

    # POST_TERMS are Lumo-demo specific; skip them for a real configured product.
    for term, label in ([] if extra else POST_TERMS):
        terms = terms_of(term)
        series = _share_series(posts, lambda p: p.text_snippet, lambda p: p.created_at.date(),
                               terms, start, as_of, negatives_only=False)
        baseline, recent = _split_by_date(series, as_of, win.recent)
        if len(baseline) < 2 or not recent:
            continue
        z, delta = _zscore(recent, baseline)
        if z < SEV3_Z:
            continue
        out.append(Candidate(
            slug=f"auto-post-{term.replace(' ', '-')}", type="theme_volume_surge",
            metric=f"{label} on Reddit", delta=delta, z=z, window=f"{win.recent}d",
            description=f"{label}: community chatter up (z={z}); low separation from baseline variance.",
            severity=_severity(z),
        ))
    return out


def detect_issue_velocity(session: Session, as_of: datetime | None = None,
                          win: Windows | None = None, product: str | None = None) -> list[Candidate]:
    as_of = as_of or reference_now(session, product)
    win = win or Windows()
    start = as_of - timedelta(days=win.baseline + win.recent)
    stmt = select(Issue).where(Issue.created_at >= start)
    if product:
        stmt = stmt.where(Issue.product == product)
    # Issues a CI bot files (Brave's "Test failure: … Bad news." runs, labelled
    # bot/…) are build noise, not anyone's feedback.
    issues = [i for i in session.scalars(stmt).all() if not _bot_filed(i)]
    out: list[Candidate] = []
    from echolens.config import settings
    from echolens.textkit import issue_boilerplate, issue_text
    # Template headings and checklists are in every issue, so they would always
    # be the "top theme". Mine and match on each issue's own words only.
    boilerplate = issue_boilerplate([i.body_snippet or "" for i in issues])
    texts = {i.id: issue_text(i.title, i.body_snippet, boilerplate) for i in issues}
    # ISSUE_TERMS are Lumo-demo specific; a real product uses its own themes.
    issue_terms = ([(t, f"'{t}' issue reports") for t in settings.extra_theme_terms]
                   if settings.extra_theme_terms
                   else [(term, f"'{term}' issue reports") for term, _ in _derived_terms(
                       list(texts.values()), k=3, product=_own_words(session, product))])
    for term, label in issue_terms:
        terms = terms_of(term)
        # Every word of the topic, not any: "open database" counted every issue
        # that said "open" (39 a week on KeePassXC, really a handful).
        # The topic was mined as a phrase, so it is counted as one.
        hits = [i for i in issues if _says(texts[i.id], terms)]
        series = _daily_counts(hits, lambda i: i.created_at.date(), start, as_of)
        baseline, recent = series[:-win.recent], series[-win.recent:]
        z, delta = _zscore(recent, baseline)
        recent_count = sum(recent)
        if recent_count < 2:
            continue
        # A SURGE has to be a RISE. This detector had no threshold at all —
        # unlike every other one here — so a falling issue rate (measured z of
        # -0.90) was published as an "issue_velocity_surge", and
        # _severity_priority ranks on abs(z), so it then competed for the daily
        # investigation budget.
        #
        # The bar is deliberately lower than the review detectors': issue
        # volumes are small (a repo filing 4 issues in a week is busy), and at
        # that sample size a genuine 4-in-a-week burst against a quiet baseline
        # scores only z=0.57. Requiring SEV3_Z there would discard every real
        # signal a small repo can produce. So: a positive z AND more recent
        # issues than the baseline rate would predict.
        baseline_rate = (sum(baseline) / len(baseline)) if baseline else 0.0
        expected = baseline_rate * len(recent)
        if z <= 0 or recent_count <= expected:
            continue
        # The usual rate and one real title, so the row can say "9 new issues
        # this week, about 2 in a normal week, e.g. …" instead of "7d window".
        cutoff = as_of - timedelta(days=win.recent)
        newest = max((i for i in hits if _aware(i.created_at) > cutoff),
                     key=lambda i: i.created_at, default=None)
        weekly = baseline_rate * 7
        out.append(Candidate(
            slug=f"auto-issues-{term.split()[0]}", type="issue_velocity_surge",
            metric=f"{label} per week", delta=delta, z=z, window=f"{RECENT_DAYS}d",
            description=f"{label}: {recent_count:.0f} new issues this week (z={z}); "
                        f"same window and theme as the review signal. Usual: ~{weekly:.0f} a week."
                        + (f" Example: “{_example_about(newest.title, texts[newest.id], terms)}”"
                           if newest is not None else ""),
            # The measured z, not max(z, SEV2_Z). Forcing SEV2 made every
            # surviving candidate look at least moderately severe, and scan()'s
            # noise gate exempts SEV1/SEV2 from the z check — so the floor
            # laundered a weak signal into one that bypassed the gate.
            severity=_severity(z),
        ))
    return out


def _own_words(session: Session, product: str | None) -> str:
    """The product's own names: display name, repo and package. A topic made
    only of these says nothing ("bitwarden", "bitwarden android" were
    Bitwarden's two spikes, hiding a real autofill crash)."""
    if not product:
        return ""
    from echolens.db.models import Product
    row = session.scalars(select(Product).where(Product.name == product)).first()
    parts = [product]
    if row is not None:
        parts += [(row.github_repo or "").replace("/", " "),
                  (row.package_name or "").replace(".", " ").replace("com ", " ")]
    return " ".join(parts)


def _example(text: str | None, cap: int = 110) -> str:
    """One real line people wrote, short enough for a list row."""
    t = " ".join((text or "").split()).replace("“", "\"").replace("”", "\"")
    return t if len(t) <= cap else t[: cap - 1].rstrip() + "…"


def _example_about(title: str | None, text: str, terms: list[str]) -> str:
    """The title when it names the topic, else the sentence that does. A title
    like "Can not install 2.8.0" under "system tray" read as a wrong example."""
    if _says(title, terms):
        return _example(title)
    for sentence in re.split(r"(?<=[.!?])\s+|\n", text or ""):
        if _says(sentence, terms):
            return _example(sentence)
    return _example(title)


def _says(text: str | None, terms: list[str]) -> bool:
    """The topic's words, together and in order, as whole words: "open
    database" no longer matches "opens" next to "database" three lines down."""
    flat = f" {re.sub(r'[^a-z0-9]+', ' ', (text or '').lower())} "
    return f" {' '.join(terms)} " in flat


def _bot_filed(issue: Issue) -> bool:
    labels = [str(l).lower() for l in (issue.labels or [])]
    return any(l == "bot" or l.startswith(("bot/", "bot:")) or "automated" in l for l in labels)


def very_low_volume(session: Session, as_of: datetime, win: Windows,
                    product: str | None = None) -> bool:
    """Under VERY_LOW_PER_WEEK reviews a week across the widened windows."""
    if not win.low_volume:
        return False
    span = win.baseline + win.recent
    stmt = select(func.count(Review.id)).where(
        Review.created_at > as_of - timedelta(days=span), Review.created_at <= as_of)
    if product:
        stmt = stmt.where(Review.product == product)
    n = session.scalar(stmt) or 0
    return n / (span / 7) < VERY_LOW_PER_WEEK


def _is_complaint(r: Review) -> bool:
    from echolens.intent import BUG, UX_CONFUSION, classify
    text = analysis_text(r)
    return (r.rating or 5) <= 2 or classify(text, r.rating) in (BUG, UX_CONFUSION)


def detect_low_volume_watch(session: Session, as_of: datetime | None = None,
                            product: str | None = None,
                            skip_terms: set[str] | None = None) -> list[Candidate]:
    """A theme named by >= WATCH_MIN_REVIEWS distinct complaint reviews in the
    last WATCH_DAYS. Counting, not a z-score: at this volume there is no
    baseline to deviate from, so it says how many people said it — and that it
    is a watch."""
    from echolens.investigator.guards import normalise_quote
    from echolens.textkit import top_themes, tokenize

    as_of = as_of or reference_now(session, product)
    start = as_of - timedelta(days=WATCH_DAYS)
    stmt = select(Review).where(Review.created_at > start, Review.created_at <= as_of)
    if product:
        stmt = stmt.where(Review.product == product)
    complaints = [r for r in session.scalars(stmt).all() if _is_complaint(r)]
    # One person pasting the same words twice is one voice.
    distinct: dict[str, Review] = {}
    for r in complaints:
        key = normalise_quote(analysis_text(r))
        if key:
            distinct.setdefault(key, r)
    texts = {k: analysis_text(r) for k, r in distinct.items()}
    if len(texts) < WATCH_MIN_REVIEWS:
        return []

    from echolens.config import settings
    themes = (list(settings.extra_theme_terms) if settings.extra_theme_terms
              else [t["label"] for t in top_themes(list(texts.values()), k=8)])
    out: list[Candidate] = []
    claimed: set[str] = set()
    for term in themes:
        words = set(tokenize(term))
        if not words or words & claimed or term in (skip_terms or set()):
            continue
        terms = terms_of(term)
        named = sum(1 for t in texts.values() if match_score(t, terms) > 0)
        if named < WATCH_MIN_REVIEWS:
            continue
        claimed |= words
        out.append(Candidate(
            slug=f"auto-watch-{term.replace(' ', '-')}", type="low_volume_watch",
            metric=f"'{term}' complaints (low-volume watch)", delta=0.0, z=0.0,
            window=f"{WATCH_DAYS}d",
            description=(f"Low-volume watch: {named} distinct reviews mention '{term}' in the last "
                         f"{WATCH_DAYS} days. This product has fewer than {VERY_LOW_PER_WEEK} "
                         "reviews a week, too few for a statistical baseline — this is a watch, "
                         "not a measured spike."),
            severity="SEV3", support=named,
        ))
    return out


# v8.0 noise gate: a signal below this z never becomes a case at all.
MIN_CASE_Z = SEV3_Z          # detector-level filter, not a display filter
# Settings → Sensitivity: an admin may raise the bar a spike must clear, stored
# as "detector_min_z" with the other limits. Never below MIN_CASE_Z (the
# detectors don't produce weaker signals) and never above SEV1_Z.
SENSITIVITY_KEY = "detector_min_z"
MAX_CASE_Z = SEV1_Z


def min_case_z(session: Session, product_id: int | None) -> float:
    """The strength a spike must reach for this product (default MIN_CASE_Z)."""
    from echolens.orchestrator.queue import effective_limits
    try:
        value = float(effective_limits(session, product_id).get(SENSITIVITY_KEY, MIN_CASE_Z))
    except (TypeError, ValueError):
        return MIN_CASE_Z
    return min(MAX_CASE_Z, max(MIN_CASE_Z, value))
MERGE_WINDOW_DAYS = 7        # same metric within N days → same anomaly, not a new one


_SURGE_PREFIXES = ("auto-theme-", "auto-post-")


def fold_merged_themes(candidates: list[Candidate],
                       merges: list[tuple[set[str], str]]) -> list[Candidate]:
    """Re-key theme surges for merged-away themes onto their target theme.

    `merges` is overrides.merge_targets: (words of theme A, core slug of B). A
    theme_volume_surge whose words all belong to A — the same containment rule
    mute uses — and not to B becomes B's surge, keeping its source prefix
    (auto-theme- / auto-post-). Surges that land on one slug fold into ONE
    candidate carrying the strongest z, so scan() upserts B's signal instead
    of raising A's. Every other candidate passes through untouched.
    """
    from echolens.themes.overrides import slug_words

    # Slot per output position; a re-keyed surge joins its target's slot.
    groups: dict[str, dict] = {}
    out: list[Candidate | str] = []
    for c in candidates:
        prefix = next((p for p in _SURGE_PREFIXES if c.slug.startswith(p)), None)
        if c.type != "theme_volume_surge" or prefix is None:
            out.append(c)
            continue
        words = slug_words(c.slug)
        target = next((core for src, core in merges
                       if words and words <= src and not words <= slug_words(core)), None)
        key = f"{prefix}{target}" if target else c.slug
        g = groups.get(key)
        if g is None:
            g = groups[key] = {"native": None, "merged": [], "terms": []}
            out.append(key)
        if target:
            g["merged"].append(c)
            g["terms"].append(c.slug[len(prefix):].replace("-", " "))
        else:
            g["native"] = c

    def build(key: str) -> Candidate:
        g = groups[key]
        if not g["merged"]:
            return g["native"]
        everyone = ([g["native"]] if g["native"] else []) + g["merged"]
        best = max(everyone, key=lambda c: c.z)
        # The strongest measurement, under the target's own name: the signal
        # is still B's, it just counts A's surge now.
        metric = (g["native"].metric if g["native"]
                  else f"'{key.split('-', 2)[2].replace('-', ' ')}' complaints (incl. merged themes)")
        return Candidate(
            slug=key, type=best.type, metric=metric, delta=best.delta, z=best.z,
            window=best.window, severity=best.severity,
            description=(f"{best.description} Includes surges in merged theme terms: "
                         f"{', '.join(sorted(set(g['terms'])))}."))

    return [build(c) if isinstance(c, str) else c for c in out]


def scan(session: Session, as_of: datetime | None = None, persist: bool = True,
         product: str | None = None, product_id: int | None = None) -> list[AnomalyEvent]:
    """Run every detector for ONE product and UPSERT the results.

    Dedupe key is (product_id, type, metric, overlapping window): re-running a
    scan updates the open anomaly for that window instead of inserting a second
    row — so "Scan now" is safe to press repeatedly. Signals below MIN_CASE_Z are
    dropped here (noise gate), never surfaced as cases."""
    if as_of is None:
        as_of = reference_now(session, product)
    win = choose_windows(session, as_of, product)
    candidates: list[Candidate] = []
    spike = detect_volume_spike(session, as_of, win, product)
    if spike:
        candidates.append(spike)
    drop = detect_rating_drop(session, as_of, win, product)
    if drop:
        candidates.append(drop)
    candidates += detect_theme_surges(session, as_of, win, product)
    candidates += detect_issue_velocity(session, as_of, win, product)
    if very_low_volume(session, as_of, win, product):
        # A review-based z-score resting on one or two reviews is dropped; a
        # theme named by enough distinct reviews surfaces as a labelled watch.
        candidates = [c for c in candidates
                      if c.support is None or c.support >= MIN_REVIEWS_BEHIND_SIGNAL]
        surging = {c.slug[len("auto-theme-"):].replace("-", " ")
                   for c in candidates if c.slug.startswith("auto-theme-")}
        candidates += detect_low_volume_watch(session, as_of, product, skip_terms=surging)
    # Noise gate: a weak SEV3 signal (z below threshold) never becomes a case.
    #
    # `c.z >= MIN_CASE_Z`, not `abs(c.z)`. Absolute value let a strong DECLINE
    # through the gate as readily as a strong rise — and every candidate here is
    # a "something got worse" claim, so a negative z is evidence AGAINST the
    # case, not for it.
    #
    # issue_velocity_surge stays exempt because it counts real new issues
    # against a small baseline where a z-score cannot reach the threshold (4
    # issues in a week off a quiet repo scores 0.57). It is exempted BY TYPE
    # now: it used to buy the exemption by forcing severity=SEV2 on every
    # candidate, which also misreported how bad the signal was.
    # low_volume_watch carries no z-score at all; its own bar (>= 3 distinct
    # reviews in 14 days) already gated it.
    # One slug scheme: whenever an event belongs to a product it carries the
    # product-prefixed slug. A scan that was not told the product id (the CLI)
    # resolves it, otherwise it wrote unprefixed slugs next to the UI's `p1-...`
    # ones and the same anomaly was stored twice.
    product_id = _resolve_product_id(session, product, product_id)
    # At the default bar the gate is exactly as before. A raised bar (Settings →
    # Sensitivity) applies to the z-score alone, so a SEV2 below it drops too.
    bar = min_case_z(session, product_id)
    candidates = [c for c in candidates
                  if c.type in ("issue_velocity_surge", "low_volume_watch")
                  or (c.z >= bar if bar > MIN_CASE_Z
                      else (c.severity in ("SEV1", "SEV2") or c.z >= MIN_CASE_Z))]
    window_start = as_of - timedelta(days=win.recent)
    # A theme someone muted in Cases raises no NEW signals. Only theme-shaped
    # detectors are filtered: muting a complaint must never silence the
    # product-wide 1-star spike or rating drop.
    if product_id is not None:
        from echolens.themes.overrides import is_muted_slug, merge_targets, muted_word_sets
        muted = muted_word_sets(session, product_id)

        def unmuted(cands: list[Candidate]) -> list[Candidate]:
            return [c for c in cands
                    if c.type not in ("theme_volume_surge", "issue_velocity_surge",
                                      "low_volume_watch")
                    # A watch is muted like the theme it watches.
                    or not is_muted_slug(c.slug.replace("auto-watch-", "auto-theme-", 1), muted)]

        if muted:
            candidates = unmuted(candidates)
        # A theme merged into another in Cases raises no signal of its own: its
        # surge counts toward the target's. Checked against mute again after,
        # so a theme merged INTO a muted one stays silent (as in the list).
        merges = merge_targets(session, product_id)
        if merges:
            candidates = fold_merged_themes(candidates, merges)
            if muted:
                candidates = unmuted(candidates)

    events: list[AnomalyEvent] = []
    for c in candidates:
        slug = f"p{product_id}-{c.slug}" if product_id else c.slug
        # Dedupe key: the product-scoped slug identifies (product, detector, metric);
        # re-scanning the same window UPSERTS it instead of inserting a duplicate.
        prior = session.scalars(select(AnomalyEvent).where(AnomalyEvent.slug == slug)).first()
        if prior is not None:
            fresh = prior.window_end is None or (
                window_start - _aware(prior.window_end)) <= timedelta(days=MERGE_WINDOW_DAYS)
            new_start = (prior.window_start or window_start) if fresh else window_start
            if persist:
                prior.z, prior.delta = c.z, c.delta
                # An incident note (see detector/incidents.py) outlives the rewrite.
                from echolens.detector.incidents import preserve_note
                prior.description = preserve_note(prior.description, c.description)
                prior.window = c.window
                prior.window_start = new_start
                prior.window_end = as_of
                _merge_legacy(session, product_id, c.slug, prior)
                events.append(prior)
            else:
                # Preview: report the would-be state WITHOUT touching the
                # persistent row (mutating `prior` dirtied the session, so a
                # later flush/commit wrote a "preview" to the DB).
                events.append(AnomalyEvent(
                    id=prior.id, slug=prior.slug, type=prior.type, metric=prior.metric,
                    delta=c.delta, z=c.z, window=c.window, description=c.description,
                    status=prior.status, product_id=prior.product_id,
                    window_start=new_start, window_end=as_of,
                    merged_into_id=prior.merged_into_id, created_at=prior.created_at))
            continue
        ev = AnomalyEvent(
            slug=slug, type=c.type, metric=c.metric, delta=c.delta, z=c.z,
            window=c.window, description=c.description, status="pending",
            product_id=product_id, window_start=window_start, window_end=as_of,
        )
        if persist:
            session.add(ev)
            session.flush()
            _merge_legacy(session, product_id, c.slug, ev)
        events.append(ev)
    if persist and product_id is not None:
        _retire_untouched_issue_spikes(session, product_id, {e.slug for e in events})
    if persist:
        session.flush()
    return events


def _retire_untouched_issue_spikes(session: Session, product_id: int, kept: set[str]) -> None:
    """Close issue-topic spikes this scan no longer finds, if nobody has
    touched them. Before issue templates were stripped, "brief summary" and
    "searched existing" were spikes on every templated repo, and an upsert-only
    scan left them pending for good. A spike someone triaged, investigated or
    merged keeps its status; only an unopened, no-longer-true one goes."""
    from echolens.db.models import Investigation, QueuedInvestigation, TriageDecision
    stale = session.scalars(select(AnomalyEvent).where(
        AnomalyEvent.product_id == product_id,
        # Topic spikes of both kinds. A review topic made of the product's own
        # name ("bitwarden") stayed listed after the detector stopped making it.
        AnomalyEvent.type.in_(("issue_velocity_surge", "theme_volume_surge")),
        AnomalyEvent.slug.like(f"p{product_id}-auto-%"),
        AnomalyEvent.status == "pending",
        AnomalyEvent.merged_into_id.is_(None),
        AnomalyEvent.slug.not_in(kept or {""}),
    )).all()
    for ev in stale:
        opened = any(session.scalar(select(m.id).where(m.anomaly_id == ev.id).limit(1)) is not None
                     for m in (Investigation, QueuedInvestigation, TriageDecision))
        if not opened:
            ev.status = "closed"


def _resolve_product_id(session: Session, product: str | None,
                        product_id: int | None) -> int | None:
    """The product a scan's events belong to, when the caller did not say."""
    if product_id:
        return product_id
    from echolens.db.models import Product
    if product:
        return session.scalar(select(Product.id).where(Product.name == product))
    names = session.scalars(select(Review.product).where(Review.product.is_not(None)).distinct()).all()
    if len(names) == 1:
        return session.scalar(select(Product.id).where(Product.name == names[0]))
    if not names:
        ids = session.scalars(select(Product.id).limit(2)).all()
        if len(ids) == 1:
            return ids[0]
    return None


def _merge_legacy(session: Session, product_id: int | None, base_slug: str,
                  keeper: AnomalyEvent) -> None:
    """Fold a legacy UNPREFIXED row for the same product+detector into `keeper`.

    Older scans wrote `auto-...` slugs while the UI wrote `p<id>-auto-...`; both
    stayed open. A pending, not-yet-merged legacy row is marked merged (pointer
    kept, history intact) so every merged_into_id-aware list hides it."""
    if not product_id or keeper.slug == base_slug or keeper.id is None:
        return
    legacy = session.scalars(select(AnomalyEvent).where(
        AnomalyEvent.slug == base_slug,
        AnomalyEvent.status == "pending",
        AnomalyEvent.merged_into_id.is_(None),
        (AnomalyEvent.product_id == product_id) | AnomalyEvent.product_id.is_(None),
    )).first()
    if legacy is not None and legacy.id != keeper.id:
        legacy.merged_into_id = keeper.id
        legacy.status = "merged"


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
