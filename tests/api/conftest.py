"""API test fixtures. Every household, login and child here is obviously fake.

Each test gets its own SQLite file and media folder under tmp_path, tables created from the
models (the migration itself is checked in test_migrations.py), and a fixed clock.
"""

import functools
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel

import app.main as app_main
from app.config import Settings
from app.db import Clock
from app.main import create_app
from app.models import Suggestion
from app.reference import load_reference
from app.seed import seed_household

NOW = datetime(2026, 11, 5, 12, 0, tzinfo=UTC)
FAKE_DOB = "2022-07-01"  # 52 months old at NOW: the 4-to-5 band
PASSWORD = "correct horse battery staple"
CSRF = {"X-Requested-With": "sound-sprouts"}

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 64
MP4 = b"\x00\x00\x00\x18ftypM4A " + b"\x00" * 64


class FakeClock(Clock):
    def __init__(self, now: datetime) -> None:
        self.current = now

    def now(self) -> datetime:
        return self.current


@pytest.fixture(autouse=True)
def fast_password_hashing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Cheap argon2 parameters for tests; production keeps argon2-cffi's defaults."""
    from argon2 import PasswordHasher

    import app.auth

    fast = PasswordHasher(time_cost=1, memory_cost=1024, parallelism=1)
    monkeypatch.setattr(app.auth, "_hasher", fast)
    monkeypatch.setattr(app.auth, "_DUMMY_HASH", fast.hash("not-a-real-password"))


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        media_dir=tmp_path / "media",
        web_dist_dir=tmp_path / "dist",
    )


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(NOW)


_cached_reference = functools.cache(load_reference)


@pytest.fixture
def app(settings: Settings, clock: FakeClock, monkeypatch: pytest.MonkeyPatch) -> Iterator[FastAPI]:
    # Reference data is immutable; load the shipped content once per test run.
    monkeypatch.setattr(app_main, "load_reference", _cached_reference)
    app = create_app(settings)
    SQLModel.metadata.create_all(app.state.engine)
    app.state.clock = clock
    yield app
    app.state.engine.dispose()


@pytest.fixture
def db(app: FastAPI) -> Iterator[Session]:
    with Session(app.state.engine) as session:
        yield session


def make_client(app: FastAPI) -> TestClient:
    # https so the Secure cookie is sent back; CSRF header on by default.
    return TestClient(app, base_url="https://testserver", headers=CSRF)


def login(client: TestClient, email: str, password: str = PASSWORD) -> None:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text


@dataclass
class World:
    """One fake household with a child, an approved goal, a target, uploads and a session."""

    client: TestClient
    household_id: int
    child_id: int
    goal_id: int
    target_id: int
    session_id: int
    recording_id: int
    recording_key: str
    picture_key: str
    attempt_client_id: str
    entry_id: int
    confusion_key: str
    suggestion_id: int
    household_word_id: int
    probe_id: int
    probe_key: str
    rating_id: int
    rater_token: str

    def ids(self) -> dict[str, Any]:
        return {
            "household_id": self.household_id,
            "child_id": self.child_id,
            "goal_id": self.goal_id,
            "target_id": self.target_id,
            "session_id": self.session_id,
            "recording_id": self.recording_id,
            "key": self.recording_key,
            "word_id": "key",
            "entry_id": self.entry_id,
            "suggestion_id": self.suggestion_id,
            "household_word_id": self.household_word_id,
            "probe_id": self.probe_id,
            "rating_id": self.rating_id,
        }


def create_child(client: TestClient, **overrides: Any) -> dict[str, Any]:
    body = {
        "name": "Testy McTestface",
        "dob": FAKE_DOB,
        "interests": ["vehicles"],
        "approach_id": "traditional",
    } | overrides
    r = client.post("/api/children", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def approve_k_goal(client: TestClient, child_id: int, **pick: Any) -> dict[str, Any]:
    pick = {"kind": "sound_position", "phoneme_id": "k", "position": "initial"} | pick
    r = client.post(f"/api/children/{child_id}/goals/from-lists", json={"picks": [pick]})
    assert r.status_code == 201, r.text
    goal = r.json()
    r = client.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 200, r.text
    return r.json()


def build_world(app: FastAPI, db: Session, name: str) -> World:
    household, _user = seed_household(db, f"{name} household", f"{name}@example.test", PASSWORD)
    client = make_client(app)
    login(client, f"{name}@example.test")
    child = create_child(client)
    goal = approve_k_goal(client, child["id"])
    target_id = goal["target_ids"][0]
    rec = client.post(
        f"/api/households/{household.id}/recordings",
        data={"word_id": "key"},
        files={"file": ("key.webm", WEBM, "audio/webm")},
    )
    assert rec.status_code == 201, rec.text
    pic = client.put(
        f"/api/households/{household.id}/pictures/key",
        files={"file": ("key.png", PNG, "image/png")},
    )
    assert pic.status_code == 200, pic.text
    session = client.post(f"/api/children/{child['id']}/sessions")
    assert session.status_code == 201, session.text
    client_id = str(uuid.uuid4())
    r = client.post(
        f"/api/sessions/{session.json()['id']}/attempts",
        json={"attempts": [attempt_body(client_id, target_id)]},
    )
    assert r.status_code == 200, r.text
    entry = client.post(
        f"/api/children/{child['id']}/confusion",
        data={"meant": "cookie", "heard": "tootie"},
        files={"file": ("said.webm", WEBM, "audio/webm")},
    )
    assert entry.status_code == 201, entry.text
    hw = client.post(
        f"/api/households/{household.id}/household-words",
        json={"word": "Zib", "ipa": [["z", "ih", "b"]], "picture_key": "emoji:🦓"},
    )
    assert hw.status_code == 201, hw.text
    probe = client.post(f"/api/children/{child['id']}/probes", json={"kind": "naming"})
    assert probe.status_code == 201, probe.text
    probe_id = probe.json()["id"]
    rec_probe = client.put(
        f"/api/probes/{probe_id}/recording", files={"file": ("probe.webm", WEBM, "audio/webm")}
    )
    assert rec_probe.status_code == 200, rec_probe.text
    rater_link = client.post(f"/api/probes/{probe_id}/rater-link", json={})
    assert rater_link.status_code == 200, rater_link.text
    token = rater_link.json()["rater_link"]["token"]
    items = [{"understood": True} for _ in probe.json()["items"]]
    rated = TestClient(app, base_url="https://testserver").post(
        f"/api/rate/{token}", json={"rater_relation": "neighbour", "items": items}
    )
    assert rated.status_code == 201, rated.text
    rating_id = client.get(f"/api/probes/{probe_id}").json()["ratings"][0]["id"]
    suggestion = Suggestion(
        child_id=child["id"],
        target_id=target_id,
        kind="level_up",
        detail={"from_level": "word", "to_level": "phrase", "session_id": None},
        status="open",
        created_at=NOW,
    )
    db.add(suggestion)
    db.commit()
    assert household.id is not None and suggestion.id is not None
    return World(
        client=client,
        household_id=household.id,
        child_id=child["id"],
        goal_id=goal["id"],
        target_id=target_id,
        session_id=session.json()["id"],
        recording_id=rec.json()["id"],
        recording_key=rec.json()["recording_key"],
        picture_key=pic.json()["picture"]["value"],
        attempt_client_id=client_id,
        entry_id=entry.json()["id"],
        confusion_key=entry.json()["audio_key"],
        suggestion_id=suggestion.id,
        household_word_id=hw.json()["id"],
        probe_id=probe_id,
        probe_key=rec_probe.json()["recording_key"],
        rating_id=rating_id,
        rater_token=token,
    )


def attempt_body(client_id: str, target_id: int, **kw: Any) -> dict[str, Any]:
    return {
        "client_id": client_id,
        "target_id": target_id,
        "word_id": "key",
        "activity_id": "say_it",
        "level": "word",
        "result": "correct",
        "scorer": "parent",
    } | kw


@pytest.fixture
def world_a(app: FastAPI, db: Session) -> World:
    return build_world(app, db, "alpha")


@pytest.fixture
def world_b(app: FastAPI, db: Session) -> World:
    return build_world(app, db, "bravo")


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return make_client(app)


@pytest.fixture
def signed_in(app: FastAPI, db: Session) -> Callable[[str], tuple[TestClient, int]]:
    """A signed-in client for a new fake household; returns (client, household_id)."""

    def make(name: str = "solo") -> tuple[TestClient, int]:
        household, _ = seed_household(db, f"{name} household", f"{name}@example.test", PASSWORD)
        c = make_client(app)
        login(c, f"{name}@example.test")
        assert household.id is not None
        return c, household.id

    return make
