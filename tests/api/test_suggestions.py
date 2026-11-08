"""Suggestions: list, approve, dismiss and the storing rules (SPEC 6, 10, 11, 12; TASK-13).

Household isolation, login and CSRF for the new routes are also covered by the route-table
sweeps in test_isolation.py (World holds a suggestion). Every child here is fake; the LLM is a
replay of hand-written replies.
"""

from datetime import timedelta
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.llm import LLMClient, ReplayCompletion
from app.models import LevelChange, Suggestion
from tests.api.conftest import NOW, FakeClock, approve_k_goal, create_child
from tests.api.test_confusion_analysis import add, labels
from tests.api.test_scheduling import _end, _k_child, _say, _start, _targets
from tests.api.test_sound_models import _record


def _level_up(c: TestClient, child_id: int, tid: int, results: list[str] | None = None) -> dict:
    s = _start(c, child_id)
    _say(c, s, tid, results or ["correct"] * 20)
    [sug] = _end(c, s)["suggestions"]
    return sug


def _list(c: TestClient, child_id: int, **query: Any) -> list[dict]:
    r = c.get(f"/api/children/{child_id}/suggestions", params=query)
    assert r.status_code == 200, r.text
    return r.json()


def _act(c: TestClient, sid: int, action: str, status: int = 200) -> dict:
    r = c.post(f"/api/suggestions/{sid}/{action}")
    assert r.status_code == status, r.text
    return r.json()


def test_both_evaluate_paths_feed_the_list(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    assert _list(c, child_id) == []
    # Explicit end.
    first = _level_up(c, child_id, tid)
    assert [(s["id"], s["kind"], s["status"]) for s in _list(c, child_id)] == [
        (first["id"], "level_up", "open")
    ]
    assert _list(c, child_id)[0]["resolved_at"] is None
    # Auto-close on the next start (a second child, so nothing is deduplicated away).
    other = create_child(c)["id"]
    other_tid = approve_k_goal(c, other)["target_ids"][0]
    s = _start(c, other)
    _say(c, s, other_tid, ["correct"] * 20)
    clock.current = NOW + timedelta(hours=1)
    _start(c, other)  # no end arrived for s
    [listed] = _list(c, other)
    assert (listed["kind"], listed["target_id"], listed["detail"]["session_id"]) == (
        "level_up",
        other_tid,
        s["id"],
    )
    # Each child sees only its own.
    assert [x["id"] for x in _list(c, child_id)] == [first["id"]]


def test_approve_applies_with_a_scheduler_level_change_and_resets_the_window(
    signed_in, db: Session, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    assert _targets(c, child_id)[tid]["progress"]["needs_more"] == 0
    clock.current = NOW + timedelta(minutes=10)
    out = _act(c, sug["id"], "approve")
    assert out["status"] == "approved"
    assert out["resolved_at"].startswith("2026-11-05T12:10:00")
    target = _targets(c, child_id)[tid]
    assert target["level"] == "phrase"
    assert target["progress"]["needs_more"] == 20  # the window starts again at phrase
    changes = c.get(f"/api/targets/{tid}/level-changes").json()
    assert [
        (ch["reason"], ch["from_level"], ch["to_level"], ch["to_status"]) for ch in changes
    ] == [("scheduler", "word", "phrase", None)]
    assert _list(c, child_id) == []
    assert [s["status"] for s in _list(c, child_id, include_resolved=True)] == ["approved"]


def test_approve_to_mastered_marks_the_target_mastered(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    goal = approve_k_goal(
        c, child["id"], kind="pattern", process_id="fronting", phoneme_id=None, position=None
    )
    tid = goal["target_ids"][0]
    s = _start(c, child["id"])
    _say(c, s, tid, ["correct"] * 20, activity_id="minimal_pairs")
    [sug] = _end(c, s)["suggestions"]
    assert (sug["detail"]["to_level"], sug["detail"]["to_status"]) == (None, "mastered")
    _act(c, sug["id"], "approve")
    assert _targets(c, child["id"])[tid]["status"] == "mastered"
    [ch] = c.get(f"/api/targets/{tid}/level-changes").json()
    assert (ch["reason"], ch["from_level"], ch["to_level"]) == ("scheduler", "word", "word")
    assert (ch["from_status"], ch["to_status"]) == ("active", "mastered")


def test_dismiss_records_resolved_at_and_already_resolved_is_409(
    signed_in, clock: FakeClock
) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    clock.current = NOW + timedelta(minutes=3)
    out = _act(c, sug["id"], "dismiss")
    assert (out["status"], out["resolved_at"][:19]) == ("dismissed", "2026-11-05T12:03:00")
    assert _targets(c, child_id)[tid]["level"] == "word"  # nothing applied
    for action in ("approve", "dismiss"):
        r = c.post(f"/api/suggestions/{sug['id']}/{action}")
        assert r.status_code == 409, r.text
        assert (r.json()["code"], r.json()["params"]) == (
            "suggestion_resolved",
            {"status": "dismissed"},
        )
    assert c.get(f"/api/targets/{tid}/level-changes").json() == []


def test_approving_twice_is_409(signed_in) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    _act(c, sug["id"], "approve")
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert (r.status_code, r.json()["code"]) == (409, "suggestion_resolved")
    assert len(c.get(f"/api/targets/{tid}/level-changes").json()) == 1


def test_stale_approval_is_409_and_closes_it(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    # The level moved underneath it some other way (here straight in the database, so the
    # manual-change rule below doesn't close it first).
    from app.models import Target

    row = db.get(Target, tid)
    assert row is not None
    row.level = "sentence"
    db.add(row)
    db.commit()
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "suggestion_stale"
    db.expire_all()
    stored = db.get(Suggestion, sug["id"])
    assert stored is not None and stored.status == "stale" and stored.resolved_at is not None
    assert c.get(f"/api/targets/{tid}/level-changes").json() == []


def test_approval_to_a_level_that_cant_run_is_409_and_stays_open(signed_in, db: Session) -> None:
    c, household_id = signed_in()
    child_id, tid = _k_child(c)
    model = _record(c, household_id, "model:syllable:k:ka")
    s = _start(c, child_id)
    _say(c, s, tid, ["not_yet"] * 20)
    [sug] = _end(c, s)["suggestions"]
    assert (sug["kind"], sug["detail"]["to_level"]) == ("step_back", "syllable")
    # The syllable model is deleted before the parent approves.
    r = c.delete(f"/api/households/{household_id}/recordings/{model['id']}")
    assert r.status_code == 204, r.text
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "needs_recording"
    assert [x["status"] for x in _list(c, child_id)] == ["open"]
    assert _targets(c, child_id)[tid]["level"] == "word"


def test_manual_change_closes_open_suggestions_as_stale(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    clock.current = NOW + timedelta(minutes=5)
    r = c.patch(f"/api/targets/{tid}", json={"level": "sentence"})
    assert r.status_code == 200, r.text
    assert _list(c, child_id) == []
    [closed] = _list(c, child_id, include_resolved=True)
    assert (closed["id"], closed["status"]) == (sug["id"], "stale")
    assert closed["resolved_at"][:19] == "2026-11-05T12:05:00"
    r = c.post(f"/api/suggestions/{sug['id']}/approve")
    assert (r.status_code, r.json()["params"]) == (409, {"status": "stale"})
    # A PATCH that changes nothing logs nothing and closes nothing.
    s = _start(c, child_id)
    _say(c, s, tid, ["not_yet"] * 20, level="sentence")
    [sug2] = _end(c, s)["suggestions"]
    assert (sug2["kind"], sug2["detail"]["to_level"]) == ("step_back", "phrase")
    c.patch(f"/api/targets/{tid}", json={"level": "sentence"})
    assert [x["id"] for x in _list(c, child_id)] == [sug2["id"]]


def test_approach_change_closes_the_childs_open_suggestions(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    _level_up(c, child_id, tid)
    clock.current = NOW + timedelta(minutes=5)
    r = c.post(
        f"/api/children/{child_id}/approach",
        json={"approach_id": "cycles", "archive_unsupported": True},
    )
    assert r.status_code == 200, r.text
    assert _list(c, child_id) == []
    assert [x["status"] for x in _list(c, child_id, include_resolved=True)] == ["stale"]


def test_a_newer_suggestion_closes_an_older_one_for_the_same_target(
    signed_in, clock: FakeClock
) -> None:
    c, household_id = signed_in()
    child_id, tid = _k_child(c)
    _record(c, household_id, "model:syllable:k:ka")  # so a step back to syllable can run
    up = _level_up(c, child_id, tid)
    clock.current = NOW + timedelta(minutes=5)
    s = _start(c, child_id)
    _say(c, s, tid, ["not_yet"] * 20)  # the last 20 tries now fall below the step-back line
    [back] = _end(c, s)["suggestions"]
    assert (back["kind"], back["detail"]["to_level"]) == ("step_back", "syllable")
    listed = _list(c, child_id, include_resolved=True)
    by_id = {x["id"]: x for x in listed}
    assert by_id[up["id"]]["status"] == "stale"
    assert [x["id"] for x in _list(c, child_id)] == [back["id"]]


def test_dismissed_is_not_raised_again_until_a_level_change(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child_id, tid = _k_child(c)
    sug = _level_up(c, child_id, tid)
    _act(c, sug["id"], "dismiss")
    s = _start(c, child_id)
    _say(c, s, tid, ["correct"] * 5)
    assert _end(c, s)["suggestions"] == []  # accuracy is still high, but the parent said no
    assert _list(c, child_id) == []
    # After a level change (and back), the same move may be suggested again.
    clock.current = NOW + timedelta(minutes=5)
    c.patch(f"/api/targets/{tid}", json={"level": "phrase"})
    clock.current = NOW + timedelta(minutes=6)
    c.patch(f"/api/targets/{tid}", json={"level": "word"})
    again = _level_up(c, child_id, tid)
    assert again["id"] != sug["id"] and again["detail"]["to_level"] == "phrase"


def test_cross_household_suggestions_are_not_found(signed_in, db: Session) -> None:
    a, _ = signed_in("alpha")
    child_id, tid = _k_child(a)
    sug = _level_up(a, child_id, tid)
    b, _ = signed_in("bravo")
    assert b.get(f"/api/children/{child_id}/suggestions").status_code == 404
    for action in ("approve", "dismiss"):
        r = b.post(f"/api/suggestions/{sug['id']}/{action}")
        assert r.status_code == 404, r.text
        assert "Testy" not in r.text
    assert b.post("/api/suggestions/999999/approve").status_code == 404
    db.expire_all()
    stored = db.get(Suggestion, sug["id"])
    assert stored is not None and stored.status == "open"
    assert db.exec(select(LevelChange)).all() == []


# --- mention_to_slp from the confusion analysis (SPEC 12) -------------------------------------


def _replay(app: FastAPI, *replies: str) -> None:
    settings = app.state.settings.model_copy(update={"llm_model": "replay/model"})
    app.state.llm = LLMClient(settings, ReplayCompletion(replies))


def _cookie_log(c: TestClient, child_id: int, forms: tuple[str, ...]) -> None:
    for heard in forms:
        add(c, child_id, "cookie", heard)


def _run(c: TestClient, app: FastAPI, child_id: int, entries: int) -> dict:
    _replay(app, labels(*[([], []) for _ in range(entries)]))
    r = c.post(f"/api/children/{child_id}/confusion/analysis")
    assert r.status_code == 201, r.text
    return r.json()


def test_analysis_stores_mention_to_slp_once(signed_in, app: FastAPI, db: Session) -> None:
    app.state.cmudict = None
    c, _ = signed_in()
    child_id = create_child(c)["id"]
    _cookie_log(c, child_id, ("tootie", "tookie", "cootie"))
    out = _run(c, app, child_id, 3)
    [sug] = _list(c, child_id)
    assert (sug["kind"], sug["target_id"], sug["status"]) == ("mention_to_slp", None, "open")
    assert sug["detail"] == {
        "from_level": None,
        "to_level": None,
        "analysis_id": out["id"],
        "code": "mention_to_slp",
        "params": {"words": 1},
        "text": out["mention_to_slp"]["text"],
        "words": ["cookie"],
    }
    # Looking again while it is open stores no copy.
    _run(c, app, child_id, 3)
    assert len(_list(c, child_id)) == 1
    # Approving only records it (nothing to apply), and the same words don't raise it again.
    approved = _act(c, sug["id"], "approve")
    assert approved["status"] == "approved" and approved["resolved_at"] is not None
    _run(c, app, child_id, 3)
    assert _list(c, child_id) == []
    # A newly inconsistent word does.
    for heard in ("bar", "dar", "gar"):
        add(c, child_id, "car", heard)
    _run(c, app, child_id, 6)
    [again] = _list(c, child_id)
    assert again["detail"]["words"] == ["car", "cookie"]
    assert db.exec(select(LevelChange)).all() == []


def test_analysis_without_inconsistency_stores_nothing(signed_in, app: FastAPI) -> None:
    app.state.cmudict = None
    c, _ = signed_in()
    child_id = create_child(c)["id"]
    _cookie_log(c, child_id, ("tootie", "tootie"))
    _run(c, app, child_id, 2)
    assert _list(c, child_id, include_resolved=True) == []


def test_dismissed_mention_to_slp(signed_in, app: FastAPI) -> None:
    app.state.cmudict = None
    c, _ = signed_in()
    child_id = create_child(c)["id"]
    _cookie_log(c, child_id, ("tootie", "tookie", "cootie"))
    _run(c, app, child_id, 3)
    [sug] = _list(c, child_id)
    assert _act(c, sug["id"], "dismiss")["status"] == "dismissed"
    _act(c, sug["id"], "approve", status=409)
    _run(c, app, child_id, 3)
    assert _list(c, child_id) == []
