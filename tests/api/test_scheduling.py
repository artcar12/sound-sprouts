"""Schedulers through the API (SPEC 10, 11, 20): planning at session start, evaluate on both end
paths, stored and deduplicated suggestions, persisted Cycles state, the target card's progress.
Every child here is fake."""

import uuid
from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Child, Suggestion
from tests.api.conftest import NOW, FakeClock, approve_k_goal, attempt_body, create_child
from tests.api.test_sound_models import _record

FRONTING = {"kind": "pattern", "process_id": "fronting", "phoneme_id": None, "position": None}
STOPPING = {"kind": "pattern", "process_id": "stopping", "phoneme_id": None, "position": None}


def _start(c: TestClient, child_id: int) -> dict:
    r = c.post(f"/api/children/{child_id}/sessions")
    assert r.status_code == 201, r.text
    return r.json()


def _say(c: TestClient, session: dict, target_id: int, results: list[str], **kw: Any) -> None:
    attempts = [attempt_body(str(uuid.uuid4()), target_id, result=r, **kw) for r in results]
    r = c.post(f"/api/sessions/{session['id']}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text


def _end(c: TestClient, session: dict) -> dict:
    r = c.post(f"/api/sessions/{session['id']}/end")
    assert r.status_code == 200, r.text
    return r.json()


def _targets(c: TestClient, child_id: int) -> dict[int, dict]:
    return {t["id"]: t for t in c.get(f"/api/children/{child_id}/targets").json()}


def _k_child(c: TestClient) -> tuple[int, int]:
    child = create_child(c)
    goal = approve_k_goal(c, child["id"])
    return child["id"], goal["target_ids"][0]


def test_level_up_is_stored_and_returned_on_end(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    _say(c, s, tid, ["correct"] * 16 + ["not_yet"] * 4)
    summary = _end(c, s)
    [sug] = summary["suggestions"]
    assert (sug["kind"], sug["target_id"], sug["status"]) == ("level_up", tid, "open")
    assert sug["detail"] == {
        "from_level": "word",
        "to_level": "phrase",
        "accuracy": 0.8,
        "attempts": 20,
        "session_id": s["id"],
    }
    assert sug["created_at"].startswith("2026-11-05T12:00:00")
    # Never applied by itself.
    assert _targets(c, child_id)[tid]["level"] == "word"
    # Ending again returns the same summary and stores nothing more.
    assert _end(c, s) == summary
    assert len(db.exec(select(Suggestion)).all()) == 1


def test_auto_close_on_next_start_evaluates_too(signed_in, db: Session, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    _say(c, s, tid, ["correct"] * 20)
    clock.current = NOW + timedelta(hours=2)
    _start(c, child_id)  # the tab was closed: no end arrived
    rows = db.exec(select(Suggestion)).all()
    assert [(r.kind, r.detail["session_id"]) for r in rows] == [("level_up", s["id"])]
    # The late end of the first session finds it closed and lists the same suggestion.
    late = _end(c, s)
    assert [x["id"] for x in late["suggestions"]] == [rows[0].id]
    assert len(db.exec(select(Suggestion)).all()) == 1


def test_identical_open_suggestions_dont_pile_up(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    first = _start(c, child_id)
    _say(c, first, tid, ["correct"] * 20)
    assert len(_end(c, first)["suggestions"]) == 1
    second = _start(c, child_id)
    _say(c, second, tid, ["correct"] * 20)
    assert _end(c, second)["suggestions"] == []  # still open from the first session
    assert len(db.exec(select(Suggestion)).all()) == 1
    # Once it is no longer open (here closed as stale), a new one may be raised. A dismissed
    # one is not raised again until a level change (test_suggestions.py, SPEC 11).
    row = db.exec(select(Suggestion)).one()
    row.status = "stale"
    db.add(row)
    db.commit()
    third = _start(c, child_id)
    _say(c, third, tid, ["correct"] * 5)
    assert [x["kind"] for x in _end(c, third)["suggestions"]] == ["level_up"]


def test_target_card_shows_needs_n_more_tries(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    target = _targets(c, child_id)[tid]
    assert target["progress"] == {
        "needs_more": 20,
        "window_attempts": 20,
        "accuracy": None,
        "in_turn": None,
        "cycle": None,
    }
    s = _start(c, child_id)
    _say(c, s, tid, ["correct", "close", "not_yet", "correct", "correct"])
    _say(c, s, tid, [None] * 4, activity_id="listening")  # exposures are not tries
    progress = _targets(c, child_id)[tid]["progress"]
    assert (progress["needs_more"], progress["accuracy"]) == (15, 0.7)
    assert c.get(f"/api/targets/{tid}").json()["progress"]["needs_more"] == 15
    # A manual level change starts the window again, even back at the same level later.
    clock.current = NOW + timedelta(minutes=5)
    r = c.patch(f"/api/targets/{tid}", json={"level": "phrase"})
    assert r.status_code == 200, r.text
    assert r.json()["progress"]["needs_more"] == 20
    clock.current = NOW + timedelta(minutes=6)
    c.patch(f"/api/targets/{tid}", json={"level": "word"})
    assert _targets(c, child_id)[tid]["progress"]["needs_more"] == 20
    changes = c.get(f"/api/targets/{tid}/level-changes").json()
    assert [ch["reason"] for ch in changes] == ["manual", "manual"]
    # Not worked out for a target that isn't active.
    c.patch(f"/api/targets/{tid}", json={"status": "archived"})
    assert _targets(c, child_id)[tid]["progress"] is None


def test_step_back_from_word_needs_a_syllable_model(signed_in, db: Session) -> None:
    c, household_id = signed_in()
    child_id, tid = _k_child(c)
    s = _start(c, child_id)
    _say(c, s, tid, ["not_yet"] * 20)
    assert _end(c, s)["suggestions"] == []  # no model: the step back is skipped
    _record(c, household_id, "model:syllable:k:key")
    s = _start(c, child_id)
    _say(c, s, tid, ["not_yet"])
    [sug] = _end(c, s)["suggestions"]
    assert (sug["kind"], sug["detail"]["to_level"]) == ("step_back", "syllable")


def test_minimal_pairs_never_suggests_a_level_it_cant_run(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    tid = approve_k_goal(c, child["id"], **FRONTING)["target_ids"][0]
    s = _start(c, child["id"])
    _say(c, s, tid, ["correct"] * 20, activity_id="minimal_pairs")
    [sug] = _end(c, s)["suggestions"]
    assert sug["kind"] == "level_up"
    assert (sug["detail"]["to_level"], sug["detail"]["to_status"]) == (None, "mastered")


def _cycles_child(c: TestClient) -> tuple[int, list[int]]:
    child = create_child(c, approach_id="cycles")
    r = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [FRONTING, STOPPING]},
    )
    assert r.status_code == 201, r.text
    goal = c.post(f"/api/goals/{r.json()['id']}/approve").json()
    return child["id"], goal["target_ids"]


def _turn(s: dict) -> int:
    targets = {int(r["target_id"]) for r in s["rounds"]}
    assert len(targets) == 1
    return targets.pop()


def test_cycles_rotates_through_sessions_and_persists_its_state(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, (t1, t2) = _cycles_child(c)
    played = []
    for _ in range(7):
        s = _start(c, child_id)
        assert [r["activity_id"] for r in s["rounds"]] == ["listening", "say_it", "listening"]
        tid = _turn(s)
        played.append(tid)
        _say(c, s, tid, ["correct"] * 5)
        _end(c, s)
    assert played == [t1, t1, t1, t2, t2, t2, t1]
    child = db.get(Child, child_id)
    db.refresh(child)
    assert child.scheduler_state["cycle"] == 2
    assert child.scheduler_state["order"] == [str(t1), str(t2)]
    assert child.scheduler_state["turn"] == str(t1)
    cards = _targets(c, child_id)
    assert (cards[t1]["progress"]["in_turn"], cards[t2]["progress"]["in_turn"]) == (True, False)
    assert cards[t1]["progress"]["cycle"] == 2
    # Session 7 opened cycle 2 with t1's probe at 100%: looks resolved, stored once.
    rows = db.exec(select(Suggestion)).all()
    assert [(r.kind, r.target_id) for r in rows] == [("resolved", t1)]
    assert rows[0].detail["to_status"] == "mastered"


def test_cycles_counts_auto_closed_sessions(signed_in) -> None:
    c, _ = signed_in()
    child_id, (t1, t2) = _cycles_child(c)
    played = []
    for _ in range(4):
        s = _start(c, child_id)  # closes the previous one, which runs evaluate
        played.append(_turn(s))
        _say(c, s, played[-1], ["correct"])
    assert played == [t1, t1, t1, t2]


def test_approach_change_resets_the_rotation(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, _ids = _cycles_child(c)
    for _ in range(2):
        s = _start(c, child_id)
        _say(c, s, _turn(s), ["correct"])
        _end(c, s)
    r = c.post(f"/api/children/{child_id}/approach", json={"approach_id": "minimal_pairs"})
    assert r.status_code == 200, r.text
    child = db.get(Child, child_id)
    db.refresh(child)
    assert child.scheduler_state == {}
