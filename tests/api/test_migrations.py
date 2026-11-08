"""Alembic: upgrade from an empty database works and matches the models (AC1)."""

from pathlib import Path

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
