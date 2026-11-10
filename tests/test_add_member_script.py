"""Tests for scripts/add_member.py (TASK-46).

Every household and login here is obviously fake.
"""

import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import func
from sqlmodel import Session, select

from app.config import REPO_ROOT
from app.db import make_engine
from app.models import AuditEvent, Membership, User
from app.seed import seed_household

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


def _run(
    *args: str, env: dict[str, str], input: str | None = None
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "scripts/add_member.py", *args],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        input=input,
    )


def _audit_count(db_url: str) -> int:
    engine = make_engine(db_url)
    with Session(engine) as db:
        return db.exec(select(func.count()).select_from(AuditEvent)).one()  # type: ignore[call-overload]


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


def test_script_records_audit_event_with_owner_as_actor(script_env: dict[str, str]) -> None:
    """A successful add writes one add_member event; refusals write none."""
    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        household, owner = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
        hid = household.id
        owner_id = owner.id
    assert hid is not None and owner_id is not None

    r = _run("--household", str(hid), "--email", "member@example.test", env=script_env)
    assert r.returncode == 0, r.stderr

    with Session(engine) as db:
        user = db.exec(select(User).where(User.email == "member@example.test")).one()
        event = db.exec(select(AuditEvent)).one()
        assert event.action == "add_member"
        assert event.user_id == owner_id
        assert event.target_id == user.id
        assert event.household_id == hid

    # Refusals leave the event count unchanged.
    _run("--household", "999", "--email", "other@example.test", env=script_env)
    _run("--household", str(hid), "--email", "member@example.test", env=script_env)
    _run("--household", str(hid), "--email", "bad@example.test", "--role", "admin", env=script_env)
    assert _audit_count(script_env["DATABASE_URL"]) == 1


def test_script_attaches_existing_login_without_password(script_env: dict[str, str]) -> None:
    """An existing login is attached even when SEED_PASSWORD is unset and stdin is closed."""
    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        first, _ = seed_household(db, "First household", "owner1@example.test", PASSWORD)
        second, _ = seed_household(db, "Second household", "owner2@example.test", PASSWORD)
        first_id = first.id
        second_id = second.id
    # Create the login in the first household, then attach it to the second.
    r1 = _run("--household", str(first_id), "--email", "shared@example.test", env=script_env)
    assert r1.returncode == 0, r1.stderr

    env_no_password = {k: v for k, v in script_env.items() if k != "SEED_PASSWORD"}
    r2 = _run("--household", str(second_id), "--email", "shared@example.test", env=env_no_password)
    assert r2.returncode == 0, r2.stderr
    assert "shared@example.test" in r2.stdout
    assert PASSWORD not in r2.stdout + r2.stderr

    with Session(engine) as db:
        user = db.exec(select(User).where(User.email == "shared@example.test")).one()
        memberships = list(db.exec(select(Membership).where(Membership.user_id == user.id)))
        assert len(memberships) == 2


def test_script_non_tty_new_login_eof_is_clean_refusal(script_env: dict[str, str]) -> None:
    """A non-TTY run with no password available exits 1 with a clean message."""
    engine = make_engine(script_env["DATABASE_URL"])
    with Session(engine) as db:
        household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
        hid = household.id
    env_no_password = {k: v for k, v in script_env.items() if k != "SEED_PASSWORD"}
    r = _run("--household", str(hid), "--email", "new@example.test", env=env_no_password)
    assert r.returncode == 1
    assert "password is required" in r.stderr
    assert PASSWORD not in r.stdout + r.stderr
    assert _audit_count(script_env["DATABASE_URL"]) == 0
