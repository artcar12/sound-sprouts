"""The practice check (SPEC 10, TASK-63): a read-only dry run of the plan Start would make, so
the child page can name the setup step that blocks practice before the phone is handed over."""

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Child, PracticeSession
from tests.api.conftest import WEBM, approve_k_goal, create_child


def _check(c: TestClient, child_id: int) -> dict:
    r = c.get(f"/api/children/{child_id}/practice-check")
    assert r.status_code == 200, r.text
    return r.json()


def test_no_approved_goal_is_not_ready(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    check = _check(c, child["id"])
    assert check["ready"] is False
    assert [s["code"] for s in check["skipped"]] == ["no_active_targets"]


def test_missing_recording_is_not_ready_and_says_what_to_record(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    r = c.post(
        f"/api/households/{household_id}/recordings",
        data={"word_id": "model:isolation:k:kkk"},
        files={"file": ("a.webm", WEBM, "audio/webm")},
    )
    assert r.status_code == 201, r.text
    assert c.patch(f"/api/targets/{tid}", json={"level": "isolation"}).status_code == 200
    c.delete(f"/api/households/{household_id}/recordings/{r.json()['id']}")

    check = _check(c, child["id"])
    assert check["ready"] is False
    needs = [s for s in check["skipped"] if s["code"] == "needs_recording"]
    assert needs and needs[0]["target_id"] == str(tid)
    assert needs[0]["params"]["level"] == "isolation" and needs[0]["params"]["sounds"] == ["k"]
    # Start agrees: the check only predicts it.
    assert c.post(f"/api/children/{child['id']}/sessions").status_code == 409


def test_ready_and_nothing_stored(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    before = db.get(Child, child["id"])
    assert before is not None
    state = dict(before.scheduler_state or {})

    assert _check(c, child["id"])["ready"] is True
    db.expire_all()
    assert db.exec(select(PracticeSession)).all() == []
    after = db.get(Child, child["id"])
    assert after is not None and dict(after.scheduler_state or {}) == state
    assert c.post(f"/api/children/{child['id']}/sessions").status_code == 201


def test_other_households_child_is_not_found(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    other, _ = signed_in("other")
    assert other.get(f"/api/children/{child['id']}/practice-check").status_code == 404
