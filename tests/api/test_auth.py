"""Auth and CSRF (SPEC 18): argon2 logins, server-side sessions, cookie flags, custom header."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auth import COOKIE_NAME
from app.models import AuthSession, User
from app.seed import seed_household
from tests.api.conftest import NOW, PASSWORD, FakeClock, make_client


def _seed(db: Session) -> None:
    seed_household(db, "Fake household", "parent@example.test", PASSWORD)


def test_password_is_argon2(db: Session) -> None:
    _seed(db)
    user = db.exec(select(User)).one()
    assert user.password_hash.startswith("$argon2")
    assert PASSWORD not in user.password_hash


def test_login_sets_cookie_with_flags(db: Session, client: TestClient) -> None:
    _seed(db)
    r = client.post("/api/auth/login", json={"email": "Parent@Example.test ", "password": PASSWORD})
    assert r.status_code == 200
    assert r.json()["email"] == "parent@example.test"
    assert len(r.json()["households"]) == 1
    cookie = r.headers["set-cookie"]
    assert cookie.startswith(f"{COOKIE_NAME}=")
    for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"):
        assert flag.lower() in cookie.lower(), flag
    assert client.get("/api/auth/me").status_code == 200


def test_cookie_secure_can_be_turned_off_for_local_http(
    app: FastAPI, db: Session, client: TestClient
) -> None:
    _seed(db)
    app.state.settings.cookie_secure = False
    r = client.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    assert "secure" not in r.headers["set-cookie"].lower()


def test_wrong_password_and_unknown_email(db: Session, client: TestClient) -> None:
    _seed(db)
    for email, password in (
        ("parent@example.test", "wrong"),
        ("nobody@example.test", PASSWORD),
    ):
        r = client.post("/api/auth/login", json={"email": email, "password": password})
        assert r.status_code == 401
        assert "set-cookie" not in r.headers
    assert client.get("/api/auth/me").status_code == 401


def test_session_token_stored_hashed(db: Session, client: TestClient) -> None:
    _seed(db)
    client.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    token = client.cookies[COOKIE_NAME]
    rows = db.exec(select(AuthSession)).all()
    assert len(rows) == 1
    assert rows[0].id != token


def test_logout_invalidates_server_session(app: FastAPI, db: Session) -> None:
    _seed(db)
    c = make_client(app)
    c.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    token = c.cookies[COOKIE_NAME]
    assert c.post("/api/auth/logout").status_code == 204
    db.expire_all()
    assert db.exec(select(AuthSession)).all() == []
    # Replaying the old cookie no longer works.
    replay = make_client(app)
    replay.cookies.set(COOKIE_NAME, token)
    assert replay.get("/api/auth/me").status_code == 401


def test_session_expires(app: FastAPI, db: Session, clock: FakeClock) -> None:
    from datetime import timedelta

    _seed(db)
    c = make_client(app)
    c.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    clock.current = NOW + timedelta(days=app.state.settings.session_days, seconds=1)
    assert c.get("/api/auth/me").status_code == 401


def test_signup_is_closed(client: TestClient) -> None:
    for path in ("/api/auth/signup", "/api/auth/register", "/api/users"):
        r = client.post(path, json={"email": "new@example.test", "password": "x" * 12})
        assert r.status_code == 404


def test_state_changing_requests_need_csrf_header(app: FastAPI, db: Session) -> None:
    _seed(db)
    bare = TestClient(app, base_url="https://testserver")
    r = bare.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    assert r.status_code == 403
    good = make_client(app)
    good.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    bare.cookies = good.cookies
    assert bare.get("/api/children").status_code == 200  # safe methods don't need it
    body = {"name": "Fakey", "dob": "2022-01-01", "approach_id": "traditional"}
    assert bare.post("/api/children", json=body).status_code == 403
    assert bare.post("/api/auth/logout").status_code == 403
    assert good.post("/api/children", json=body).status_code == 201


def test_seed_refuses_duplicate_email(db: Session) -> None:
    import pytest

    _seed(db)
    with pytest.raises(ValueError, match="already exists"):
        seed_household(db, "Other", "PARENT@example.test", "another password")


def test_seed_script_reads_password_from_env(tmp_path, monkeypatch) -> None:
    """`make seed` path: credentials come from args/env, never from the repo."""
    import subprocess
    import sys

    from app.config import REPO_ROOT

    db_url = f"sqlite:///{tmp_path / 'seed.db'}"
    env = {
        "PATH": "/usr/bin:/bin",
        "DATABASE_URL": db_url,
        "SEED_PASSWORD": "a fake test password",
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
    r = subprocess.run(
        [
            sys.executable,
            "scripts/seed.py",
            "--household",
            "Fake household",
            "--email",
            "fake@example.test",
        ],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr
    assert "a fake test password" not in r.stdout + r.stderr


# --- App intro seen flag (TASK-50) -------------------------------------------------------------


def test_intro_seen_starts_false_and_is_saved_per_user(db: Session, app: FastAPI) -> None:
    seed_household(db, "Fake household", "parent@example.test", PASSWORD)
    seed_household(db, "Other household", "other@example.test", PASSWORD)
    a, b = make_client(app), make_client(app)
    r = a.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    assert r.json()["intro_seen"] is False
    b.post("/api/auth/login", json={"email": "other@example.test", "password": PASSWORD})

    r = a.patch("/api/auth/me", json={"intro_seen": True})
    assert r.status_code == 200
    assert r.json()["intro_seen"] is True
    assert r.json()["email"] == "parent@example.test"
    assert len(r.json()["households"]) == 1
    # Remembered on the server: a new sign-in (another device) sees it, the other login doesn't.
    c = make_client(app)
    r = c.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    assert r.json()["intro_seen"] is True
    assert b.get("/api/auth/me").json()["intro_seen"] is False

    # Settings' "show the intro again".
    assert a.patch("/api/auth/me", json={"intro_seen": False}).json()["intro_seen"] is False
    assert c.get("/api/auth/me").json()["intro_seen"] is False


def test_update_me_needs_a_login_and_refuses_other_fields(db: Session, client: TestClient) -> None:
    _seed(db)
    assert client.patch("/api/auth/me", json={"intro_seen": True}).status_code == 401
    client.post("/api/auth/login", json={"email": "parent@example.test", "password": PASSWORD})
    assert client.patch("/api/auth/me", json={"email": "x@example.test"}).status_code == 422
    assert client.patch("/api/auth/me", json={"intro_seen": True, "id": 9}).status_code == 422
    assert client.patch("/api/auth/me", json={"intro_seen": None}).status_code == 422
    assert client.get("/api/auth/me").json()["email"] == "parent@example.test"
