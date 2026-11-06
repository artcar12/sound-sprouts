"""Database engine and per-request sessions (SQLite via SQLModel/SQLAlchemy, SPEC.md 2 and 6)."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import Engine, event
from sqlmodel import Session, create_engine


def make_engine(database_url: str) -> Engine:
    """An engine with foreign keys enforced (SQLite leaves them off unless asked).

    File databases run in WAL mode, which Litestream needs to replicate (SPEC 19). Its
    checkpoints take a brief write lock, so writers wait up to 5 s rather than failing with
    "database is locked"; synchronous=NORMAL is the usual pairing with WAL (durable across
    app crashes, the last commits can be lost only on power loss, and Litestream ships them
    within a second anyway).
    """
    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    engine = create_engine(database_url, connect_args=connect_args)
    if engine.dialect.name == "sqlite":

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record) -> None:  # pragma: no cover - trivial
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            # journal_mode is stored in the file; on an in-memory database it stays "memory".
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.close()

    return engine


def get_db(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


DbDep = Annotated[Session, Depends(get_db)]


def utcnow() -> datetime:
    return datetime.now(UTC)


class Clock:
    """The current time. A dependency so tests can move it (age bands, session times)."""

    def now(self) -> datetime:
        return utcnow()


def get_clock(request: Request) -> Clock:
    return request.app.state.clock


ClockDep = Annotated[Clock, Depends(get_clock)]
