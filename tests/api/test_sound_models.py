"""Levels that need a recorded sound model (SPEC 9.2, TASK-30).

Isolation and syllable say-it levels only run with a parent recording of one of the target's
sounds at that level. Drafts may hold such a level and are warned (with what to record);
approving, a manual level change and reactivation refuse it; practice skips such a target and
says why in plain words.
"""

import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.llm import LLMClient, ReplayCompletion
from tests.api.conftest import WEBM, approve_k_goal, attempt_body, create_child
from tests.api.test_slp_goals import reply

S_ISO = {"kind": "sound", "phoneme_id": "s", "level": "isolation"}


def _record(c: TestClient, household_id: int, word_id: str) -> dict:
    r = c.post(
        f"/api/households/{household_id}/recordings",
        data={"word_id": word_id},
        files={"file": ("a.webm", WEBM, "audio/webm")},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _draft(c: TestClient, child_id: int, *picks: dict) -> dict:
    r = c.post(f"/api/children/{child_id}/goals/from-lists", json={"picks": list(picks)})
    assert r.status_code == 201, r.text
    return r.json()


def _plain(message: str) -> None:
    """No engine wording: activity ids, quoted levels or "can't run"."""
    assert "say_it" not in message
    assert "can't run" not in message
    assert "'isolation'" not in message and "'syllable'" not in message


def test_draft_at_isolation_without_a_model_is_warned(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)  # traditional: say-it, every level
    goal = _draft(c, child["id"], S_ISO)
    target = goal["targets"][0]
    assert target["level"] == "isolation"  # a draft may hold it, so the parent can record first
    needs = {n["level"]: n for n in target["recording_needs"]}
    assert set(needs) == {"isolation", "syllable"}
    assert [s["id"] for s in needs["isolation"]["sounds"]] == ["s"]
    sound = needs["isolation"]["sounds"][0]
    assert (sound["name"], sound["plain_name"]) == ("/s/", "s")
    message = needs["isolation"]["message"]
    assert "/s/" in message and "on its own" in message and "Words & pictures" in message
    _plain(message)


def test_recording_a_model_clears_the_warning(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    _record(c, household_id, "model:isolation:s:sss")
    _record(c, household_id, "model:isolation:k:kkk")  # another sound doesn't count for /s/
    goal = _draft(c, child["id"], S_ISO)
    assert [n["level"] for n in goal["targets"][0]["recording_needs"]] == ["syllable"]


def test_pattern_needs_a_model_of_any_of_its_sounds(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c, approach_id="cycles")
    pick = {"kind": "pattern", "process_id": "fronting", "level": "syllable"}
    need = _draft(c, child["id"], pick)["targets"][0]["recording_needs"]
    syllable = next(n for n in need if n["level"] == "syllable")
    assert {s["id"] for s in syllable["sounds"]} == {"k", "g", "ng"}
    assert "Velar fronting" in syllable["message"]
    _record(c, household_id, "model:syllable:g:go")
    need = _draft(c, child["id"], pick)["targets"][0]["recording_needs"]
    assert [n["level"] for n in need] == ["isolation"]


def test_minimal_pairs_approach_never_needs_a_recording(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")  # word level only
    goal = _draft(c, child["id"], {"kind": "pattern", "process_id": "fronting"})
    assert goal["targets"][0]["recording_needs"] == []


def test_approve_refuses_a_level_that_cannot_run(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    goal = _draft(c, child["id"], S_ISO)
    r = c.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert "/s/" in detail and "Words & pictures" in detail
    _plain(detail)
    assert c.get(f"/api/children/{child['id']}/targets").json() == []

    # Editing the draft to word level, or recording the model, both let it through.
    _record(c, household_id, "model:isolation:s:sss")
    r = c.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 200, r.text
    target = c.get(f"/api/targets/{r.json()['target_ids'][0]}").json()
    assert target["level"] == "isolation"
    assert [n["level"] for n in target["recording_needs"]] == ["syllable"]


def test_review_edit_may_pick_a_level_that_needs_a_recording(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    goal = _draft(c, child["id"], {"kind": "sound", "phoneme_id": "s"})
    t = goal["targets"][0]
    body = {
        "targets": [
            {k: t[k] for k in ("kind", "phoneme_id", "position", "in_cluster", "words")}
            | {"level": "syllable"}
        ]
    }
    r = c.put(f"/api/goals/{goal['id']}/targets", json=body)
    assert r.status_code == 200, r.text
    edited = r.json()["targets"][0]
    assert edited["level"] == "syllable"
    assert "syllable" in {n["level"] for n in edited["recording_needs"]}
    assert c.post(f"/api/goals/{goal['id']}/approve").status_code == 422


@pytest.fixture
def llm_replies(app: FastAPI):
    def install(*replies: str) -> None:
        settings = app.state.settings.model_copy(update={"llm_model": "replay/model"})
        app.state.llm = LLMClient(settings, ReplayCompletion(replies))

    return install


def test_slp_text_level_is_kept_and_warned(signed_in, llm_replies) -> None:
    c, _ = signed_in("slp-iso")
    child = create_child(c)
    llm_replies(reply([{"kind": "sound", "phoneme_id": "s", "level": "isolation"}]))
    r = c.post(f"/api/children/{child['id']}/goals/from-slp-text", json={"text": "/s/ alone"})
    assert r.status_code == 201, r.text
    target = r.json()["targets"][0]
    assert target["level"] == "isolation"  # the SLP's level stays; the parent records first
    assert "isolation" in {n["level"] for n in target["recording_needs"]}
    assert r.json()["notes"] == []


def test_manual_level_change_refuses_a_level_that_cannot_run(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    r = c.patch(f"/api/targets/{tid}", json={"level": "syllable"})
    assert r.status_code == 422
    assert "/k/" in r.json()["detail"]
    _plain(r.json()["detail"])
    _record(c, household_id, "model:syllable:k:key")
    assert c.patch(f"/api/targets/{tid}", json={"level": "syllable"}).status_code == 200


def test_reactivating_at_a_level_that_cannot_run_is_refused(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    rec = _record(c, household_id, "model:isolation:k:kkk")
    assert c.patch(f"/api/targets/{tid}", json={"level": "isolation"}).status_code == 200
    assert c.patch(f"/api/targets/{tid}", json={"status": "archived"}).status_code == 200
    c.delete(f"/api/households/{household_id}/recordings/{rec['id']}")
    r = c.patch(f"/api/targets/{tid}", json={"status": "active"})
    assert r.status_code == 422
    _plain(r.json()["detail"])


def test_practice_with_only_an_unrunnable_target_explains_in_plain_words(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    rec = _record(c, household_id, "model:isolation:k:kkk")
    assert c.patch(f"/api/targets/{tid}", json={"level": "isolation"}).status_code == 200
    # The recording is deleted after the target moved: practice can't run it any more.
    c.delete(f"/api/households/{household_id}/recordings/{rec['id']}")
    target = c.get(f"/api/targets/{tid}").json()
    assert "isolation" in {n["level"] for n in target["recording_needs"]}

    r = c.post(f"/api/children/{child['id']}/sessions")
    assert r.status_code == 409
    skipped = r.json()["detail"]["skipped"]
    reasons = [s["reason"] for s in skipped if s["target_id"] == str(tid)]
    assert len(reasons) == 1
    assert "/k/" in reasons[0] and "on its own" in reasons[0] and "Words & pictures" in reasons[0]
    _plain(reasons[0])


def test_practice_skips_an_unrunnable_target_and_runs_the_rest(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    goal = approve_k_goal(c, child["id"])
    k_id = goal["target_ids"][0]
    _record(c, household_id, "model:isolation:s:sss")
    s_goal = _draft(c, child["id"], S_ISO)
    s_id = c.post(f"/api/goals/{s_goal['id']}/approve").json()["target_ids"][0]
    recs = c.get(f"/api/households/{household_id}/recordings").json()
    for rec in recs:
        c.delete(f"/api/households/{household_id}/recordings/{rec['id']}")

    r = c.post(f"/api/children/{child['id']}/sessions")
    assert r.status_code == 201, r.text
    s = r.json()
    assert [rnd["target_id"] for rnd in s["rounds"]] == [str(k_id)]
    skipped = {x["target_id"]: x["reason"] for x in s["plan"]["skipped"]}
    assert "/s/" in skipped[str(s_id)]
    _plain(skipped[str(s_id)])
    # The practised target still logs as usual.
    a = attempt_body(str(uuid.uuid4()), k_id)
    assert c.post(f"/api/sessions/{s['id']}/attempts", json={"attempts": [a]}).status_code == 200


def test_reference_lists_the_sounds_of_each_process(client: TestClient, signed_in) -> None:
    c, _ = signed_in()
    ref = c.get("/api/reference").json()
    assert set(ref["process_sounds"]["fronting"]) == {"k", "g", "ng"}


def test_approach_change_does_not_keep_a_level_that_cannot_run(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)  # traditional
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    rec = _record(c, household_id, "model:syllable:k:key")
    assert c.patch(f"/api/targets/{tid}", json={"level": "syllable"}).status_code == 200
    c.delete(f"/api/households/{household_id}/recordings/{rec['id']}")
    # The shipped approaches that run say-it take disjoint target kinds, so the preview for the
    # child's own approach is the way to see the rule: syllable can't run, the target moves.
    preview = c.get(
        f"/api/children/{child['id']}/approach-change", params={"approach_id": "traditional"}
    ).json()
    assert preview["level_moves"] == [
        {"target_id": tid, "from_level": "syllable", "to_level": "word"}
    ]


def test_runnable_levels_follow_recordings(app: FastAPI) -> None:
    from app.children import runnable_levels
    from app.engine.inputs import RecordedModel, TargetSpec

    ref = app.state.reference
    target = TargetSpec(id="t", kind="sound", phoneme_id="s")
    approach = ref.approaches["traditional"]
    assert runnable_levels(ref, approach, target, []) == {"word", "phrase", "sentence"}
    model = RecordedModel(recording_key="zz", level="syllable", phoneme_id="s", label="see")
    assert "syllable" in runnable_levels(ref, approach, target, [model])
    assert runnable_levels(ref, ref.approaches["minimal_pairs"], target, [model]) == {"word"}


@pytest.mark.parametrize("process_id", ["weak_syllable_deletion", "consonant_harmony"])
def test_pattern_with_no_sound_to_record_is_told_to_use_the_word_level(
    signed_in, process_id: str
) -> None:
    """TASK-42: a pattern with no `from` sounds can't be practised a sound at a time, and no
    recording would help: the need names no sound and says to choose the word level."""
    c, household_id = signed_in()
    child = create_child(c, approach_id="cycles")
    # A recording of any sound changes nothing for such a pattern.
    _record(c, household_id, "model:isolation:s:sss")
    goal = _draft(
        c, child["id"], {"kind": "pattern", "process_id": process_id, "level": "isolation"}
    )
    needs = {n["level"]: n for n in goal["targets"][0]["recording_needs"]}
    assert set(needs) == {"isolation", "syllable"}
    for level, need in needs.items():
        assert need["code"] == "sound_level_no_sound"
        assert need["sounds"] == [] and need["params"]["sounds"] == []
        assert need["params"]["level"] == level
        assert need["params"]["target"]["process_id"] == process_id
        message = need["message"]
        assert "word level" in message and "record" not in message.lower()
        assert "Words & pictures" not in message
        _plain(message)

    r = c.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 422
    assert r.json()["code"] == "sound_level_no_sound"
    _plain(r.json()["detail"])
