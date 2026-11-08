"""Alembic environment. Target metadata is every SQLModel table in app.models.

The URL is `sqlalchemy.url` when a caller set it (tests), else DATABASE_URL from Settings.
SQLite needs batch mode for ALTERs, so it is on for every migration.

Foreign keys are off for the run on SQLite (SPEC 19). `make_engine` turns them on for every
connection, which the app needs, but batch mode rebuilds a table for many changes (an added
column whose default is a SQL expression, an added foreign key, any dropped column): it creates
`_alembic_tmp_<table>`, copies the rows, runs `DROP TABLE <table>` and renames the copy. With
foreign keys on, that DROP deletes every row first and fires each ON DELETE CASCADE and SET NULL
pointing at the table, so rebuilding `child` would empty sessions, attempts, goals and the rest,
and the migration would still succeed. So `_run` turns them off on the connection before
alembic's transaction begins (the pragma does nothing inside a transaction, so this is checked),
and before the transaction commits runs `PRAGMA foreign_key_check` over the whole database and
raises on any row. A raise fails the migration, and the deploy restores the pre-migrate snapshot
(app/migrate.py). Offline (`--sql`) output gets neither; nothing here uses it.
"""

from alembic import context
from sqlmodel import SQLModel

import app.models  # noqa: F401  (registers the tables)
from app.config import get_settings
from app.db import make_engine

config = context.config
target_metadata = SQLModel.metadata


def _url() -> str:
    return config.get_main_option("sqlalchemy.url") or get_settings().database_url


def run_migrations_offline() -> None:
    context.configure(
        url=_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connection = config.attributes.get("connection")
    if connection is not None:
        _run(connection)
        return
    engine = make_engine(_url())
    with engine.connect() as conn:
        _run(conn)
    engine.dispose()


def _set_foreign_keys(connection, on: bool) -> None:
    """Set SQLite's foreign_keys pragma outside any transaction. Turning them off is checked,
    since the run is unsafe without it; turning them back on afterwards is best effort (the
    app's own connections turn them on as they open)."""
    started = not connection.in_transaction()
    connection.exec_driver_sql(f"PRAGMA foreign_keys={'ON' if on else 'OFF'}")
    now = bool(connection.exec_driver_sql("PRAGMA foreign_keys").scalar())
    if started:
        connection.commit()  # end the transaction SQLAlchemy began, so alembic starts its own
    if not on and now:
        raise RuntimeError(
            "could not turn SQLite foreign keys off for the migration "
            "(a transaction was already open on the connection); nothing was migrated"
        )


def _check_foreign_keys(connection) -> None:
    """Fail the migration if any reference is broken (SPEC 19)."""
    rows = connection.exec_driver_sql("PRAGMA foreign_key_check").all()
    if rows:
        found = sorted({f"{row[0]} -> {row[2]}" for row in rows})
        raise RuntimeError(
            f"PRAGMA foreign_key_check found {len(rows)} broken reference(s) after the "
            f"migration ({', '.join(found)}); the migration fails so the pre-migrate snapshot "
            "is restored"
        )


def _run(connection) -> None:
    sqlite = connection.dialect.name == "sqlite"
    if sqlite:
        _set_foreign_keys(connection, on=False)
    try:
        context.configure(
            connection=connection, target_metadata=target_metadata, render_as_batch=True
        )
        with context.begin_transaction():
            context.run_migrations()
            if sqlite:
                _check_foreign_keys(connection)
    finally:
        if sqlite:
            _set_foreign_keys(connection, on=True)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
