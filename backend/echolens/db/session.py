from __future__ import annotations

import threading
from contextlib import contextmanager
from typing import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import Session, sessionmaker

from echolens.config import settings
from echolens.db.models import Base

_engine = None
_SessionLocal: sessionmaker | None = None
_engine_lock = threading.Lock()


def _configure_sqlite(dbapi_conn, _connection_record) -> None:
    """Enable WAL mode and a busy timeout on SQLite so concurrent background
    threads don't immediately hit 'database is locked' against API requests."""
    cur = dbapi_conn.cursor()
    try:
        cur.execute("PRAGMA busy_timeout=5000")
        cur.execute("PRAGMA foreign_keys=ON")
        mode = cur.execute("PRAGMA journal_mode").fetchone()
        if mode and str(mode[0]).lower() not in ("memory", "wal"):
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
    except Exception:
        pass
    finally:
        cur.close()

# Additive columns introduced after the first schema was created. create_all()
# makes new *tables* but never ALTERs existing ones, so we add these by hand.
# Nullable-only, so it is safe and idempotent on a populated dev database.
_ADDITIVE_COLUMNS: list[tuple[str, str, str]] = [
    ("fix_watches", "fixed_in_version", "VARCHAR"),
    ("fix_watches", "release_seen_at", "TIMESTAMP"),
    ("fix_watches", "shipped_at", "TIMESTAMP"),
    ("fix_watches", "shipped_note", "TEXT"),
    ("review_feedback", "actual_cause", "TEXT"),
    ("llm_calls", "product_id", "INTEGER"),
    ("investigations", "reopens_investigation_id", "INTEGER"),
    ("investigations", "checkpoint_json", "JSON"),
    ("investigations", "data_notes", "JSON"),
    ("review_feedback", "user_id", "INTEGER"),
    ("review_feedback", "reason", "VARCHAR"),
    ("reviews", "product", "VARCHAR"),
    ("issues", "product", "VARCHAR"),
    ("issues", "labels", "JSON"),
    ("issues", "embedding", "JSON"),
    ("posts", "product", "VARCHAR"),
    ("posts", "embedding", "JSON"),
    ("releases", "product", "VARCHAR"),
    ("anomaly_events", "parent_case_id", "INTEGER"),
    # v8.0 product scoping
    ("anomaly_events", "product_id", "INTEGER"),
    ("anomaly_events", "window_start", "TIMESTAMP"),
    ("anomaly_events", "window_end", "TIMESTAMP"),
    ("anomaly_events", "merged_into_id", "INTEGER"),
    ("knowledge_edges", "graded_case_ids", "JSON"),
    ("investigations", "product_id", "INTEGER"),
    ("findings", "product_id", "INTEGER"),
    ("fix_watches", "product_id", "INTEGER"),
    ("collector_state", "product_id", "INTEGER"),
    ("users", "last_active_product_id", "INTEGER"),
    ("users", "session_version", "INTEGER"),
    # v9.0 portfolio
    ("investigations", "seeded_from_pattern", "JSON"),
    # daily-cap override audit
    ("investigation_queue", "override_by", "VARCHAR"),
    ("investigation_queue", "override_at", "TIMESTAMP"),
    ("investigation_queue", "override_estimate_usd", "FLOAT"),
    # budget extensions, for the case History
    ("investigations", "extensions_json", "JSON"),
    # review translation: detected language + cached English text
    ("reviews", "lang", "VARCHAR"),
    ("reviews", "text_en", "TEXT"),
]


def _with_driver(url: str) -> str:
    """Name the installed Postgres driver explicitly.

    SQLAlchemy 2.1 maps a bare ``postgresql://`` URL to psycopg 3, which is not
    installed (we ship psycopg2-binary), so a fresh build crash-looped on
    startup with ModuleNotFoundError: psycopg. A URL that already names a
    driver is left alone."""
    for bare in ("postgresql://", "postgres://"):
        if url.startswith(bare):
            return "postgresql+psycopg2://" + url[len(bare):]
    return url


def _engine_kwargs(url: str) -> dict:
    """Pool settings per backend.

    SQLite needs check_same_thread=False so the API's background investigation
    thread can share the engine.

    Postgres (the Supabase pooler, reached over the internet from Northflank):
    an idle pooled connection can be dropped silently by a NAT or the pooler.
    The next request then wrote into a dead socket and hung until the browser
    gave up — "Request timed out" on every screen, then suddenly fine once the
    kernel noticed. So: recycle connections before they go stale, ping before
    use, and let TCP keepalives plus tcp_user_timeout turn a dead socket into a
    fast error that the pool replaces, instead of a minutes-long hang."""
    if url.startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False}}
    if url.startswith("postgresql"):
        return {
            "pool_size": 5,
            "max_overflow": 5,
            "pool_pre_ping": True,
            "pool_recycle": 240,
            "pool_timeout": 20,
            "connect_args": {
                "connect_timeout": 10,
                "keepalives": 1,
                "keepalives_idle": 30,
                "keepalives_interval": 10,
                "keepalives_count": 3,
                "tcp_user_timeout": 20_000,  # ms; bounds a write into a dead socket
                "options": "-c statement_timeout=15000",
            },
        }
    return {}


def get_engine(db_url: str | None = None):
    global _engine, _SessionLocal
    if _engine is None or db_url is not None:
        with _engine_lock:
            if _engine is None or db_url is not None:
                url = _with_driver(db_url or settings.echolens_db_url)
                eng = create_engine(url, **_engine_kwargs(url))
                if url.startswith("sqlite"):
                    event.listen(eng, "connect", _configure_sqlite)
                _engine = eng
                _SessionLocal = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def init_db(db_url: str | None = None) -> None:
    engine = get_engine(db_url)
    # Before create_all: did this database exist already? (see migrations.apply)
    existed_before = inspect(engine).has_table("users")
    Base.metadata.create_all(engine)
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    cols_by_table: dict[str, set[str]] = {}
    with engine.begin() as conn:
        for table, column, ddl_type in _ADDITIVE_COLUMNS:
            if table not in existing_tables:
                continue
            cols = cols_by_table.get(table)
            if cols is None:
                cols = {c["name"] for c in inspector.get_columns(table)}
                cols_by_table[table] = cols
            if column not in cols:
                conn.execute(text(f'ALTER TABLE {table} ADD COLUMN {column} {ddl_type}'))
                cols.add(column)
    _migrate_product_scoped_external_ids(engine)
    # v8.0: create Products from existing bindings and scope legacy rows (idempotent).
    try:
        from echolens.db.migrate import backfill_products
        with sessionmaker(bind=engine, expire_on_commit=False)() as s:
            backfill_products(s)
            s.commit()
    except Exception as err:  # never block startup on the backfill — but never hide it
        # A failed backfill leaves rows with product_id NULL, which every
        # `WHERE product_id = ?` filter then hides while they remain reachable by
        # direct id. Silently invisible data is worse than a loud failure.
        from echolens.logging import get_logger
        get_logger("db").error("product_backfill_failed", error=str(err))
    _tidy_legacy_finding_summaries(engine)
    from echolens.db.migrations import apply as apply_migrations
    apply_migrations(engine, existed_before)


def _tidy_legacy_finding_summaries(engine) -> None:
    """Strip the internal "H1 supported:" label from findings drafted before
    the 2026-10-22 text-hygiene pass. New drafts are tidied at write time; this
    fixes rows already stored. Idempotent: a tidy summary is left unchanged."""
    try:
        from echolens.db.models import Finding
        from echolens.investigator.guards import tidy_summary
        with sessionmaker(bind=engine, expire_on_commit=False)() as s:
            changed = 0
            for f in s.query(Finding).filter(Finding.summary.like("H%")).all():
                clean = tidy_summary(f.summary or "")
                if clean != f.summary:
                    f.summary = clean
                    if isinstance(f.json, dict):
                        f.json = {**f.json, "summary": clean}
                    changed += 1
            if changed:
                s.commit()
    except Exception as err:  # cosmetic; never block startup on it
        from echolens.logging import get_logger
        get_logger("db").error("finding_summary_tidy_failed", error=str(err))


_SCOPED_EXT_ID_TABLES = {
    "reviews": "uq_reviews_ext_product",
    "posts": "uq_posts_ext_product",
    "feedback_entries": "uq_feedback_entries_ext_product",
}


def _migrate_product_scoped_external_ids(engine) -> None:
    """Replace legacy global ext_id uniqueness with (ext_id, product).

    Fresh databases get the composite constraints from the ORM metadata. This
    migration preserves populated SQLite/Postgres installations created before
    that correction; create_all() cannot alter an existing constraint.
    """
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    for table_name, constraint_name in _SCOPED_EXT_ID_TABLES.items():
        if table_name not in tables:
            continue
        uniques = inspector.get_unique_constraints(table_name)
        legacy = [u for u in uniques if u.get("column_names") == ["ext_id"]]
        composite = any(u.get("column_names") == ["ext_id", "product"] for u in uniques)
        if not legacy and composite:
            continue
        if engine.dialect.name == "sqlite":
            _rebuild_sqlite_scoped_ext_id_table(engine, table_name)
            inspector = inspect(engine)
            continue
        with engine.begin() as conn:
            for unique in legacy:
                name = unique.get("name")
                if name:
                    conn.execute(text(
                        f'ALTER TABLE "{table_name}" DROP CONSTRAINT "{name}"'))
            if not composite:
                conn.execute(text(
                    f'ALTER TABLE "{table_name}" ADD CONSTRAINT "{constraint_name}" '
                    'UNIQUE (ext_id, product)'))


def _rebuild_sqlite_scoped_ext_id_table(engine, table_name: str) -> None:
    """SQLite cannot drop a UNIQUE constraint, so rebuild one corpus table."""
    table = Base.metadata.tables[table_name]
    legacy_name = f"{table_name}__global_ext_id"
    with engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        conn.commit()
        transaction = conn.begin()
        try:
            # Named indexes retain their names after ALTER TABLE RENAME and
            # would collide with the indexes SQLAlchemy creates on the new row.
            for row in conn.exec_driver_sql(f'PRAGMA index_list("{table_name}")'):
                index_name = row[1]
                if not index_name.startswith("sqlite_autoindex"):
                    conn.exec_driver_sql(f'DROP INDEX "{index_name}"')
            conn.exec_driver_sql(
                f'ALTER TABLE "{table_name}" RENAME TO "{legacy_name}"')
            table.create(conn)
            columns = ", ".join(f'"{c.name}"' for c in table.columns)
            conn.exec_driver_sql(
                f'INSERT INTO "{table_name}" ({columns}) '
                f'SELECT {columns} FROM "{legacy_name}"')
            conn.exec_driver_sql(f'DROP TABLE "{legacy_name}"')
            transaction.commit()
        except Exception:
            transaction.rollback()
            raise
        finally:
            conn.exec_driver_sql("PRAGMA foreign_keys=ON")
            conn.commit()


@contextmanager
def session_scope(db_url: str | None = None) -> Iterator[Session]:
    get_engine(db_url)
    assert _SessionLocal is not None
    session = _SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@contextmanager
def read_session(db_url: str | None = None) -> Iterator[Session]:
    """Read-only session that avoids sending an extra COMMIT round-trip."""
    get_engine(db_url)
    assert _SessionLocal is not None
    session = _SessionLocal()
    try:
        yield session
    finally:
        session.close()
