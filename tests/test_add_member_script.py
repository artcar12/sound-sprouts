"""Tests for scripts/add_member.py (TASK-46).

Every household and login here is obviously fake.
"""

import subprocess
import sys
from pathlib import Path

import pytest

from app.config import REPO_ROOT

PASSWORD = "a fine horse battery staple"


@pytest.fixture
def script_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    """A minimal environment that lets the script talk to a throwaway database."""
    monkeypatch.delenv("HOUSEHOLD", raising=False)
    monkeypatch.delenv("EMAIL", raising=False)
    monkeypatch.delenv("ROLE", raising=False)
    db_url = f"sqlite:///{tmp_path / 'add-member.db'}"
    env = {
        "PATH": "/usr/bin:/bin",
        "DATABASE_URL": db_url,
        "SEED_PASSWORD": PASSWORD,
        "HOME": str(tmp_path),
    }
    up = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
    assert up.returncode == 0, up.stderr
    return env


def _run(*args: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "scripts/add_member.py", *args],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )


def test_script_adds_member_to_existing_household(script_env: dict[str, str]) -> None:
    from sqlmodel import Session

    from app.db import make_engine
    from app.seed import seed_household

    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
        hid = household.id
    assert hid is not None
    r = _run("--household", str(hid), "--email", "member@example.test", env=script_env)
    assert r.returncode == 0, r.stderr
    assert "Added member@example.test" in r.stdout
    assert PASSWORD not in r.stdout + r.stderr


def test_script_refuses_unknown_household(script_env: dict[str, str]) -> None:
    r = _run("--household", "999", "--email", "member@example.test", env=script_env)
    assert r.returncode == 1
    assert "no household with id 999" in r.stderr


def test_script_refuses_missing_arguments(script_env: dict[str, str]) -> None:
    r = _run("--email", "member@example.test", env=script_env)
    assert r.returncode == 2
    r2 = _run("--household", "1", env=script_env)
    assert r2.returncode == 2


def test_script_refuses_duplicate_membership(script_env: dict[str, str]) -> None:
    from sqlmodel import Session

    from app.db import make_engine
    from app.seed import seed_household

    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
        hid = household.id
    assert hid is not None
    first = _run("--household", str(hid), "--email", "member@example.test", env=script_env)
    assert first.returncode == 0
    r = _run("--household", str(hid), "--email", "member@example.test", env=script_env)
    assert r.returncode == 1
    assert "already a member" in r.stderr


def test_script_accepts_environment_variables(script_env: dict[str, str]) -> None:
    from sqlmodel import Session

    from app.db import make_engine
    from app.seed import seed_household

    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
        hid = household.id
    env = script_env | {
        "HOUSEHOLD": str(hid),
        "EMAIL": "env@example.test",
        "ROLE": "owner",
    }
    r = subprocess.run(
        [sys.executable, "scripts/add_member.py"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr
    assert "env@example.test" in r.stdout
    assert "owner" in r.stdout
