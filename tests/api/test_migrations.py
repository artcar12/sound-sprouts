"""Alembic: upgrade from an empty database works and matches the models (AC1)."""

from itertools import pairwise
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect
from sqlmodel import SQLModel

import app.models  # noqa: F401
from app.config import REPO_ROOT
from app.db import make_engine

ER_TABLES = {
    "household",
    "user",
    "membership",
    "child",
    "household_word",
    "word_recording",
    "goal",
    "target",
    "target_word",
    "session",
    "attempt",
    "level_change",
    "confusion_entry",
    "confusion_analysis",
    "intelligibility_probe",
    "probe_rating",
    "suggestion",
}


def _upgrade(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path / 'migrated.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "head")
    return url


def test_upgrade_from_empty_matches_models(tmp_path: Path) -> None:
    engine = make_engine(_upgrade(tmp_path))
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), SQLModel.metadata)
    assert diff == []
    tables = set(inspect(engine).get_table_names())
    assert tables >= ER_TABLES | {"auth_session", "media_file", "picture_upload"}


def test_literal_columns_are_varchar_with_values(tmp_path: Path) -> None:
    engine = make_engine(_upgrade(tmp_path))
    cols = {c["name"]: c for c in inspect(engine).get_columns("target")}
    assert str(cols["level"]["type"]).startswith("VARCHAR")
    assert cols["in_cluster"]["nullable"] is True
    attempt = {c["name"]: c for c in inspect(engine).get_columns("attempt")}
    uniques = inspect(engine).get_unique_constraints("attempt")
    assert any(u["column_names"] == ["client_id"] for u in uniques)
    assert "age" not in " ".join(attempt) and "flag" not in " ".join(attempt)


def test_household_word_columns_upgrade_and_downgrade_an_existing_row(tmp_path: Path) -> None:
    """TASK-15: an existing household word reads as parent-entered and live after the upgrade,
    and the downgrade drops both columns and keeps the row."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'hw.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "b31d5e7a9c40")
    engine = make_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO household_word (id, household_id, word, ipa, picture_key, categories)"
                " VALUES (5, 1, 'zib', '[[\"z\", \"ih\", \"b\"]]', '', '[]')"
            )
        )
    command.upgrade(cfg, "c4e8a1f2b7d6")
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT word, ipa_source, deleted_at FROM household_word WHERE id = 5")
        ).one()
    assert tuple(row) == ("zib", "parent", None)
    command.downgrade(cfg, "b31d5e7a9c40")
    cols = {c["name"] for c in inspect(engine).get_columns("household_word")}
    assert "ipa_source" not in cols and "deleted_at" not in cols
    with engine.connect() as conn:
        assert conn.execute(text("SELECT word FROM household_word WHERE id = 5")).scalar() == "zib"
    engine.dispose()


def test_child_auto_assist_upgrades_and_downgrades_an_existing_row(tmp_path: Path) -> None:
    """TASK-20: an existing child reads as not opted in after the upgrade; the downgrade drops
    the column and keeps the row and its settings."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'aa.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "c4e8a1f2b7d6")
    engine = make_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO child (id, household_id, name, nicknames, dob, interests,"
                " approach_id, settings, settings_source, settings_band, scheduler_state)"
                " VALUES (3, 1, 'Testy', '[]', '2022-07-01', '[]', 'traditional',"
                " '{\"reward_every\": 5}', 'custom', 'to_59', '{}')"
            )
        )
    command.upgrade(cfg, "d7a3f9e1c2b5")
    with engine.connect() as conn:
        row = conn.execute(text("SELECT name, auto_assist FROM child WHERE id = 3")).one()
    assert tuple(row) == ("Testy", 0)
    with engine.begin() as conn:
        conn.execute(text("UPDATE child SET auto_assist = 1 WHERE id = 3"))
    command.downgrade(cfg, "c4e8a1f2b7d6")
    assert "auto_assist" not in {c["name"] for c in inspect(engine).get_columns("child")}
    with engine.connect() as conn:
        row = conn.execute(text("SELECT name, settings FROM child WHERE id = 3")).one()
    assert tuple(row) == ("Testy", '{"reward_every": 5}')
    engine.dispose()


def test_user_intro_seen_upgrades_and_downgrades_an_existing_row(tmp_path: Path) -> None:
    """TASK-50: an existing login reads as not having seen the intro after the upgrade; the
    downgrade drops the column, keeps the row, its membership and session, and keeps the
    never-reused ids (AUTOINCREMENT) of a8c2e4f6b1d3."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'intro.db'}"
    cfg = _config(url)
    command.upgrade(cfg, "a8c2e4f6b1d3")
    engine = make_engine(url)
    t = f"'{SEED_TIME}'"
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text("INSERT INTO user (id, email, password_hash) VALUES (4, 'p@example.test', 'x')")
        )
        conn.execute(
            text("INSERT INTO membership (user_id, household_id, role) VALUES (4, 1, 'owner')")
        )
        conn.execute(
            text(
                "INSERT INTO auth_session (id, user_id, created_at, expires_at)"
                f" VALUES ('tok', 4, {t}, {t})"
            )
        )
    command.upgrade(cfg, "b9d4e6a2c8f1")
    with engine.connect() as conn:
        row = conn.execute(text("SELECT email, intro_seen FROM user WHERE id = 4")).one()
    assert tuple(row) == ("p@example.test", 0)
    with engine.begin() as conn:
        conn.execute(text("UPDATE user SET intro_seen = 1 WHERE id = 4"))
    command.downgrade(cfg, "a8c2e4f6b1d3")
    assert "intro_seen" not in {c["name"] for c in inspect(engine).get_columns("user")}
    with engine.connect() as conn:
        assert conn.execute(text("SELECT email FROM user WHERE id = 4")).scalar() == (
            "p@example.test"
        )
        assert conn.execute(text("SELECT count(*) FROM membership")).scalar() == 1
        assert conn.execute(text("SELECT count(*) FROM auth_session")).scalar() == 1
        sql = conn.execute(
            text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user'")
        ).scalar()
    assert "AUTOINCREMENT" in sql
    engine.dispose()


def test_record_attempts_and_audit_event_upgrade_and_downgrade_existing_rows(
    tmp_path: Path,
) -> None:
    """TASK-36: an existing child may still be recorded after the upgrade (on); the audit table
    starts empty and takes a row; the downgrade drops both and keeps the child as it was."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'audit.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "e2b6c8d4f1a3")
    engine = make_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO child (id, household_id, name, nicknames, dob, interests,"
                " approach_id, settings, settings_source, settings_band, scheduler_state,"
                " auto_assist) VALUES (3, 1, 'Testy', '[]', '2022-07-01', '[]', 'traditional',"
                " '{\"reward_every\": 5}', 'custom', 'to_59', '{}', 1)"
            )
        )
    command.upgrade(cfg, "f5a1c7e3d9b2")
    with engine.begin() as conn:
        row = conn.execute(text("SELECT name, record_attempts FROM child WHERE id = 3")).one()
        assert tuple(row) == ("Testy", 1)
        assert conn.execute(text("SELECT count(*) FROM audit_event")).scalar() == 0
        conn.execute(
            text(
                "INSERT INTO audit_event (household_id, user_id, action, target_id, created_at)"
                " VALUES (1, 1, 'export_child', 3, '2026-11-09 08:00:00')"
            )
        )
        conn.execute(text("UPDATE child SET record_attempts = 0 WHERE id = 3"))
    command.downgrade(cfg, "e2b6c8d4f1a3")
    assert "record_attempts" not in {c["name"] for c in inspect(engine).get_columns("child")}
    assert "audit_event" not in inspect(engine).get_table_names()
    with engine.connect() as conn:
        row = conn.execute(text("SELECT name, settings, auto_assist FROM child WHERE id = 3")).one()
    assert tuple(row) == ("Testy", '{"reward_every": 5}', 1)
    engine.dispose()


def test_child_kid_colors_upgrades_and_downgrades_an_existing_row(tmp_path: Path) -> None:
    """TASK-51: an existing child keeps its interest-theme colors after the upgrade (theme);
    the downgrade drops the column and keeps the row as it was."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'kc.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "b9d4e6a2c8f1")
    engine = make_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO child (id, household_id, name, nicknames, dob, interests,"
                " approach_id, settings, settings_source, settings_band, scheduler_state,"
                " auto_assist, record_attempts) VALUES (3, 1, 'Testy', '[]', '2022-07-01',"
                " '[\"trucks\"]', 'traditional', '{\"reward_every\": 5}', 'custom', 'to_59',"
                " '{}', 1, 0)"
            )
        )
    command.upgrade(cfg, "b4d9e2a7c6f1")
    with engine.begin() as conn:
        row = conn.execute(text("SELECT name, kid_colors FROM child WHERE id = 3")).one()
        assert tuple(row) == ("Testy", "theme")
        conn.execute(text("UPDATE child SET kid_colors = 'mint' WHERE id = 3"))
    command.downgrade(cfg, "b9d4e6a2c8f1")
    assert "kid_colors" not in {c["name"] for c in inspect(engine).get_columns("child")}
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT name, interests, settings, auto_assist, record_attempts FROM child")
        ).one()
    assert tuple(row) == ("Testy", '["trucks"]', '{"reward_every": 5}', 1, 0)
    engine.dispose()


def test_media_file_child_id_upgrades_and_downgrades_an_existing_row(tmp_path: Path) -> None:
    """TASK-20 fix round 1: the upgrade fills `media_file.child_id` for an attempt recording an
    attempt already names (from its session's child); one no attempt names, and every other
    kind, stays null. The downgrade drops the column and keeps the rows."""
    from sqlalchemy import text

    url = f"sqlite:///{tmp_path / 'mc.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "d7a3f9e1c2b5")
    engine = make_engine(url)
    t = "'2026-11-08 10:00:00.000000'"
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO child (id, household_id, name, nicknames, dob, interests,"
                " approach_id, settings, settings_source, settings_band, scheduler_state)"
                " VALUES (3, 1, 'Testy', '[]', '2022-07-01', '[]', 'traditional', '{}',"
                " 'age_default', 'to_59', '{}')"
            )
        )
        conn.execute(
            text(f"INSERT INTO session (id, child_id, started_at, plan) VALUES (7, 3, {t}, '{{}}')")
        )
        for key, kind in (
            ("attached", "attempt_recording"),
            ("loose", "attempt_recording"),
            ("model", "word_recording"),
        ):
            conn.execute(
                text(
                    "INSERT INTO media_file (key, household_id, kind, content_type, size,"
                    f" created_at) VALUES (:k, 1, :kind, 'audio/webm', 4, {t})"
                ),
                {"k": key, "kind": kind},
            )
        conn.execute(
            text(
                "INSERT INTO attempt (client_id, session_id, word_id, activity_id, result,"
                " scorer, recording_key, created_at) VALUES"
                f" ('0123456789abcdef0123456789abcdef', 7, 'key', 'say_it', 'correct',"
                f" 'parent', 'attached', {t})"
            )
        )
    command.upgrade(cfg, "e2b6c8d4f1a3")
    with engine.connect() as conn:
        rows = dict(conn.execute(text("SELECT key, child_id FROM media_file")).all())
    assert rows == {"attached": 3, "loose": None, "model": None}
    command.downgrade(cfg, "d7a3f9e1c2b5")
    assert "child_id" not in {c["name"] for c in inspect(engine).get_columns("media_file")}
    with engine.connect() as conn:
        keys = {r[0] for r in conn.execute(text("SELECT key FROM media_file")).all()}
    assert keys == {"attached", "loose", "model"}
    engine.dispose()


# --- Every step keeps every row (TASK-20 fix round 2, SPEC 19) ------------------------------
#
# Alembic's SQLite batch mode rebuilds a table (copy, DROP TABLE, rename) for some changes. With
# foreign keys enforced, DROP TABLE deletes the rows first and fires every ON DELETE CASCADE and
# SET NULL that points at the table, so a "successful" step can empty sessions, attempts or
# recordings. These tests seed one row in every table (filled in for every column, nullable
# ones and foreign keys included), step through each revision up and down, and check that every
# row and every value in a column both sides have is still there.

SEED_TIME = "2026-11-08 10:00:00.000000"


def _config(url: str) -> Config:
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    return cfg


def _revisions(cfg: Config) -> list[str]:
    """Every revision, base first (the history is linear)."""
    from alembic.script import ScriptDirectory

    revs = [r.revision for r in ScriptDirectory.from_config(cfg).walk_revisions()]
    return list(reversed(revs))


def _seed_value(table: str, col, parents: dict) -> object:
    """A value for one column: the parent's key for a foreign key, a model enum value, else one
    that fits the column's type."""
    from sqlalchemy import JSON, Boolean, Date, DateTime, Float, Integer, Numeric
    from sqlalchemy import Enum as SAEnum

    fk = next(iter(col.foreign_keys), None)
    if fk is not None:
        return parents.get((fk.column.table.name, fk.column.name))
    model = SQLModel.metadata.tables.get(table)
    model_type = model.c[col.name].type if model is not None and col.name in model.c else None
    if isinstance(model_type, SAEnum):
        return model_type.enums[0]
    t = col.type
    if isinstance(model_type, JSON) or isinstance(t, JSON):
        return "[]"
    if isinstance(t, Boolean):
        return 1
    if isinstance(t, Integer):
        return 1
    if isinstance(t, Float | Numeric):
        return 1.0
    if isinstance(t, DateTime):
        return SEED_TIME
    if isinstance(t, Date):
        return "2022-07-01"
    length = getattr(t, "length", None) or 40
    return f"seed-{table}"[:length]


def _seed_empty_tables(engine) -> None:
    """One row in every table that has none, parents first. Raw SQL, so values are stored as
    written (no type processing)."""
    from sqlalchemy import MetaData

    md = MetaData()
    md.reflect(engine)
    with engine.begin() as conn:
        parents: dict[tuple[str, str], object] = {}
        for table in md.sorted_tables:
            if table.name == "alembic_version":
                continue
            first = f'SELECT * FROM "{table.name}" ORDER BY rowid LIMIT 1'
            row = conn.exec_driver_sql(first).mappings().first()
            if row is None:
                values = {c.name: _seed_value(table.name, c, parents) for c in table.columns}
                cols = ", ".join(f'"{c}"' for c in values)
                marks = ", ".join("?" for _ in values)
                conn.exec_driver_sql(
                    f'INSERT INTO "{table.name}" ({cols}) VALUES ({marks})', tuple(values.values())
                )
                row = conn.exec_driver_sql(first).mappings().first()
            for name, value in row.items():
                parents[(table.name, name)] = value
        counts = {
            t.name: conn.exec_driver_sql(f'SELECT count(*) FROM "{t.name}"').scalar()
            for t in md.sorted_tables
        }
    assert all(n >= 1 for n in counts.values()), counts


def _dump(engine) -> dict[str, dict[str, list]]:
    """Every table's rows as {column: [values in rowid order]}."""
    from sqlalchemy import text

    out: dict[str, dict[str, list]] = {}
    with engine.connect() as conn:
        for name in inspect(engine).get_table_names():
            if name == "alembic_version":
                continue
            result = conn.execute(text(f'SELECT * FROM "{name}" ORDER BY rowid'))
            cols = list(result.keys())
            rows = result.all()
            out[name] = {c: [r[i] for r in rows] for i, c in enumerate(cols)}
    return out


def _fk_violations(engine) -> list:
    from sqlalchemy import text

    with engine.connect() as conn:
        return conn.execute(text("PRAGMA foreign_key_check")).all()


def _assert_kept(before: dict, after: dict, step: str) -> None:
    for table in before.keys() & after.keys():
        for col in before[table].keys() & after[table].keys():
            assert after[table][col] == before[table][col], f"{step}: {table}.{col} changed"
        n_before = len(next(iter(before[table].values()), []))
        n_after = len(next(iter(after[table].values()), []))
        assert n_after == n_before, f"{step}: {table} went from {n_before} to {n_after} rows"


def test_every_revision_step_keeps_every_row_up_and_down(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'steps.db'}"
    cfg = _config(url)
    revs = _revisions(cfg)
    command.upgrade(cfg, revs[0])
    engine = make_engine(url)
    _seed_empty_tables(engine)
    for prev, rev in pairwise(revs):
        before = _dump(engine)
        command.upgrade(cfg, rev)
        after_up = _dump(engine)
        _assert_kept(before, after_up, f"upgrade {prev}->{rev}")
        assert _fk_violations(engine) == [], f"upgrade {prev}->{rev}"
        _seed_empty_tables(engine)  # tables this revision added
        before = _dump(engine)
        command.downgrade(cfg, prev)
        _assert_kept(before, _dump(engine), f"downgrade {rev}->{prev}")
        assert _fk_violations(engine) == [], f"downgrade {rev}->{prev}"
        before = _dump(engine)
        command.upgrade(cfg, rev)
        _assert_kept(before, _dump(engine), f"re-upgrade {prev}->{rev}")
        _seed_empty_tables(engine)
    engine.dispose()


def _seed_child_history(engine) -> None:
    """A fake household with a child, a session, an attempt, a goal and target, and a model
    recording and an uploaded picture with their media rows (columns every revision has)."""
    from sqlalchemy import text

    t = f"'{SEED_TIME}'"
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (1, 'Fake', '{}')"))
        conn.execute(
            text(
                "INSERT INTO child (id, household_id, name, nicknames, dob, interests,"
                " approach_id, settings, settings_source, settings_band, scheduler_state)"
                " VALUES (3, 1, 'Testy', '[]', '2022-07-01', '[]', 'traditional', '{}',"
                " 'age_default', 'to_59', '{}')"
            )
        )
        conn.execute(
            text(f"INSERT INTO session (id, child_id, started_at, plan) VALUES (7, 3, {t}, '{{}}')")
        )
        conn.execute(
            text(
                "INSERT INTO attempt (client_id, session_id, word_id, activity_id, result,"
                " scorer, created_at) VALUES ('0123456789abcdef0123456789abcdef', 7, 'key',"
                f" 'say_it', 'correct', 'parent', {t})"
            )
        )
        for key, kind in (("model", "word_recording"), ("pic", "picture")):
            conn.execute(
                text(
                    "INSERT INTO media_file (key, household_id, kind, content_type, size,"
                    f" created_at) VALUES (:k, 1, :kind, 'audio/webm', 4, {t})"
                ),
                {"k": key, "kind": kind},
            )
        conn.execute(
            text(
                "INSERT INTO word_recording (household_id, word_id, recording_key, created_at)"
                f" VALUES (1, 'key', 'model', {t})"
            )
        )
        conn.execute(
            text(
                "INSERT INTO picture_upload (household_id, word_id, media_key, created_at)"
                f" VALUES (1, 'key', 'pic', {t})"
            )
        )


HISTORY_TABLES = ("child", "session", "attempt", "media_file", "word_recording", "picture_upload")


def _history_counts(engine) -> dict[str, int]:
    from sqlalchemy import text

    with engine.connect() as conn:
        return {
            t: conn.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in HISTORY_TABLES
        }


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("ef2f69dfdd87", "b31d5e7a9c40"),  # household.display_settings (rebuilds household)
        ("c4e8a1f2b7d6", "d7a3f9e1c2b5"),  # child.auto_assist
        ("d7a3f9e1c2b5", "e2b6c8d4f1a3"),  # media_file.child_id
        ("f5a1c7e3d9b2", "a8c2e4f6b1d3"),  # never reused ids (rebuilds household, user, child)
    ],
)
def test_step_keeps_the_childs_sessions_and_recordings(
    tmp_path: Path, before: str, after: str
) -> None:
    """Regression (TASK-20 review round 2): these steps used to empty session and attempt
    (household and child rebuilds) or word_recording and picture_upload (media_file rebuild)."""
    url = f"sqlite:///{tmp_path / 'history.db'}"
    cfg = _config(url)
    command.upgrade(cfg, before)
    engine = make_engine(url)
    _seed_child_history(engine)
    seeded = _history_counts(engine)
    assert seeded == {t: 2 if t == "media_file" else 1 for t in HISTORY_TABLES}
    command.upgrade(cfg, after)
    assert _history_counts(engine) == seeded
    command.downgrade(cfg, before)
    assert _history_counts(engine) == seeded
    engine.dispose()


def test_a_dangling_foreign_key_fails_the_migration(tmp_path: Path) -> None:
    """With foreign keys off for the run, `PRAGMA foreign_key_check` afterwards is what catches a
    broken reference; it fails the migration, so the deploy restores the pre-migrate snapshot."""
    from sqlalchemy import create_engine, text

    url = f"sqlite:///{tmp_path / 'dangling.db'}"
    cfg = _config(url)
    command.upgrade(cfg, "d7a3f9e1c2b5")
    plain = create_engine(url)  # foreign keys off, so the orphan can be written
    with plain.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO session (id, child_id, started_at, plan)"
                f" VALUES (9, 42, '{SEED_TIME}', '{{}}')"
            )
        )
    plain.dispose()
    with pytest.raises(RuntimeError, match="foreign_key_check"):
        command.upgrade(cfg, "e2b6c8d4f1a3")


NEVER_REUSED = ("household", "user", "child")


def _create_sql(engine) -> dict[str, str]:
    from sqlalchemy import text

    with engine.connect() as conn:
        rows = conn.execute(text("SELECT name, sql FROM sqlite_master WHERE type = 'table'")).all()
    return {name: sql for name, sql in rows if name in NEVER_REUSED}


def test_household_user_and_child_ids_are_never_reused_after_the_migration(
    tmp_path: Path,
) -> None:
    """TASK-36 fix round 1: the audit log keeps these ids after their rows go, so the tables
    use AUTOINCREMENT, both when built from the models and after the migration. The migration
    keeps every row and id and raises the sequence past ids the audit log already names; the
    downgrade rebuilds the tables without it and keeps the rows."""
    from sqlalchemy import create_engine, text

    fresh = create_engine(f"sqlite:///{tmp_path / 'models.db'}")
    SQLModel.metadata.create_all(fresh)
    assert all("AUTOINCREMENT" in sql for sql in _create_sql(fresh).values())
    fresh.dispose()

    url = f"sqlite:///{tmp_path / 'ids.db'}"
    cfg = _config(url)
    command.upgrade(cfg, "f5a1c7e3d9b2")
    engine = make_engine(url)
    _seed_child_history(engine)  # household 1, child 3
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (id, name, settings) VALUES (2, 'Fake2', '{}')"))
        conn.execute(
            text("INSERT INTO user (id, email, password_hash) VALUES (4, 'a@x.test', 'h')")
        )
        # Events about a deleted household 6, user 9 and child 8 (ids above every live row).
        conn.execute(
            text(
                "INSERT INTO audit_event (household_id, user_id, action, target_id, created_at)"
                f" VALUES (1, 9, 'delete_child', 8, '{SEED_TIME}'),"
                f" (6, 9, 'delete_household', 6, '{SEED_TIME}')"
            )
        )
    assert not any("AUTOINCREMENT" in sql for sql in _create_sql(engine).values())
    seeded = _history_counts(engine)
    command.upgrade(cfg, "a8c2e4f6b1d3")
    assert all("AUTOINCREMENT" in sql for sql in _create_sql(engine).values())
    assert _history_counts(engine) == seeded
    with engine.begin() as conn:
        seq = dict(conn.execute(text("SELECT name, seq FROM sqlite_sequence")).all())
        assert {t: seq[t] for t in NEVER_REUSED} == {"household": 6, "user": 9, "child": 8}
        conn.execute(text("INSERT INTO household (name, settings) VALUES ('New', '{}')"))
        new_id = conn.execute(text("SELECT max(id) FROM household")).scalar()
    assert new_id == 7
    command.downgrade(cfg, "f5a1c7e3d9b2")
    assert not any("AUTOINCREMENT" in sql for sql in _create_sql(engine).values())
    assert _history_counts(engine) == seeded
    with engine.connect() as conn:
        ids = conn.execute(text("SELECT id FROM household ORDER BY id")).scalars().all()
        assert ids == [1, 2, 7]
        assert conn.execute(text("SELECT id FROM user")).scalars().all() == [4]
    engine.dispose()
