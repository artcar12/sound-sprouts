"""Production migrations with a pre-migration snapshot (SPEC 19, Backlog doc-2).

sound-sprouts-migrate.service runs, as the service user from the release directory:

    python -m app.migrate snapshot   # ExecStartPre
    python -m app.migrate upgrade    # ExecStart

and an operator restores the snapshot after a failed migration with:

    sudo sound-sprouts-run .venv/bin/python -m app.migrate restore-snapshot

A failed upgrade leaves `pre-migrate.db.failed` beside the snapshot. While it exists both steps
refuse and fail the unit, so the next deploy (every push to main deploys) cannot replace the
good snapshot with a copy of the half-migrated database. `restore-snapshot` removes it; so does
`clear-failed`, for a failed run that changed nothing.

Why a snapshot: SQLite DDL through pysqlite is not transactional here, so a migration that fails
half way (a batch table rebuild between drop and rename) is not rolled back. `snapshot` copies
the database with `VACUUM INTO` to `pre-migrate.db` beside it, overwriting the previous one,
but only when this release has a migration to apply, so the file always holds the state just
before the last migration that ran. `restore-snapshot` writes it back through SQLite's backup
API, so the live file stays in WAL mode and Litestream sees ordinary writes.

Why `upgrade` may skip: rolling back to an older release (Backlog doc-2, manual rollback)
starts this unit from that release, whose migrations do not include the newer revision the
database is at. Alembic would fail with "Can't locate revision". Revisions are linear and every
release ships all older ones, so a revision this release does not know is ahead of it; the
upgrade is skipped and the older code runs on the newer schema, which the "compatible with the
previous release for one deploy" rule allows.
"""

import argparse
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.engine import make_url

from app.config import REPO_ROOT, get_settings

SNAPSHOT_NAME = "pre-migrate.db"
RESTORE_CMD = "sudo sound-sprouts-run .venv/bin/python -m app.migrate"


class MigrationBlocked(SystemExit):
    """A previous migration failed; nothing runs until the operator restores or clears it."""


def alembic_config(database_url: str) -> Config:
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    return cfg


def db_path(database_url: str) -> Path:
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
        raise SystemExit(f"not a SQLite file database: {database_url}")
    return Path(url.database)


def snapshot_path(database_url: str) -> Path:
    return db_path(database_url).with_name(SNAPSHOT_NAME)


def failed_marker(database_url: str) -> Path:
    """Written when an upgrade raises. While it exists no snapshot is taken and no upgrade
    runs, so the next deploy cannot overwrite the good snapshot with a half-migrated database.
    """
    return snapshot_path(database_url).with_name(SNAPSHOT_NAME + ".failed")


def refuse_if_failed(database_url: str) -> None:
    marker = failed_marker(database_url)
    if marker.exists():
        raise MigrationBlocked(
            f"a previous migration failed ({marker}: {marker.read_text().strip()}). "
            f"The snapshot is kept and nothing is migrated until an operator runs "
            f"'{RESTORE_CMD} restore-snapshot' (half-applied migration) or "
            f"'{RESTORE_CMD} clear-failed' (the failed run changed nothing); deploy runbook (Backlog doc-2), "
            "'A migration failed'."
        )


def db_revisions(path: Path) -> set[str]:
    """Revisions in alembic_version; empty for a missing or never-migrated database."""
    if not path.exists():
        return set()
    with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as conn:
        exists = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='alembic_version'"
        ).fetchone()
        if not exists:
            return set()
        return {row[0] for row in conn.execute("SELECT version_num FROM alembic_version")}


def plan(database_url: str) -> str:
    """'ahead' (unknown revision: skip), 'current' (at head) or 'pending'."""
    script = ScriptDirectory.from_config(alembic_config(database_url))
    revisions = db_revisions(db_path(database_url))
    known = {rev.revision for rev in script.walk_revisions()}
    if revisions - known:
        return "ahead"
    if revisions and revisions == set(script.get_heads()):
        return "current"
    return "pending"


def take_snapshot(database_url: str) -> Path | None:
    refuse_if_failed(database_url)
    path = db_path(database_url)
    if not path.exists() or plan(database_url) != "pending":
        return None
    target = snapshot_path(database_url)
    partial = target.with_name(target.name + ".part")
    partial.unlink(missing_ok=True)
    with closing(sqlite3.connect(path)) as conn:
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("VACUUM INTO ?", (str(partial),))
    partial.replace(target)
    return target


def upgrade(database_url: str) -> str:
    refuse_if_failed(database_url)
    state = plan(database_url)
    if state == "pending":
        try:
            command.upgrade(alembic_config(database_url), "head")
        except BaseException as exc:
            revs = ", ".join(sorted(db_revisions(db_path(database_url)))) or "none"
            stamp = datetime.now(UTC).isoformat(timespec="seconds")
            failed_marker(database_url).write_text(
                f"{stamp} upgrade from {revs} failed: {type(exc).__name__}: {exc}\n"
            )
            raise
    return state


def clear_failed(database_url: str) -> bool:
    """For a failed run that changed nothing (it failed before its first statement)."""
    marker = failed_marker(database_url)
    existed = marker.exists()
    marker.unlink(missing_ok=True)
    return existed


def restore_snapshot(database_url: str) -> Path:
    source = snapshot_path(database_url)
    if not source.exists():
        raise SystemExit(f"no snapshot at {source}")
    with (
        closing(sqlite3.connect(f"file:{source}?mode=ro", uri=True)) as src,
        closing(sqlite3.connect(db_path(database_url))) as dest,
    ):
        if src.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise SystemExit(f"{source} fails integrity_check; not restoring it")
        dest.execute("PRAGMA busy_timeout=5000")
        src.backup(dest)
    failed_marker(database_url).unlink(missing_ok=True)
    return source


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Migrations with a pre-migration snapshot.")
    parser.add_argument(
        "action", choices=["snapshot", "upgrade", "restore-snapshot", "clear-failed"]
    )
    args = parser.parse_args(argv)
    url = get_settings().database_url
    if args.action == "snapshot":
        taken = take_snapshot(url)
        print(f"snapshot: {taken}" if taken else "snapshot: no migration to apply, none taken")
    elif args.action == "upgrade":
        state = upgrade(url)
        if state == "ahead":
            revs = ", ".join(sorted(db_revisions(db_path(url))))
            print(
                f"database is at {revs}, which this release does not know (a newer release's "
                "schema); skipping the migration"
            )
        elif state == "current":
            print("database is at head; nothing to migrate")
        else:
            print("migrated to head")
    elif args.action == "clear-failed":
        cleared = clear_failed(url)
        print("failure marker cleared" if cleared else "no failure marker; nothing to clear")
    else:
        source = restore_snapshot(url)
        revs = ", ".join(sorted(db_revisions(db_path(url)))) or "none"
        print(f"restored {source} into {db_path(url)}; database revision now {revs}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
