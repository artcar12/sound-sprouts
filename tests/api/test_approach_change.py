"""Approach change (SPEC 7, 9, 11; TASK-14): every rule of section 7 through the API.

Earlier tests in test_children.py cover the basic keep/archive flow, the next-lower level move
and reactivation; test_sound_models.py a level that loses its recording; test_suggestions.py
that a switch closes the child's open suggestions. Every child here is fake.
"""

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Child, LevelChange, Suggestion, Target
from tests.api.conftest import NOW, FakeClock, approve_k_goal, create_child
from tests.api.test_scheduling import FRONTING, STOPPING, _end, _say, _start
from tests.api.test_sound_models import _draft, _record


def _switch(c: TestClient, child_id: int, approach_id: str, **body) -> dict:
    r = c.post(f"/api/children/{child_id}/approach", json={"approach_id": approach_id} | body)
    assert r.status_code == 200, r.text
    return r.json()


def _preview(c: TestClient, child_id: int, approach_id: str) -> dict:
    r = c.get(f"/api/children/{child_id}/approach-change", params={"approach_id": approach_id})
    assert r.status_code == 200, r.text
    return r.json()


def _changes(db: Session, target_id: int) -> list[LevelChange]:
    return list(
        db.exec(
            select(LevelChange).where(LevelChange.target_id == target_id).order_by(LevelChange.id)  # type: ignore[arg-type]
        )
    )


def _open_suggestion(db: Session, child_id: int, target_id: int | None, **kw) -> int:
    row = Suggestion(
        child_id=child_id,
        target_id=target_id,
        kind=kw.pop("kind", "level_up"),
        detail=kw.pop("detail", {"from_level": "word", "to_level": "phrase"}),
        status="open",
        created_at=NOW,
    )
    db.add(row)
    db.commit()
    assert row.id is not None
    return row.id


def test_kept_targets_keep_level_and_status_and_start_their_state_again(
    signed_in, db: Session
) -> None:
    """Every kept target, active or mastered, keeps its level and status; its scheduler state
    and the child's are reset; each gets exactly one LevelChange(approach_change)."""
    c, _ = signed_in()
    child = create_child(c)  # traditional
    active = approve_k_goal(c, child["id"])["target_ids"][0]
    learned = approve_k_goal(c, child["id"], phoneme_id="g")["target_ids"][0]
    assert c.patch(f"/api/targets/{learned}", json={"status": "mastered"}).status_code == 200
    for tid in (active, learned):
        t = db.get(Target, tid)
        t.scheduler_state = {"probe": {"judged": True}}
        db.add(t)
    row = db.get(Child, child["id"])
    row.scheduler_state = {"order": [active], "turn": 0}
    db.add(row)
    db.commit()

    preview = _preview(c, child["id"], "minimal_pairs")
    assert {t["id"] for t in preview["kept"]} == {active, learned}
    assert preview["level_moves"] == [] and preview["unsupported"] == []
    _switch(c, child["id"], "minimal_pairs")

    db.expire_all()
    assert db.get(Child, child["id"]).scheduler_state == {}
    for tid, status in ((active, "active"), (learned, "mastered")):
        t = db.get(Target, tid)
        assert (t.level, t.status, t.scheduler_state) == ("word", status, {})
        last = _changes(db, tid)[-1]
        assert (last.reason, last.from_level, last.to_level) == ("approach_change", "word", "word")
        assert (last.from_status, last.to_status) == (None, None)
        assert sum(x.reason == "approach_change" for x in _changes(db, tid)) == 1


def test_a_level_with_nothing_lower_moves_to_the_next_higher(signed_in, db: Session) -> None:
    """Nearest runnable level: the next lower one, else the next higher. Isolation has nothing
    below it, and minimal pairs runs word only, so the target moves up to word; the preview
    lists the old and new level, and the LevelChange records both."""
    c, household_id = signed_in()
    child = create_child(c)  # traditional
    _record(c, household_id, "model:isolation:k:kkk")
    tid = approve_k_goal(c, child["id"], level="isolation")["target_ids"][0]
    assert db.get(Target, tid).level == "isolation"

    preview = _preview(c, child["id"], "minimal_pairs")
    assert preview["level_moves"] == [
        {"target_id": tid, "from_level": "isolation", "to_level": "word"}
    ]
    assert [t["level"] for t in preview["kept"]] == ["isolation"]  # still the old level
    assert db.get(Target, tid).level == "isolation"  # a preview changes nothing

    _switch(c, child["id"], "minimal_pairs")
    db.expire_all()
    assert db.get(Target, tid).level == "word"
    [change] = [x for x in _changes(db, tid) if x.reason == "approach_change"]
    assert (change.from_level, change.to_level) == ("isolation", "word")


def test_unsupported_targets_need_confirmation_and_nothing_changes_until_then(
    signed_in, db: Session
) -> None:
    """409 approach_change_confirm with the count while unsupported targets exist; nothing is
    written. Confirmed, they are archived and their open suggestions close as stale; a
    mention_to_slp has no target and stays open."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    kept = approve_k_goal(c, child["id"])["target_ids"][0]
    pattern = approve_k_goal(c, child["id"], **FRONTING)["target_ids"][0]
    t = db.get(Target, pattern)
    t.scheduler_state = {"probe": {"judged": True}}
    db.add(t)
    db.commit()
    on_kept = _open_suggestion(db, child["id"], kept)
    on_pattern = _open_suggestion(
        db, child["id"], pattern, detail={"from_level": "word", "to_level": None}
    )
    mention = _open_suggestion(
        db, child["id"], None, kind="mention_to_slp", detail={"from_level": None, "to_level": None}
    )

    preview = _preview(c, child["id"], "traditional")
    assert [t["id"] for t in preview["unsupported"]] == [pattern]
    assert [t["id"] for t in preview["kept"]] == [kept]

    for body in ({}, {"archive_unsupported": False}):
        r = c.post(
            f"/api/children/{child['id']}/approach", json={"approach_id": "traditional"} | body
        )
        assert r.status_code == 409
        assert r.json()["code"] == "approach_change_confirm"
        assert r.json()["params"] == {"count": 1, "approach": "traditional"}
    db.expire_all()
    assert db.get(Child, child["id"]).approach_id == "minimal_pairs"
    assert db.exec(select(LevelChange)).all() == []
    assert db.get(Target, pattern).status == "active"
    assert all(db.get(Suggestion, s).status == "open" for s in (on_kept, on_pattern, mention))

    _switch(c, child["id"], "traditional", archive_unsupported=True)
    db.expire_all()
    assert db.get(Target, pattern).status == "archived"
    assert db.get(Target, pattern).scheduler_state == {}  # every LevelChange resets it (11)
    assert db.get(Target, kept).status == "active"
    for sid in (on_kept, on_pattern):
        s = db.get(Suggestion, sid)
        assert s.status == "stale" and s.resolved_at is not None
    m = db.get(Suggestion, mention)
    assert (m.status, m.resolved_at) == ("open", None)


def test_a_draft_from_the_old_approach_cannot_be_approved(signed_in) -> None:
    """Goals can't approve a kind the approach doesn't list, also when the draft was made
    under the previous approach."""
    c, _ = signed_in()
    child = create_child(c, approach_id="cycles")
    draft = _draft(c, child["id"], FRONTING)
    _switch(c, child["id"], "traditional")  # no targets yet, nothing to confirm
    r = c.post(f"/api/goals/{draft['id']}/approve")
    assert r.status_code == 422
    assert r.json()["code"] == "kind_not_in_approach"
    assert r.json()["params"]["approach"] == "traditional"
    assert c.get(f"/api/children/{child['id']}/targets").json() == []
    # Nor can a new draft pick it under traditional.
    r = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [FRONTING]})
    assert (r.status_code, r.json()["code"]) == (422, "kind_not_in_approach")


def test_unknown_or_unchanged_approach(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    for r in (
        c.get(f"/api/children/{child['id']}/approach-change", params={"approach_id": "nope"}),
        c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "nope"}),
    ):
        assert r.status_code == 422
        assert r.json()["code"] == "unknown_approach"
    # Switching to the approach it already has is a no-op: nothing reset, nothing logged.
    assert _switch(c, child["id"], "traditional")["approach"]["id"] == "traditional"
    assert db.exec(select(LevelChange)).all() == []


def test_another_households_child_is_not_found(signed_in, db: Session) -> None:
    a, _ = signed_in("alpha")
    child = create_child(a, approach_id="minimal_pairs")
    approve_k_goal(a, child["id"], **FRONTING)
    b, _ = signed_in("bravo")
    r = b.get(f"/api/children/{child['id']}/approach-change", params={"approach_id": "cycles"})
    assert r.status_code == 404
    for archive in (False, True):
        r = b.post(
            f"/api/children/{child['id']}/approach",
            json={"approach_id": "traditional", "archive_unsupported": archive},
        )
        assert r.status_code == 404, r.text
        assert "Testy" not in r.text
    db.expire_all()
    assert db.get(Child, child["id"]).approach_id == "minimal_pairs"
    assert db.exec(select(LevelChange)).all() == []
    assert {t.status for t in db.exec(select(Target))} == {"active"}


def test_the_next_session_plans_with_the_new_approach(signed_in) -> None:
    """Minimal pairs (accuracy) plans every target; after a switch to Cycles the next start
    plans one target's turn with the Cycles template."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    first = approve_k_goal(c, child["id"], **FRONTING)["target_ids"][0]
    second = approve_k_goal(c, child["id"], **STOPPING)["target_ids"][0]
    s = _start(c, child["id"])
    assert {r["activity_id"] for r in s["rounds"]} == {"listening", "minimal_pairs"}
    assert {int(r["target_id"]) for r in s["rounds"]} == {first, second}
    _end(c, s)

    _switch(c, child["id"], "cycles")
    s = _start(c, child["id"])
    assert [r["activity_id"] for r in s["rounds"]] == ["listening", "say_it", "listening"]
    assert {int(r["target_id"]) for r in s["rounds"]} == {first}  # the turn starts at the oldest


def test_practice_before_the_switch_does_not_count_after_it(
    signed_in, clock: FakeClock, db: Session
) -> None:
    """History restarts at the switch's LevelChange: a session that closes after the switch
    judges none of the tries made before it."""
    c, _ = signed_in()
    child = create_child(c)  # traditional
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    s = _start(c, child["id"])
    _say(c, s, tid, ["correct"] * 20)
    clock.current = NOW + timedelta(minutes=5)
    _switch(c, child["id"], "minimal_pairs")
    assert _end(c, s)["suggestions"] == []
    assert db.exec(select(Suggestion)).all() == []
    progress = c.get(f"/api/targets/{tid}").json()["progress"]
    assert progress["needs_more"] == 20


def test_a_switch_lets_a_dismissed_suggestion_be_raised_again(signed_in, clock: FakeClock) -> None:
    """Dismissed stays dismissed until the target's next LevelChange; the switch logs one."""
    c, _ = signed_in()
    child = create_child(c)  # traditional
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    s = _start(c, child["id"])
    _say(c, s, tid, ["correct"] * 20)
    [sug] = _end(c, s)["suggestions"]
    assert c.post(f"/api/suggestions/{sug['id']}/dismiss").status_code == 200

    clock.current = NOW + timedelta(minutes=5)
    _switch(c, child["id"], "minimal_pairs")
    clock.current = NOW + timedelta(minutes=6)
    _switch(c, child["id"], "traditional")
    clock.current = NOW + timedelta(minutes=10)
    s = _start(c, child["id"])
    _say(c, s, tid, ["correct"] * 20)
    [again] = _end(c, s)["suggestions"]
    assert again["id"] != sug["id"]
    assert (again["kind"], again["detail"]["to_level"]) == ("level_up", "phrase")


def test_the_confirmation_is_bound_to_the_previewed_set(signed_in, db: Session) -> None:
    """TASK-40: with `unsupported_ids` the switch archives only what the preview showed. A goal
    approved in another tab after the preview adds an unsupported target the parent never saw:
    409 approach_change_confirm again with the new count, and nothing changes."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    kept = approve_k_goal(c, child["id"])["target_ids"][0]
    fronting = approve_k_goal(c, child["id"], **FRONTING)["target_ids"][0]
    preview = _preview(c, child["id"], "traditional")
    seen = [t["id"] for t in preview["unsupported"]]
    assert seen == [fronting]

    stopping = approve_k_goal(c, child["id"], **STOPPING)["target_ids"][0]  # the other tab
    url = f"/api/children/{child['id']}/approach"
    body = {"approach_id": "traditional", "archive_unsupported": True, "unsupported_ids": seen}
    r = c.post(url, json=body)
    assert r.status_code == 409, r.text
    assert (r.json()["code"], r.json()["params"]) == (
        "approach_change_confirm",
        {"count": 2, "approach": "traditional"},
    )
    db.expire_all()
    assert db.get(Child, child["id"]).approach_id == "minimal_pairs"
    assert db.exec(select(LevelChange)).all() == []
    assert {db.get(Target, t).status for t in (kept, fronting, stopping)} == {"active"}

    # The fresh preview lists both; confirming that set goes ahead.
    again = [t["id"] for t in _preview(c, child["id"], "traditional")["unsupported"]]
    assert sorted(again) == sorted([fronting, stopping])
    _switch(c, child["id"], "traditional", archive_unsupported=True, unsupported_ids=again)
    db.expire_all()
    assert (db.get(Target, fronting).status, db.get(Target, stopping).status) == (
        "archived",
        "archived",
    )
    assert db.get(Target, kept).status == "active"


def test_a_previewed_set_that_shrank_also_asks_again(signed_in, db: Session) -> None:
    """A target put away elsewhere since the preview: the set differs, so the parent looks
    again; an empty set sent for a switch with nothing to archive goes ahead."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    approve_k_goal(c, child["id"])
    fronting = approve_k_goal(c, child["id"], **FRONTING)["target_ids"][0]
    seen = [t["id"] for t in _preview(c, child["id"], "traditional")["unsupported"]]
    assert c.patch(f"/api/targets/{fronting}", json={"status": "archived"}).status_code == 200
    r = c.post(
        f"/api/children/{child['id']}/approach",
        json={"approach_id": "traditional", "archive_unsupported": True, "unsupported_ids": seen},
    )
    assert (r.status_code, r.json()["code"]) == (409, "approach_change_confirm")
    db.expire_all()
    assert db.get(Child, child["id"]).approach_id == "minimal_pairs"
    _switch(c, child["id"], "traditional", unsupported_ids=[])
    db.expire_all()
    assert db.get(Child, child["id"]).approach_id == "traditional"


def test_a_kept_mastered_target_moves_to_a_level_it_can_run(signed_in, db: Session) -> None:
    """TASK-40, SPEC 7: a mastered target is kept and stays mastered, and like an active one
    it moves to the nearest level the new approach can run, so reactivating it later never
    lands on a level it can't be practised at. The preview lists the move."""
    c, household_id = signed_in()
    child = create_child(c)  # traditional
    _record(c, household_id, "model:isolation:k:kkk")
    tid = approve_k_goal(c, child["id"], level="isolation")["target_ids"][0]
    assert c.patch(f"/api/targets/{tid}", json={"status": "mastered"}).status_code == 200

    preview = _preview(c, child["id"], "minimal_pairs")
    assert [t["id"] for t in preview["kept"]] == [tid]
    assert preview["level_moves"] == [
        {"target_id": tid, "from_level": "isolation", "to_level": "word"}
    ]
    _switch(c, child["id"], "minimal_pairs")
    db.expire_all()
    t = db.get(Target, tid)
    assert (t.level, t.status) == ("word", "mastered")
    last = _changes(db, tid)[-1]
    assert (last.reason, last.from_level, last.to_level) == ("approach_change", "isolation", "word")
    assert (last.from_status, last.to_status) == (None, None)
    # Reactivated under the new approach, it is at a level minimal pairs runs.
    r = c.patch(f"/api/targets/{tid}", json={"status": "active"})
    assert r.status_code == 200, r.text
    assert r.json()["level"] == "word"
