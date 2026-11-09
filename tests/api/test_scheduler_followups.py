"""Scheduler, suggestion and session follow-ups (SPEC 10, 11; TASK-40): the history cutoff on
server-side facts, closes and approvals that race, Cycles' turns_done after a history reset,
and approving a Cycles "looks resolved" end to end. Every child here is fake."""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

import app.api.suggestions as suggestions_api
from app.api.sessions import close_session
from app.models import Child, LevelChange, PracticeSession, Suggestion, Target
from tests.api.conftest import NOW, FakeClock, attempt_body
from tests.api.test_scheduling import _cycles_child, _end, _k_child, _say, _start, _targets, _turn


def _say_at(c: TestClient, session: dict, tid: int, n: int, at: Any, **kw: Any) -> None:
    attempts = [
        attempt_body(str(uuid.uuid4()), tid, created_at=at.isoformat(), **kw) for _ in range(n)
    ]
    r = c.post(f"/api/sessions/{session['id']}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text


def _needs_more(c: TestClient, child_id: int, tid: int) -> int:
    return _targets(c, child_id)[tid]["progress"]["needs_more"]


# --- History cutoff on server-side facts (AC 1) -------------------------------------------------


def test_history_counts_a_new_sessions_tries_when_the_device_clock_is_behind(
    signed_in, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    clock.current = NOW + timedelta(hours=1)
    assert c.patch(f"/api/targets/{tid}", json={"level": "phrase"}).status_code == 200
    clock.current = NOW + timedelta(hours=2)
    s = _start(c, child_id)
    # The device thinks it is yesterday: still practice after the change.
    _say_at(c, s, tid, 12, NOW - timedelta(days=1), level="phrase")
    assert _needs_more(c, child_id, tid) == 8


def test_history_leaves_out_old_sessions_tries_when_the_device_clock_is_ahead(
    signed_in, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    # Made before the change, but the device clock reads tomorrow.
    _say_at(c, s, tid, 5, NOW + timedelta(days=1))
    clock.current = NOW + timedelta(hours=1)
    c.patch(f"/api/targets/{tid}", json={"level": "phrase"})
    clock.current = NOW + timedelta(hours=1, minutes=1)
    c.patch(f"/api/targets/{tid}", json={"level": "word"})
    assert _needs_more(c, child_id, tid) == 20
    # A late batch to the session from before the change belongs to the old level too.
    _say_at(c, s, tid, 3, NOW + timedelta(days=1))
    assert _needs_more(c, child_id, tid) == 20
    # A session started after the change counts.
    clock.current = NOW + timedelta(hours=2)
    s2 = _start(c, child_id)
    _say(c, s2, tid, ["correct"] * 4)
    assert _needs_more(c, child_id, tid) == 16


# --- close_session claims the close (AC 2) ------------------------------------------------------


def test_two_closes_of_one_session_evaluate_it_once(signed_in, app: FastAPI, db: Session) -> None:
    c, _ = signed_in()
    child_id, (t1, _t2) = _cycles_child(c)
    for _ in range(6):  # a full cycle: t1's and t2's first turns
        s = _start(c, child_id)
        _say(c, s, _turn(s), ["correct"] * 5)
        _end(c, s)
    s = _start(c, child_id)
    assert _turn(s) == t1
    _say(c, s, t1, ["correct"] * 5)  # cycle 2's probe: looks resolved
    # Two requests both read the session as open before either closes it.
    ref = app.state.reference
    with Session(app.state.engine) as one, Session(app.state.engine) as two:
        first = one.get(PracticeSession, s["id"])
        second = two.get(PracticeSession, s["id"])
        assert first is not None and second is not None
        assert first.ended_at is None and second.ended_at is None
        close_session(one, ref, first, NOW)
        one.commit()
        close_session(two, ref, second, NOW)
        two.commit()
        assert second.ended_at == first.ended_at
    child = db.get(Child, child_id)
    assert child is not None
    db.refresh(child)
    assert child.scheduler_state["sessions_in_turn"] == 1
    rows = db.exec(select(Suggestion)).all()
    assert [(r.kind, r.target_id, r.detail["session_id"]) for r in rows] == [
        ("resolved", t1, s["id"])
    ]
    # The end call afterwards finds it closed and lists the one suggestion.
    assert [x["id"] for x in _end(c, s)["suggestions"]] == [rows[0].id]


# --- Concurrent approvals (AC 7) ----------------------------------------------------------------


def test_concurrent_approvals_apply_once(
    signed_in, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    _say(c, s, tid, ["correct"] * 20)
    [sug] = _end(c, s)["suggestions"]
    real_claim = suggestions_api._claim
    seen: list[int] = []

    def racing_claim(dbs: Session, row: Suggestion, status: str, now: Any) -> None:
        # The other tab's approval lands after this request's checks passed.
        if not seen:
            seen.append(1)
            other = c.post(f"/api/suggestions/{sug['id']}/approve")
            assert other.status_code == 200, other.text
        real_claim(dbs, row, status, now)

    monkeypatch.setattr(suggestions_api, "_claim", racing_claim)
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "suggestion_resolved"
    changes = db.exec(select(LevelChange).where(LevelChange.target_id == tid)).all()
    assert [(ch.reason, ch.from_level, ch.to_level) for ch in changes] == [
        ("scheduler", "word", "phrase")
    ]
    assert _targets(c, child_id)[tid]["level"] == "phrase"
    row = db.get(Suggestion, sug["id"])
    assert row is not None and row.status == "approved"


def test_concurrent_dismiss_and_approve_apply_once(
    signed_in, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    _say(c, s, tid, ["correct"] * 20)
    [sug] = _end(c, s)["suggestions"]
    real_claim = suggestions_api._claim
    seen: list[int] = []

    def racing_claim(dbs: Session, row: Suggestion, status: str, now: Any) -> None:
        if not seen:
            seen.append(1)
            assert c.post(f"/api/suggestions/{sug['id']}/dismiss").status_code == 200
        real_claim(dbs, row, status, now)

    monkeypatch.setattr(suggestions_api, "_claim", racing_claim)
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert (r.status_code, r.json()["code"]) == (409, "suggestion_resolved")
    assert r.json()["params"]["status"] == "dismissed"
    assert db.exec(select(LevelChange).where(LevelChange.target_id == tid)).all() == []
    assert _targets(c, child_id)[tid]["level"] == "word"


# --- Cycles: turns_done resets with the history (AC 4) ------------------------------------------


def test_cycles_turns_done_resets_on_archive_and_reactivate(
    signed_in, db: Session, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, (t1, t2) = _cycles_child(c)
    for _ in range(3):  # t1's first turn: its probe was the baseline
        s = _start(c, child_id)
        assert _turn(s) == t1
        _say(c, s, t1, ["correct"] * 5)
        _end(c, s)
    target = db.get(Target, t1)
    assert target is not None
    db.refresh(target)
    assert target.scheduler_state["turns_done"] == 1
    clock.current = NOW + timedelta(hours=1)
    assert c.patch(f"/api/targets/{t1}", json={"status": "archived"}).status_code == 200
    clock.current = NOW + timedelta(hours=2)
    assert c.patch(f"/api/targets/{t1}", json={"status": "active"}).status_code == 200
    db.refresh(target)
    assert target.scheduler_state == {}
    clock.current = NOW + timedelta(hours=3)
    played = []
    for _ in range(4):  # t2's turn, then t1's first turn back
        s = _start(c, child_id)
        played.append(_turn(s))
        _say(c, s, played[-1], ["correct"] * 5)
        _end(c, s)
    assert played == [t2, t2, t2, t1]
    # t1's first probe back is a fresh baseline, not "looks resolved".
    assert db.exec(select(Suggestion)).all() == []


def test_a_manual_level_move_resets_cycles_target_state(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, (t1, _t2) = _cycles_child(c)
    for _ in range(3):
        s = _start(c, child_id)
        _say(c, s, _turn(s), ["correct"] * 5)
        _end(c, s)
    assert c.patch(f"/api/targets/{t1}", json={"level": "phrase"}).status_code == 200
    target = db.get(Target, t1)
    assert target is not None
    db.refresh(target)
    assert target.scheduler_state == {}


def test_a_session_open_across_a_level_change_still_counts_toward_the_turn(
    signed_in, db: Session, clock: FakeClock
) -> None:
    """The turn counts the session's own scored attempts on the turn's target, whatever the
    history cutoff: a level change mid-session leaves those attempts out of the probe window
    but the session still uses up the turn (SPEC 11 Cycles)."""
    c, _ = signed_in()
    child_id, (t1, _t2) = _cycles_child(c)
    s = _start(c, child_id)
    assert _turn(s) == t1
    clock.current = NOW + timedelta(minutes=5)
    assert c.patch(f"/api/targets/{t1}", json={"level": "phrase"}).status_code == 200
    _say(c, s, t1, ["correct"] * 5, level="phrase")
    _end(c, s)
    child = db.get(Child, child_id)
    assert child is not None
    db.refresh(child)
    assert child.scheduler_state["sessions_in_turn"] == 1
    target = db.get(Target, t1)
    assert target is not None
    db.refresh(target)
    assert "probe" not in (target.scheduler_state or {})  # the old session fills no probe


# --- Approving a Cycles "looks resolved" end to end (AC 9) --------------------------------------


def test_approving_cycles_looks_resolved_masters_the_target(
    signed_in, db: Session, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, (t1, t2) = _cycles_child(c)
    for _ in range(6):
        s = _start(c, child_id)
        _say(c, s, _turn(s), ["correct"] * 5)
        _end(c, s)
    s = _start(c, child_id)
    assert _turn(s) == t1
    _say(c, s, t1, ["correct", "correct", "correct", "correct", "close"])  # 90%
    [sug] = _end(c, s)["suggestions"]
    assert (sug["kind"], sug["target_id"], sug["status"]) == ("resolved", t1, "open")
    assert sug["detail"]["to_status"] == "mastered"
    assert (sug["detail"]["cycle"], sug["detail"]["accuracy"]) == (2, 0.9)
    clock.current = NOW + timedelta(minutes=30)
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "approved"
    assert out["resolved_at"].startswith("2026-11-05T12:30:00")
    target = c.get(f"/api/targets/{t1}").json()
    assert (target["status"], target["level"], target["progress"]) == ("mastered", "word", None)
    changes = c.get(f"/api/targets/{t1}/level-changes").json()
    assert [
        (ch["reason"], ch["from_level"], ch["to_level"], ch["from_status"], ch["to_status"])
        for ch in changes
    ] == [("scheduler", "word", "word", "active", "mastered")]
    assert c.get(f"/api/children/{child_id}/suggestions").json() == []
    # The rotation drops it: the next session is t2's, and approving again is 409.
    s = _start(c, child_id)
    assert _turn(s) == t2
    child = db.get(Child, child_id)
    assert child is not None
    db.refresh(child)
    assert child.scheduler_state["order"] == [str(t2)]
    again = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert (again.status_code, again.json()["code"]) == (409, "suggestion_resolved")
