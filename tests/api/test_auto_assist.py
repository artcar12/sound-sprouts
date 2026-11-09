"""Auto-assist scoring (SPEC 15, TASK-20): the opt-in, the gate, stored suggestions, the
agreement route and that nothing of it reaches kid mode. The fake assessor stands in for a
cloud provider; no test makes a network call. Every child here is obviously fake."""

import logging
import uuid
from datetime import timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session, select

from app.auto_assist import MIN_PAIRS, assess_attempts
from app.media import file_path
from app.models import Attempt, MediaFile
from app.speech.assess import AssessResult, ExpectedSpeech, FakeAssessor, NoneAssessor
from tests.api.conftest import (
    NOW,
    PNG,
    WEBM,
    FakeClock,
    World,
    approve_k_goal,
    attempt_body,
    create_child,
)


def _opt_in(client: TestClient, child_id: int, on: bool = True) -> dict[str, Any]:
    r = client.patch(f"/api/children/{child_id}", json={"auto_assist": on})
    assert r.status_code == 200, r.text
    return r.json()


def _upload(client: TestClient, session_id: int, data: bytes = WEBM) -> str:
    r = client.post(
        f"/api/sessions/{session_id}/recordings",
        files={"file": ("try.webm", data, "audio/webm")},
    )
    assert r.status_code == 201, r.text
    return r.json()["recording_key"]


def _log(client: TestClient, session_id: int, attempts: list[dict[str, Any]]) -> dict[str, Any]:
    r = client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text
    return r.json()


def _attempt(db: Session, client_id: str) -> Attempt:
    db.expire_all()
    return db.exec(select(Attempt).where(Attempt.client_id == uuid.UUID(client_id))).one()


@pytest.fixture
def fake(app: FastAPI) -> FakeAssessor:
    app.state.assessor = FakeAssessor()
    return app.state.assessor


def _start(client: TestClient, child_id: int) -> int:
    r = client.post(f"/api/children/{child_id}/sessions")
    assert r.status_code == 201, r.text
    return r.json()["id"]


# --- the opt-in ----------------------------------------------------------------------------


def test_auto_assist_is_off_by_default_and_toggles_without_making_settings_custom(
    world_a: World,
) -> None:
    c = world_a.client
    child = c.get(f"/api/children/{world_a.child_id}").json()
    assert child["auto_assist"] is False
    on = _opt_in(c, world_a.child_id)
    assert on["auto_assist"] is True
    assert on["settings_source"] == "age_default"
    assert on["settings"] == child["settings"]
    assert "auto_assist" not in on["settings"]  # not an age-band setting
    # Applying age defaults (a band move) never touches the opt-in.
    r = c.post(f"/api/children/{world_a.child_id}/age-defaults", json={"action": "apply"})
    assert r.json()["auto_assist"] is True
    assert _opt_in(c, world_a.child_id, False)["auto_assist"] is False


def test_auto_assist_in_settings_is_refused(world_a: World) -> None:
    child = world_a.client.get(f"/api/children/{world_a.child_id}").json()
    r = world_a.client.patch(
        f"/api/children/{world_a.child_id}",
        json={"settings": child["settings"] | {"auto_assist": True}},
    )
    assert r.status_code == 422


# --- attempt recordings ----------------------------------------------------------------------


def test_attempt_recording_upload(world_a: World, db: Session) -> None:
    key = _upload(world_a.client, world_a.session_id)
    row = db.get(MediaFile, key)
    assert row is not None and row.kind == "attempt_recording"
    assert row.household_id == world_a.household_id
    served = world_a.client.get(f"/api/media/{key}")
    assert served.status_code == 200 and served.content == WEBM


def test_attempt_recording_must_be_audio(world_a: World) -> None:
    r = world_a.client.post(
        f"/api/sessions/{world_a.session_id}/recordings",
        files={"file": ("pic.png", PNG, "image/png")},
    )
    assert r.status_code == 415


def test_attempt_recording_other_household_session(world_a: World, world_b: World) -> None:
    r = world_b.client.post(
        f"/api/sessions/{world_a.session_id}/recordings",
        files={"file": ("try.webm", WEBM, "audio/webm")},
    )
    assert r.status_code == 404


# --- the gate ----------------------------------------------------------------------------------


def test_nothing_is_assessed_when_the_child_has_not_opted_in(
    world_a: World, db: Session, fake: FakeAssessor
) -> None:
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:close")
    cid = str(uuid.uuid4())
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(cid, world_a.target_id, recording_key=key)],
    )
    assert _attempt(db, cid).auto_suggestion is None


def test_nothing_is_assessed_with_the_none_provider(
    app: FastAPI, world_a: World, db: Session
) -> None:
    app.state.assessor = NoneAssessor()
    _opt_in(world_a.client, world_a.child_id)
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:close")
    cid = str(uuid.uuid4())
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(cid, world_a.target_id, recording_key=key)],
    )
    assert _attempt(db, cid).auto_suggestion is None


def test_the_default_app_uses_the_none_provider(app: FastAPI) -> None:
    assert app.state.assessor.name == "none" and app.state.assessor.ready is False


# --- storing a suggestion -------------------------------------------------------------------


def test_fake_suggestion_is_stored_beside_the_parent_score(
    world_a: World, db: Session, fake: FakeAssessor
) -> None:
    _opt_in(world_a.client, world_a.child_id)
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:not_yet")
    cid = str(uuid.uuid4())
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(cid, world_a.target_id, recording_key=key, result="correct")],
    )
    a = _attempt(db, cid)
    assert a.result == "correct" and a.scorer == "parent"  # the parent's tap stays the score
    assert a.auto_suggestion is not None
    assert a.auto_suggestion["provider"] == "fake"
    assert a.auto_suggestion["result"] == "not_yet"
    assert a.auto_suggestion["score"] == 20.0
    assert [p["phoneme_id"] for p in a.auto_suggestion["phonemes"]] == ["k", "iy"]
    assert a.auto_suggestion["created_at"].startswith(NOW.date().isoformat())
    # The parent's attempt list (the attempt detail) shows it.
    listed = world_a.client.get(f"/api/sessions/{world_a.session_id}/attempts").json()
    mine = next(x for x in listed if x["client_id"] == cid)
    assert mine["result"] == "correct"
    assert mine["auto_suggestion"]["result"] == "not_yet"
    assert mine["auto_suggestion"]["provider"] == "fake"


def test_resending_a_batch_does_not_assess_again(
    app: FastAPI, world_a: World, db: Session, fake: FakeAssessor, clock: FakeClock
) -> None:
    _opt_in(world_a.client, world_a.child_id)
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:close")
    body = [attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)]
    _log(world_a.client, world_a.session_id, body)
    first = _attempt(db, body[0]["client_id"]).auto_suggestion
    clock.current = NOW + timedelta(minutes=5)
    calls: list[str] = []
    real = fake.assess

    def counting(*args: Any, **kw: Any) -> AssessResult:
        calls.append("x")
        return real(*args, **kw)

    fake.assess = counting  # type: ignore[method-assign]
    _log(world_a.client, world_a.session_id, body)
    assert calls == []
    assert _attempt(db, body[0]["client_id"]).auto_suggestion == first


@pytest.mark.parametrize("case", ["no_recording", "exposure", "auto_scorer"])
def test_only_parent_scored_attempts_with_the_childs_recording_are_assessed(
    case: str, world_a: World, db: Session, fake: FakeAssessor
) -> None:
    """A parent's model recording named by an attempt is refused before the gate since TASK-39
    (tests/api/test_attempt_recordings.py); the gate still refuses one planted past validation
    (test_a_planted_word_recording_is_not_assessed)."""
    _opt_in(world_a.client, world_a.child_id)
    cid = str(uuid.uuid4())
    body = attempt_body(cid, world_a.target_id)
    if case == "exposure":
        key = _upload(world_a.client, world_a.session_id)
        body |= {"activity_id": "listening", "result": None, "scorer": None, "recording_key": key}
    elif case == "auto_scorer":
        body |= {"scorer": "auto", "recording_key": _upload(world_a.client, world_a.session_id)}
    _log(world_a.client, world_a.session_id, [body])
    assert _attempt(db, cid).auto_suggestion is None


def test_a_planted_word_recording_is_not_assessed(
    app: FastAPI, world_a: World, db: Session, fake: FakeAssessor
) -> None:
    """A parent's model recording is never sent to an assessor, even on an attempt row that
    skipped validation."""
    _opt_in(world_a.client, world_a.child_id)
    planted = Attempt(
        client_id=uuid.uuid4(),
        session_id=world_a.session_id,
        target_id=world_a.target_id,
        word_id="key",
        activity_id="say_it",
        result="correct",
        scorer="parent",
        recording_key=world_a.recording_key,
        created_at=NOW,
    )
    db.add(planted)
    db.commit()
    assert planted.id is not None
    assess_attempts(
        app.state.engine, app.state.reference, fake, app.state.settings.media_dir, [planted.id], NOW
    )
    db.expire_all()
    assert db.get(Attempt, planted.id).auto_suggestion is None  # type: ignore[union-attr]


def test_an_assessor_failure_logs_the_attempt_without_a_suggestion(
    world_a: World, db: Session, fake: FakeAssessor
) -> None:
    _opt_in(world_a.client, world_a.child_id)

    def broken(*_a: Any, **_k: Any) -> AssessResult:
        raise RuntimeError("provider down")

    fake.assess = broken  # type: ignore[method-assign]
    key = _upload(world_a.client, world_a.session_id)
    cid = str(uuid.uuid4())
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(cid, world_a.target_id, recording_key=key)],
    )
    a = _attempt(db, cid)
    assert a.result == "correct" and a.auto_suggestion is None


def test_the_assessor_gets_the_expected_word_and_age(
    world_a: World, db: Session, fake: FakeAssessor
) -> None:
    _opt_in(world_a.client, world_a.child_id)
    seen: list[tuple[ExpectedSpeech, int, str]] = []
    real = fake.assess

    def spy(audio: bytes, content_type: str, expected: ExpectedSpeech, age: int) -> AssessResult:
        seen.append((expected, age, content_type))
        return real(audio, content_type, expected, age)

    fake.assess = spy  # type: ignore[method-assign]
    key = _upload(world_a.client, world_a.session_id)
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)],
    )
    assert seen == [(ExpectedSpeech(text="key", phonemes=("k", "iy")), 52, "audio/webm")]


# --- recordings and the child (fix round 1) -------------------------------------------------


def test_deleting_the_child_removes_every_attempt_recording(
    app: FastAPI, world_a: World, db: Session
) -> None:
    """SPEC 18: a recording uploaded through the child's session goes with the child whether or
    not an attempt ever named it (the attempt may never land: tab closed, offline, refused). A
    sibling's recordings and the household's own media stay."""
    media_dir = app.state.settings.media_dir
    unattached = _upload(world_a.client, world_a.session_id)
    attached = _upload(world_a.client, world_a.session_id)
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=attached)],
    )
    sibling = create_child(world_a.client, name="Sibby Testface")
    approve_k_goal(world_a.client, sibling["id"])
    sibling_key = _upload(world_a.client, _start(world_a.client, sibling["id"]))
    rows = {k: db.get(MediaFile, k) for k in (unattached, attached, sibling_key)}
    assert {k: r.child_id for k, r in rows.items() if r} == {
        unattached: world_a.child_id,
        attached: world_a.child_id,
        sibling_key: sibling["id"],
    }
    paths = {k: file_path(media_dir, r) for k, r in rows.items() if r}
    assert all(p.exists() for p in paths.values())

    assert world_a.client.delete(f"/api/children/{world_a.child_id}").status_code == 204
    db.expire_all()
    for key in (unattached, attached):
        assert db.get(MediaFile, key) is None, key
        assert not paths[key].exists(), key
    assert db.get(MediaFile, sibling_key) is not None and paths[sibling_key].exists()
    assert db.get(MediaFile, world_a.recording_key) is not None  # the parent's model stays
    assert world_a.client.get(f"/api/media/{unattached}").status_code == 404


def test_another_households_recording_cannot_be_attached_or_assessed(
    app: FastAPI, world_a: World, world_b: World, db: Session, fake: FakeAssessor
) -> None:
    """SPEC 20: world_b's attempt naming world_a's attempt recording is refused (422) and
    nothing is stored; the gate refuses it too if one ever got past validation."""
    _opt_in(world_b.client, world_b.child_id)
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:correct")
    cid = str(uuid.uuid4())
    r = world_b.client.post(
        f"/api/sessions/{world_b.session_id}/attempts",
        json={"attempts": [attempt_body(cid, world_b.target_id, recording_key=key)]},
    )
    assert r.status_code == 422 and r.json()["code"] == "invalid_attempt_recording"
    db.expire_all()
    assert db.exec(select(Attempt).where(Attempt.client_id == uuid.UUID(cid))).first() is None

    planted = Attempt(
        client_id=uuid.uuid4(),
        session_id=world_b.session_id,
        target_id=world_b.target_id,
        word_id="key",
        activity_id="say_it",
        result="correct",
        scorer="parent",
        recording_key=key,
        created_at=NOW,
    )
    db.add(planted)
    db.commit()
    assert planted.id is not None
    assess_attempts(
        app.state.engine, app.state.reference, fake, app.state.settings.media_dir, [planted.id], NOW
    )
    db.expire_all()
    assert all(a.auto_suggestion is None for a in db.exec(select(Attempt)))


def _logged_without_traceback(caplog: pytest.LogCaptureFixture, name: str) -> None:
    records = [r for r in caplog.records if r.name == "app.auto_assist"]
    assert any(name in r.getMessage() for r in records), [r.getMessage() for r in records]
    for r in records:
        msg = r.getMessage()
        assert r.exc_info is None and "FAKE" not in msg and "key" not in msg
        assert "{" not in msg and "phonemes" not in msg and "close" not in msg  # no stored JSON


def test_a_child_deleted_mid_assessment_is_logged_without_details(
    app: FastAPI,
    world_a: World,
    db: Session,
    fake: FakeAssessor,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """SPEC 15: the child (and with it the attempt) goes while the assessor runs; the store
    fails, is logged by class name only, and nothing escapes the background task."""
    _opt_in(world_a.client, world_a.child_id)
    real = fake.assess

    def deleting(*args: Any, **kw: Any) -> AssessResult:
        with app.state.engine.begin() as conn:
            conn.execute(text("DELETE FROM child WHERE id = :id"), {"id": world_a.child_id})
        return real(*args, **kw)

    fake.assess = deleting  # type: ignore[method-assign]
    key = _upload(world_a.client, world_a.session_id, WEBM + b"FAKE:close")
    caplog.set_level(logging.WARNING, logger="app.auto_assist")
    _log(
        world_a.client,
        world_a.session_id,
        [attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)],
    )
    db.expire_all()
    assert db.exec(select(Attempt)).all() == []
    _logged_without_traceback(caplog, "StaleDataError")


def test_a_failed_store_does_not_stop_the_rest_of_the_batch(
    app: FastAPI,
    world_a: World,
    db: Session,
    fake: FakeAssessor,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _opt_in(world_a.client, world_a.child_id)
    first, second = str(uuid.uuid4()), str(uuid.uuid4())
    real = fake.assess
    calls: list[int] = []

    def deleting_first(*args: Any, **kw: Any) -> AssessResult:
        if not calls:
            with app.state.engine.begin() as conn:
                conn.execute(
                    text("DELETE FROM attempt WHERE client_id = :c"),
                    {"c": uuid.UUID(first).hex},
                )
        calls.append(1)
        return real(*args, **kw)

    fake.assess = deleting_first  # type: ignore[method-assign]
    keys = [_upload(world_a.client, world_a.session_id, WEBM + b"FAKE:close") for _ in range(2)]
    caplog.set_level(logging.WARNING, logger="app.auto_assist")
    _log(
        world_a.client,
        world_a.session_id,
        [
            attempt_body(first, world_a.target_id, recording_key=keys[0]),
            attempt_body(second, world_a.target_id, recording_key=keys[1]),
        ],
    )
    assert len(calls) == 2
    db.expire_all()
    assert db.exec(select(Attempt).where(Attempt.client_id == uuid.UUID(first))).first() is None
    kept = _attempt(db, second).auto_suggestion
    assert kept is not None and kept["result"] == "close"
    _logged_without_traceback(caplog, "StaleDataError")


# --- agreement ------------------------------------------------------------------------------

# The hand-worked case of tests/engine/test_agreement.py, twice over: n = 20, p_o = 0.7,
# kappa = 0.31 / 0.61.
HAND_CASE = (
    [("correct", "correct")] * 4
    + [("correct", "close")]
    + [("close", "correct")]
    + [("close", "close")] * 2
    + [("not_yet", "close")]
    + [("not_yet", "not_yet")]
) * 2


def _log_pairs(
    world: World, pairs: list[tuple[str, str]], session_id: int | None = None
) -> list[str]:
    sid = session_id or world.session_id
    keys = {
        r: _upload(world.client, sid, WEBM + f"FAKE:{r}".encode()) for r in {s for _, s in pairs}
    }
    ids = [str(uuid.uuid4()) for _ in pairs]
    _log(
        world.client,
        sid,
        [
            attempt_body(cid, world.target_id, result=parent, recording_key=keys[suggested])
            for cid, (parent, suggested) in zip(ids, pairs, strict=True)
        ],
    )
    return ids


def _agreement(client: TestClient, child_id: int, **params: str) -> dict[str, Any]:
    r = client.get(f"/api/children/{child_id}/auto-assist/agreement", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_agreement_before_anything_is_stored(world_a: World) -> None:
    out = _agreement(world_a.client, world_a.child_id)
    assert out["enabled"] is False and out["provider"] == "none" and out["ready"] is False
    assert out["n"] == 0 and out["min_pairs"] == MIN_PAIRS
    assert out["percent_agreement"] is None and out["kappa"] is None
    assert out["recent"] == []


def test_agreement_is_null_below_the_minimum(world_a: World, fake: FakeAssessor) -> None:
    _opt_in(world_a.client, world_a.child_id)
    _log_pairs(world_a, HAND_CASE[: MIN_PAIRS - 1])
    out = _agreement(world_a.client, world_a.child_id)
    assert out["enabled"] is True and out["provider"] == "fake" and out["ready"] is True
    assert out["n"] == MIN_PAIRS - 1
    assert out["percent_agreement"] is None and out["kappa"] is None
    # The suggestions themselves still show.
    assert len(out["recent"]) == MIN_PAIRS - 1


def test_agreement_numbers_at_the_minimum(world_a: World, fake: FakeAssessor) -> None:
    _opt_in(world_a.client, world_a.child_id)
    _log_pairs(world_a, HAND_CASE)
    out = _agreement(world_a.client, world_a.child_id)
    assert out["n"] == 20 and out["agreed"] == 14
    assert out["percent_agreement"] == pytest.approx(0.7)
    assert out["kappa"] == pytest.approx(0.31 / 0.61)
    assert out["counts"]["correct"] == {"correct": 8, "close": 2, "not_yet": 0}
    first = out["recent"][0]
    assert set(first) == {
        "attempt_id",
        "session_id",
        "created_at",
        "word_id",
        "word",
        "level",
        "parent_result",
        "suggested_result",
        "score",
    }
    assert first["word"] == "key" and first["level"] == "word"


def test_agreement_skips_attempts_without_a_suggestion(world_a: World, fake: FakeAssessor) -> None:
    # world_a's own attempt has no recording; turning the opt-in off keeps what was stored.
    _opt_in(world_a.client, world_a.child_id)
    _log_pairs(world_a, [("correct", "close")])
    _opt_in(world_a.client, world_a.child_id, False)
    _log_pairs(world_a, [("correct", "correct")])
    out = _agreement(world_a.client, world_a.child_id)
    assert out["enabled"] is False
    assert out["n"] == 1 and out["recent"][0]["suggested_result"] == "close"


def test_agreement_range(world_a: World, fake: FakeAssessor, clock: FakeClock) -> None:
    _opt_in(world_a.client, world_a.child_id)
    _log_pairs(world_a, [("correct", "correct")])
    clock.current = NOW + timedelta(days=3)
    later = _start(world_a.client, world_a.child_id)
    _log_pairs(world_a, [("close", "not_yet"), ("close", "close")], session_id=later)
    d0, d3 = NOW.date().isoformat(), (NOW + timedelta(days=3)).date().isoformat()
    assert _agreement(world_a.client, world_a.child_id)["n"] == 3
    assert _agreement(world_a.client, world_a.child_id, end=d0)["n"] == 1
    assert _agreement(world_a.client, world_a.child_id, start=d3)["n"] == 2
    out = _agreement(world_a.client, world_a.child_id, start=d3, end=d3, tz="America/New_York")
    assert out["n"] == 2 and out["tz"] == "America/New_York"
    # Newest first.
    assert _agreement(world_a.client, world_a.child_id)["recent"][0]["session_id"] == later


def test_agreement_range_errors(world_a: World) -> None:
    url = f"/api/children/{world_a.child_id}/auto-assist/agreement"
    r = world_a.client.get(url, params={"start": "2026-11-05", "end": "2026-11-01"})
    assert r.status_code == 422 and r.json()["code"] == "agreement_range_invalid"
    r = world_a.client.get(url, params={"tz": "Mars/Olympus"})
    assert r.status_code == 422 and r.json()["code"] == "unknown_timezone"


def test_agreement_other_household_is_not_found(world_a: World, world_b: World) -> None:
    r = world_b.client.get(f"/api/children/{world_a.child_id}/auto-assist/agreement")
    assert r.status_code == 404


def test_agreement_counts_only_this_child(world_a: World, fake: FakeAssessor) -> None:
    _opt_in(world_a.client, world_a.child_id)
    _log_pairs(world_a, [("correct", "correct")])
    sibling = create_child(world_a.client, name="Fakey Faker")
    assert _agreement(world_a.client, sibling["id"])["n"] == 0


# --- AC #2: nothing reaches kid mode ---------------------------------------------------------


def _keys(value: Any) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys(v)}
    return set()


def test_kid_mode_payloads_carry_no_auto_assist_fields(world_a: World, fake: FakeAssessor) -> None:
    c = world_a.client
    _opt_in(c, world_a.child_id)
    start = c.post(f"/api/children/{world_a.child_id}/sessions")
    assert start.status_code == 201
    sid = start.json()["id"]
    key = _upload(c, sid, WEBM + b"FAKE:not_yet")
    logged = c.post(
        f"/api/sessions/{sid}/attempts",
        json={"attempts": [attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)]},
    )
    got = c.get(f"/api/sessions/{sid}")
    ended = c.post(f"/api/sessions/{sid}/end")
    listed = c.get(f"/api/children/{world_a.child_id}/sessions")
    for r in (start, logged, got, ended, listed):
        assert r.status_code in (200, 201), r.text
        keys = _keys(r.json())
        assert not any("auto" in k or "assess" in k for k in keys), (r.url, keys)
    # ...while the suggestion was stored for the parent.
    assert _agreement(c, world_a.child_id)["n"] == 1
