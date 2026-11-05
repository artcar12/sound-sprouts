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
