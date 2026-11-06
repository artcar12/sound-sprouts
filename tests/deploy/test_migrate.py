"""app.migrate, which sound-sprouts-migrate.service runs (TASK-8 review findings 1 and 2):
a VACUUM INTO snapshot before a pending migration, restore from it, and skipping the upgrade
when the database is at a revision this release does not know (manual rollback)."""

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from alembic import command
from alembic.script import ScriptDirectory

from app import migrate

FAKE_NEWER = "ffffffffffff"


@pytest.fixture
def url(tmp_path: Path) -> str:
    return f"sqlite:///{tmp_path / 'sound-sprouts.db'}"


def heads(url: str) -> set[str]:
    return set(ScriptDirectory.from_config(migrate.alembic_config(url)).get_heads())


def previous_revision(url: str) -> str:
    script = ScriptDirectory.from_config(migrate.alembic_config(url))
    (head,) = script.get_heads()
    down = script.get_revision(head).down_revision
    assert isinstance(down, str)
    return down


def sql(path: Path, query: str, *args: object) -> list[tuple]:
    with closing(sqlite3.connect(path)) as conn:
        rows = conn.execute(query, args).fetchall()
        conn.commit()
        return rows


def upgraded_to(url: str, revision: str) -> Path:
    command.upgrade(migrate.alembic_config(url), revision)
    path = migrate.db_path(url)
    sql(path, "PRAGMA journal_mode=WAL")  # as the app leaves it
    return path


def test_fresh_database_is_created_without_snapshot(url: str) -> None:
    assert migrate.take_snapshot(url) is None
    assert migrate.upgrade(url) == "pending"
    assert migrate.db_revisions(migrate.db_path(url)) == heads(url)
    assert not migrate.snapshot_path(url).exists()


def test_pending_migration_snapshots_first_then_upgrades(url: str) -> None:
    before = previous_revision(url)
    path = upgraded_to(url, before)
    sql(path, "INSERT INTO household (name, settings) VALUES ('Test household', '{}')")
    old = migrate.snapshot_path(url)
    old.write_text("an older snapshot")  # overwritten, not kept

    snap = migrate.take_snapshot(url)
    assert snap == path.with_name("pre-migrate.db")
    assert migrate.upgrade(url) == "pending"

    assert migrate.db_revisions(snap) == {before}
    assert sql(snap, "SELECT name FROM household") == [("Test household",)]
    assert sql(snap, "PRAGMA integrity_check") == [("ok",)]
    assert migrate.db_revisions(path) == heads(url)
    assert not snap.with_name("pre-migrate.db.part").exists()


def test_database_at_head_is_left_alone_and_keeps_the_last_snapshot(url: str) -> None:
    upgraded_to(url, "head")
    snap = migrate.snapshot_path(url)
    snap.write_text("snapshot from the last real migration")
    assert migrate.take_snapshot(url) is None
    assert migrate.upgrade(url) == "current"
    assert snap.read_text() == "snapshot from the last real migration"


def test_database_ahead_of_the_release_is_not_migrated(url: str) -> None:
    # Manual rollback to an older release: the DB is at a revision only a newer release knows.
    path = upgraded_to(url, "head")
    sql(path, "UPDATE alembic_version SET version_num = ?", FAKE_NEWER)
    assert migrate.plan(url) == "ahead"
    assert migrate.take_snapshot(url) is None
    assert migrate.upgrade(url) == "ahead"
    assert migrate.db_revisions(path) == {FAKE_NEWER}
    assert not migrate.snapshot_path(url).exists()


def test_main_reports_the_skip(url: str, monkeypatch, capsys) -> None:
    path = upgraded_to(url, "head")
    sql(path, "UPDATE alembic_version SET version_num = ?", FAKE_NEWER)
    monkeypatch.setenv("DATABASE_URL", url)
    migrate.get_settings.cache_clear()
    try:
        assert migrate.main(["upgrade"]) == 0
    finally:
        migrate.get_settings.cache_clear()
    out = capsys.readouterr().out
    assert FAKE_NEWER in out and "skipping the migration" in out


def test_restore_snapshot_undoes_a_half_applied_migration(url: str) -> None:
    before = previous_revision(url)
    path = upgraded_to(url, before)
    sql(path, "INSERT INTO household (name, settings) VALUES ('Test household', '{}')")
    migrate.take_snapshot(url)
    # A migration that dropped a table and failed before recording its revision.
    sql(path, "PRAGMA foreign_keys=OFF")
    sql(path, "DROP TABLE household")

    migrate.restore_snapshot(url)

    assert sql(path, "SELECT name FROM household") == [("Test household",)]
    assert migrate.db_revisions(path) == {before}
    assert sql(path, "PRAGMA journal_mode") == [("wal",)]  # Litestream needs WAL
    assert sql(path, "PRAGMA integrity_check") == [("ok",)]


def test_restore_without_snapshot_fails(url: str) -> None:
    upgraded_to(url, "head")
    with pytest.raises(SystemExit, match="no snapshot"):
        migrate.restore_snapshot(url)


def test_restore_refuses_a_corrupt_snapshot(url: str) -> None:
    path = upgraded_to(url, "head")
    migrate.snapshot_path(url).write_bytes(b"SQLite format 3\x00" + b"\xff" * 200)
    with pytest.raises((SystemExit, sqlite3.DatabaseError)):
        migrate.restore_snapshot(url)
    assert migrate.db_revisions(path) == heads(url)


# Review finding 8: a failed migration must block the next snapshot, or the next deploy
# (every push to main deploys) replaces the good snapshot with the half-migrated database.


def half_applied_failure(path: Path):
    def upgrade(_cfg, _rev) -> None:
        sql(path, "PRAGMA foreign_keys=OFF")
        sql(path, "DROP TABLE household")  # alembic_version stays at the old revision
        raise RuntimeError("batch rebuild failed")

    return upgrade


def failed_half_way(url: str, monkeypatch) -> Path:
    path = upgraded_to(url, previous_revision(url))
    sql(path, "INSERT INTO household (name, settings) VALUES ('Test household', '{}')")
    assert migrate.take_snapshot(url) is not None
    with monkeypatch.context() as m:
        m.setattr(migrate.command, "upgrade", half_applied_failure(path))
        with pytest.raises(RuntimeError, match="batch rebuild failed"):
            migrate.upgrade(url)
    return path


def test_failed_migration_then_another_deploy_keeps_the_snapshot(url: str, monkeypatch) -> None:
    path = failed_half_way(url, monkeypatch)
    marker = migrate.failed_marker(url)
    assert marker == path.with_name("pre-migrate.db.failed")
    assert "batch rebuild failed" in marker.read_text()
    assert migrate.plan(url) == "pending"  # why the marker is needed

    # The next deploy: ExecStartPre refuses (failing the unit), naming the way out.
    with pytest.raises(migrate.MigrationBlocked, match="restore-snapshot"):
        migrate.take_snapshot(url)
    with pytest.raises(migrate.MigrationBlocked, match="clear-failed"):
        migrate.upgrade(url)
    snap = migrate.snapshot_path(url)
    assert sql(snap, "SELECT name FROM household") == [("Test household",)]

    # Restoring clears the marker; the following deploy migrates normally.
    migrate.restore_snapshot(url)
    assert not marker.exists()
    assert sql(path, "SELECT name FROM household") == [("Test household",)]
    assert migrate.take_snapshot(url) == snap
    assert migrate.upgrade(url) == "pending"
    assert migrate.db_revisions(path) == heads(url)


def test_clear_failed_unblocks_when_the_failure_changed_nothing(url: str, monkeypatch) -> None:
    upgraded_to(url, previous_revision(url))
    migrate.take_snapshot(url)

    def fails_at_once(_cfg, _rev) -> None:
        raise RuntimeError("connection refused")

    monkeypatch.setattr(migrate.command, "upgrade", fails_at_once)
    with pytest.raises(RuntimeError):
        migrate.upgrade(url)
    monkeypatch.undo()
    assert migrate.clear_failed(url) is True
    assert migrate.clear_failed(url) is False
    assert migrate.take_snapshot(url) is not None
    assert migrate.upgrade(url) == "pending"


def test_main_fails_the_unit_while_blocked(url: str, monkeypatch, capsys) -> None:
    failed_half_way(url, monkeypatch)
    monkeypatch.setenv("DATABASE_URL", url)
    migrate.get_settings.cache_clear()
    try:
        with pytest.raises(SystemExit) as excinfo:
            migrate.main(["snapshot"])
        assert excinfo.value.code != 0  # a message, so the exit status is 1
        assert migrate.main(["clear-failed"]) == 0
        assert "failure marker cleared" in capsys.readouterr().out
    finally:
        migrate.get_settings.cache_clear()
