"""Auto-assist scoring (SPEC 15, TASK-20): the opt-in, the gate, stored suggestions, the
agreement route and that nothing of it reaches kid mode. The fake assessor stands in for a
cloud provider; no test makes a network call. Every child here is obviously fake."""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auto_assist import MIN_PAIRS
from app.models import Attempt, MediaFile
from app.speech.assess import AssessResult, ExpectedSpeech, FakeAssessor, NoneAssessor
from tests.api.conftest import NOW, PNG, WEBM, FakeClock, World, attempt_body, create_child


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


@pytest.mark.parametrize("case", ["no_recording", "word_recording", "exposure", "auto_scorer"])
def test_only_parent_scored_attempts_with_the_childs_recording_are_assessed(
    case: str, world_a: World, db: Session, fake: FakeAssessor
) -> None:
    _opt_in(world_a.client, world_a.child_id)
    cid = str(uuid.uuid4())
    body = attempt_body(cid, world_a.target_id)
    if case == "word_recording":  # a parent's model recording is never sent to an assessor
        body["recording_key"] = world_a.recording_key
    elif case == "exposure":
        key = _upload(world_a.client, world_a.session_id)
        body |= {"activity_id": "listening", "result": None, "scorer": None, "recording_key": key}
    elif case == "auto_scorer":
        body |= {"scorer": "auto", "recording_key": _upload(world_a.client, world_a.session_id)}
    _log(world_a.client, world_a.session_id, [body])
    assert _attempt(db, cid).auto_suggestion is None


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
