"""Isolated localhost previews. No existing data, .env files or external services."""
import argparse
import os
from pathlib import Path
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone


def demo_details(db, users, share):
    """Populate only the new scratch DB, using the normal local read models."""
    from sqlalchemy import select
    from echolens.db.models import (
        Comment, Finding, FindingDecision, HumanRule, LLMCall, Product, Review, ShareLink,
    )
    now = datetime.now(timezone.utc)
    first = db.scalar(select(Finding).where(Finding.investigation_id == 1))
    admin, reviewer, viewer = users
    # The sample has an open battery issue. Record an in-progress fix in
    # this disposable workspace without completing or confirming its watch.
    from echolens.fixwatch import mark_shipped
    battery = db.scalar(select(Finding).where(Finding.investigation_id == 2))
    mark_shipped(db, battery, now - timedelta(days=6), note="Demo release · Battery wake lock change.")
    for i, text in enumerate((
        "Separate upload completion crashes from connection timeouts.",
        "Compare battery complaints on the same OS and app version.",
        "Use a second source before attributing a failure to an OS update.",
        "Check available storage before classifying a sync retry as a network issue.",
        "Verify export fixes against the full two-week observation window.",
        "Group all video playback failures under a single issue.",
    )):
        db.add(HumanRule(product_id=1, text=text, author=users[i % 2].email,
                         status="active" if i != 5 else "retired", case_id=1 if not i else None,
                         created_at=now - timedelta(days=i + 1), updated_at=now - timedelta(hours=i+1)))
    parent = None
    for i, (who, body) in enumerate((
        (reviewer, "The gallery closes just after the upload completes. Can we separate that from the retry loop on low storage?"),
        (admin, "Yes. The release notes and the upload callback in the issue both point to background sync. Keep the storage reports separate."),
        (reviewer, "I’ll check the completion path when the gallery has already been closed."),
        (admin, "Let’s prioritize the callback fix and watch new upload complaints after release."),
    )):
        comment = Comment(investigation_id=1, product_id=1, user_id=who.id, body=body,
                          parent_id=parent if i in (1, 2) else None,
                          created_at=now-timedelta(minutes=38-i*8))
        db.add(comment)
        db.flush()
        if i == 0:
            parent = comment.id
    db.add(FindingDecision(finding_id=first.id, investigation_id=1, product_id=1, user_id=admin.id,
                           decision="fix_now", reason="Protect the gallery when the upload callback finishes.",
                           created_at=now - timedelta(minutes=10)))
    if share:
        db.add(ShareLink(finding_id=first.id, product_id=1, token=share, created_by=admin.id))
    for day in range(14):
        db.add(LLMCall(product_id=1, investigation_id=1, agent="investigator.plan",
                       model="local-sample", tokens_in=600+day*58, tokens_out=140+day*7,
                       cost=0.012+((day*7)%13)*0.004, ms=365, created_at=now-timedelta(days=day)))
    for n, name in enumerate(("Atlas Notes", "Tempo Studio")):
        db.add(Product(name=name, is_demo=True, created_at=now-timedelta(days=120)))
        for day in range(84):
            for i in range(5):
                good = (day * 3 + i) % 10 >= (1 if n == 0 else (6 if day < 20 else 3))
                db.add(Review(product=name, ext_id=f"sample-{n}-{day}-{i}", source="play_store",
                              rating=(4 + (day+i) % 2) if good else 2, version="1.8.0", lang="en",
                              text="Works beautifully offline." if good else "Export takes too long after editing.",
                              created_at=now-timedelta(days=day, minutes=i+1)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("guest", "team", "signup"))
    parser.add_argument("--port", type=int, default=8020)
    parser.add_argument("--browser-tests", action="store_true",
                        help="Allow parallel UI checks on the isolated loopback fixture")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[3]
    sys.path.insert(0, str(root / "backend"))
    # These credentials are only for newly created, disposable local users.
    password = os.environ.get("IDEA_A_PASSWORD") or secrets.token_urlsafe(24)
    share = os.environ.get("IDEA_A_SHARE") if args.mode == "team" else None
    test_link = bool(share) and args.port == 0
    work = Path(tempfile.mkdtemp(prefix="echolens-idea-a-"))
    os.chdir(work)
    for key in list(os.environ):
        if key.upper() not in {"PATH", "SYSTEMROOT", "TEMP", "TMP", "WINDIR", "LOCALAPPDATA",
                                "USERPROFILE", "LANG", "HOME", "PATHEXT", "COMSPEC"}:
            del os.environ[key]
    os.environ.update(
        ECHOLENS_ENV="dev" if args.mode == "signup" else "staging",
        ALLOW_GUEST=str(args.mode == "guest"), JWT_SECRET=secrets.token_urlsafe(48),
        ECHOLENS_DB_URL="sqlite:///" + (work / "sample.sqlite3").as_posix(),
        RUN_INVESTIGATIONS_IN_WEB="false", ALERTS_ENABLED="false",
    )
    import uvicorn
    if args.browser_tests:
        # Every browser context shares one loopback address. This process has
        # a new scratch DB, synthetic users, no connectors and no API keys.
        from echolens.api.ratelimit import limiter
        limiter.enabled = False
    from echolens.auth import create_user
    from echolens.db.session import init_db, session_scope
    from echolens.synthetic.demo_story import seed_demo
    init_db()
    if args.mode != "signup":
        with session_scope() as db:
            seed_demo(db)
            people = [create_user(db, role + "@example.test", password, role)
                      for role in ("admin", "reviewer", "viewer")]
            demo_details(db, people, share)
            if args.mode == "team":
                # Generate the pending member locally. accounts.invite writes
                # a link record only, with no mailer or delivery route.
                from echolens.accounts import invite
                create_user(db, "priya@example.test", password, "admin")
                create_user(db, "diego@example.test", password, "reviewer")
                invite(db, "hana@example.test", "viewer", people[0].id)
            if test_link:
                from echolens.accounts import issue_link
                # Read only by the owning test runner's private pipe.
                print("Recovery fixture " + issue_link(db, people[-1]), flush=True)
    config = uvicorn.Config("echolens.api.app:app", host="127.0.0.1", port=args.port,
                            access_log=False, log_level="warning")
    with config.bind_socket() as sock:
        print(f"Local synthetic {args.mode} preview on {sock.getsockname()[1]}", flush=True)
        uvicorn.Server(config).run(sockets=[sock])


if __name__ == "__main__":
    main()
