"""Paste-SLP-goals (SPEC 8 source 2, SPEC 16): redaction preview, proposal, regenerate, the
household redaction list. The LLM is a replay of recorded replies; nothing talks to a provider.
Names, places and dates are invented."""

import json
import logging
from collections.abc import Callable, Sequence
from typing import Any

import litellm
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.llm import LLMClient, ReplayCompletion
from app.models import Goal
from tests.api.conftest import create_child

PASTE = (
    "Testy McTestface (DOB 07/01/2022), called Bug at home, was seen by Dr. Fakename at "
    "Pretend Speech Clinic on March 3, 2026.\n"
    "1. Testy will produce /k/ in the initial position of words with 80% accuracy in 4/5 "
    "trials.\n"
    "2. Testy will reduce fronting.\n"
    "3. Testy will answer wh- questions."
)
K_INITIAL = {
    "kind": "sound_position",
    "phoneme_id": "k",
    "position": "initial",
    "source_text": "produce /k/ in the initial position of words",
    "suggested_words": ["key", "Cookie", "spaceship"],
}
FRONTING = {"kind": "pattern", "process_id": "fronting", "source_text": "reduce fronting"}
WH = {"text": "answer wh- questions", "reason": "a language goal"}
# As stored and shown: the LLM's reason renders through the dictionary (TASK-34.4).
WH_OUT = WH | {"code": "llm_reason", "params": {"reason": "a language goal"}}


def reply(targets: Sequence[dict[str, Any]] = (), unmapped=(), approach=None) -> str:
    return json.dumps(
        {"targets": list(targets), "unmapped": list(unmapped), "suggested_approach_id": approach}
    )


Replay = Callable[..., ReplayCompletion]


@pytest.fixture
def replay(app: FastAPI) -> Replay:
    """Install a configured LLM client that plays back the given replies."""

    def install(*replies: str | BaseException, model: str = "replay/model") -> ReplayCompletion:
        completion = ReplayCompletion(replies)
        settings = app.state.settings.model_copy(update={"llm_model": model})
        app.state.llm = LLMClient(settings, completion)
        return completion

    return install


@pytest.fixture
def parent(signed_in) -> tuple[TestClient, int, dict[str, Any]]:
    c, household_id = signed_in("slp")
    child = create_child(c, nicknames=["Bug"])
    r = c.put(
        f"/api/households/{household_id}/redaction-terms",
        json={
            "terms": [
                {"kind": "slp", "text": "Dr. Fakename"},
                {"kind": "clinic", "text": "Pretend Speech Clinic"},
            ]
        },
    )
    assert r.status_code == 200, r.text
    return c, household_id, child


REDACTED_HEAD = (
    "[CHILD] (DOB [DATE]), called [CHILD] at home, was seen by [SLP] at [CLINIC] on [DATE]."
)


# --- step 1: preview -------------------------------------------------------------------------


def test_preview_redacts_and_sends_nothing(parent, replay: Replay) -> None:
    c, _, child = parent
    completion = replay()
    r = c.post(f"/api/children/{child['id']}/goals/redact", json={"text": PASTE})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["text"].startswith(REDACTED_HEAD)
    assert "in 4/5 trials" in body["text"] and "80% accuracy" in body["text"]
    assert "Testy" not in body["text"] and "Fakename" not in body["text"]
    counts = {x["label"]: x["count"] for x in body["replacements"]}
    assert counts == {"CHILD": 5, "DATE": 2, "SLP": 1, "CLINIC": 1}
    assert body["age_months"] == 52
    assert body["llm_configured"] is True
    assert completion.calls == []


def test_preview_says_when_llm_not_configured(parent) -> None:
    c, _, child = parent
    r = c.post(f"/api/children/{child['id']}/goals/redact", json={"text": "Testy says /k/."})
    assert r.json()["llm_configured"] is False
    assert r.json()["text"] == "[CHILD] says /k/."


def test_preview_validates_text(parent) -> None:
    c, _, child = parent
    assert c.post(f"/api/children/{child['id']}/goals/redact", json={"text": ""}).status_code == 422
    big = {"text": "x" * 20_001}
    assert c.post(f"/api/children/{child['id']}/goals/redact", json=big).status_code == 422


# --- step 2: propose -------------------------------------------------------------------------


def _propose(c: TestClient, child_id: int, text: str, **kw: Any):
    return c.post(f"/api/children/{child_id}/goals/from-slp-text", json={"text": text} | kw)


def test_proposal_builds_draft(parent, replay: Replay, db: Session) -> None:
    c, _, child = parent  # traditional: sound and sound_position only
    completion = replay(reply([K_INITIAL, FRONTING], [WH], approach="minimal_pairs"))
    preview = c.post(f"/api/children/{child['id']}/goals/redact", json={"text": PASTE}).json()
    r = _propose(c, child["id"], preview["text"])
    assert r.status_code == 201, r.text
    goal = r.json()
    assert goal["source"] == "slp_text" and goal["status"] == "draft"
    assert goal["input_text"] == preview["text"]
    [k] = goal["targets"]
    assert (k["kind"], k["phoneme_id"], k["position"], k["level"]) == (
        "sound_position",
        "k",
        "initial",
        "word",
    )
    words = [w["word_id"] for w in k["words"] if w["role"] == "target"]
    assert words[:2] == ["key", "cookie"]  # the LLM's suggestions in the bank come first
    assert "spaceship" not in words  # not a /k/-initial bank word: ignored
    assert len(words) > 10  # the rest of the engine's list
    assert [f["kind"] for f in k["flags"]] == ["beyond_typical"]
    assert goal["unmapped"][0] == WH_OUT
    fronting = goal["unmapped"][1]
    assert fronting["text"] == "reduce fronting"
    assert fronting["code"] == "unmapped_kind"
    assert fronting["params"]["target"]["process_id"] == "fronting"
    assert fronting["params"]["approach"] == "traditional"
    assert "minimal_pairs" in fronting["params"]["approaches"]
    assert "pattern" in fronting["reason"] and "traditional" in fronting["reason"]
    assert "minimal_pairs" in fronting["reason"]
    assert goal["suggested_approach"]["id"] == "minimal_pairs"

    # Flags are never stored (SPEC 8).
    stored = db.get(Goal, goal["id"])
    assert stored is not None
    assert "flags" not in json.dumps(stored.proposal)
    assert stored.proposal["unmapped"][0] == WH_OUT

    # The LLM got the redacted text and the age in months, never the name or DOB.
    sent = json.dumps(completion.calls[0]["messages"])
    assert "Testy" not in sent and "2022" not in sent and "Fakename" not in sent
    assert "52 months" in sent
    assert "[CHILD] will produce /k/" in sent


def test_parent_edits_are_redacted_again(parent, replay: Replay, db: Session) -> None:
    c, _, child = parent
    completion = replay(reply([K_INITIAL]))
    r = _propose(c, child["id"], "Bug (born 7/1/22) will say /k/ for Dr. Fakename.")
    assert r.status_code == 201
    assert r.json()["input_text"] == "[CHILD] (born [DATE]) will say /k/ for [SLP]."
    sent = json.dumps(completion.calls[0]["messages"])
    assert "Bug" not in sent and "7/1/22" not in sent


def test_logs_hold_redacted_text_only(
    parent, replay: Replay, caplog: pytest.LogCaptureFixture
) -> None:
    c, _, child = parent
    replay(reply([K_INITIAL]))
    with caplog.at_level(logging.DEBUG):
        c.post(f"/api/children/{child['id']}/goals/redact", json={"text": PASTE})
        assert _propose(c, child["id"], PASTE).status_code == 201
    assert "[CHILD] will produce /k/" in caplog.text
    for secret in ("Testy", "McTestface", "07/01/2022", "Fakename", "Pretend Speech"):
        assert secret not in caplog.text


def test_level_moves_to_one_the_approach_runs_and_duplicates_drop(
    signed_in, replay: Replay
) -> None:
    c, _ = signed_in("pairs")
    child = create_child(c, approach_id="minimal_pairs")  # word level only
    replay(reply([FRONTING | {"level": "sentence"}, FRONTING, K_INITIAL]))
    r = _propose(c, child["id"], "Reduce fronting in sentences. Reduce fronting. /k/ initial.")
    assert r.status_code == 201, r.text
    targets = r.json()["targets"]
    assert [(t["kind"], t["level"]) for t in targets] == [
        ("pattern", "word"),
        ("sound_position", "word"),
    ]
    assert any(w["role"] == "contrast" for w in targets[0]["words"])  # pair sets from the engine
    notes = r.json()["notes"]
    assert len(notes) == 2
    assert "level sentence moved to word" in notes[0]["text"]
    assert "minimal_pairs" in notes[0]["text"]
    assert notes[0]["code"] == "note_level_moved"
    assert notes[0]["params"]["level"] == "sentence" and notes[0]["params"]["to_level"] == "word"
    assert notes[0]["params"]["levels"] == ["word"]
    assert "merged with the Velar fronting target" in notes[1]["text"]
    assert "(level word)" in notes[1]["text"]
    assert notes[1]["code"] == "note_merged" and notes[1]["params"]["kept_level"] == "word"


def test_same_target_at_two_levels_is_merged_with_a_note(parent, replay: Replay) -> None:
    c, _, child = parent  # traditional runs every level
    stg = K_INITIAL | {"level": "word", "source_text": "STG: /k/ initial in words"}
    ltg = K_INITIAL | {"level": "sentence", "source_text": "LTG: /k/ initial in sentences"}
    replay(reply([stg, ltg]))
    goal = _propose(c, child["id"], "STG and LTG").json()
    assert [t["level"] for t in goal["targets"]] == ["word"]
    [note] = goal["notes"]
    assert "LTG: /k/ initial in sentences" in note["text"] and "sentence level" in note["text"]
    assert "(level word)" in note["text"]
    assert note["params"]["source"] == "LTG: /k/ initial in sentences"
    assert note["params"]["target"] == {
        "kind": "sound_position",
        "process_id": None,
        "phoneme_id": "k",
        "position": "initial",
        "in_cluster": None,
    }


def test_proposal_can_be_approved(parent, replay: Replay) -> None:
    c, _, child = parent
    replay(reply([K_INITIAL]))
    goal = _propose(c, child["id"], "[CHILD] will say /k/.").json()
    r = c.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 200, r.text
    assert len(r.json()["target_ids"]) == 1


def test_nothing_mapped_is_still_a_draft_with_unmapped(parent, replay: Replay) -> None:
    c, _, child = parent
    replay(reply([], [WH]))
    r = _propose(c, child["id"], "answer wh- questions")
    assert r.status_code == 201
    assert r.json()["targets"] == [] and r.json()["unmapped"] == [WH_OUT]


def test_invalid_reply_retried_then_accepted(parent, replay: Replay) -> None:
    c, _, child = parent
    completion = replay(reply([{"kind": "sound", "phoneme_id": "kk"}]), reply([K_INITIAL]))
    assert _propose(c, child["id"], "/k/").status_code == 201
    assert len(completion.calls) == 2


# --- failures --------------------------------------------------------------------------------


def test_not_configured_is_503_and_lists_still_work(parent, db: Session) -> None:
    c, _, child = parent
    r = _propose(c, child["id"], "[CHILD] will say /k/.")
    assert r.status_code == 503
    assert "not configured" in r.json()["detail"]
    assert "lists" in r.json()["detail"]
    pick = {"kind": "sound_position", "phoneme_id": "k", "position": "initial"}
    r = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pick]})
    assert r.status_code == 201


@pytest.mark.parametrize(
    ("replies", "status", "text"),
    [
        ([litellm.APIConnectionError(message="x", llm_provider="r", model="m")], 503, "unavail"),
        ([litellm.AuthenticationError(message="x", llm_provider="r", model="m")], 503, "unavail"),
        (["{}", "nope", reply([{"kind": "pattern", "process_id": "x"}])], 502, "retries"),
    ],
)
def test_failures_store_nothing_and_keep_the_old_draft(
    parent, replay: Replay, db: Session, replies: list[Any], status: int, text: str
) -> None:
    c, _, child = parent
    replay(reply([K_INITIAL]))
    old = _propose(c, child["id"], "[CHILD] will say /k/.").json()
    replay(*replies)
    r = _propose(c, child["id"], "[CHILD] will say /k/ again.", replaces_goal_id=old["id"])
    assert r.status_code == status
    assert text in r.json()["detail"]
    goals = c.get(f"/api/children/{child['id']}/goals").json()
    assert [(g["id"], g["status"]) for g in goals] == [(old["id"], "draft")]


# --- regenerate ------------------------------------------------------------------------------


def test_regenerate_archives_old_draft(parent, replay: Replay) -> None:
    c, _, child = parent
    pick = {"kind": "sound_position", "phoneme_id": "k", "position": "initial"}
    lists = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pick]}).json()
    replay(reply([K_INITIAL]), reply([{"kind": "sound", "phoneme_id": "s"}]))
    first = _propose(c, child["id"], "/k/ initial", replaces_goal_id=lists["id"]).json()
    second = _propose(c, child["id"], "/s/ instead", replaces_goal_id=first["id"])
    assert second.status_code == 201
    assert second.json()["targets"][0]["phoneme_id"] == "s"
    assert second.json()["input_text"] == "/s/ instead"
    goals = {g["id"]: g for g in c.get(f"/api/children/{child['id']}/goals").json()}
    assert [(goals[i]["source"], goals[i]["status"]) for i in sorted(goals)] == [
        ("lists", "archived"),
        ("slp_text", "archived"),
        ("slp_text", "draft"),
    ]
    assert goals[first["id"]]["input_text"] == "/k/ initial"  # the old input is kept


def test_regenerate_refuses_approved_and_foreign_goals(parent, replay: Replay, signed_in) -> None:
    c, _, child = parent
    replay(reply([K_INITIAL]), reply([K_INITIAL]))
    goal = _propose(c, child["id"], "/k/").json()
    c.post(f"/api/goals/{goal['id']}/approve")
    assert _propose(c, child["id"], "/k/", replaces_goal_id=goal["id"]).status_code == 409
    other = create_child(c, name="Fakey")
    draft = _propose(c, other["id"], "/k/").json()
    assert _propose(c, child["id"], "/k/", replaces_goal_id=draft["id"]).status_code == 404


def test_regenerate_refuses_another_households_draft(
    parent, replay: Replay, signed_in, db: Session
) -> None:
    c, _, child = parent
    other, _ = signed_in("other")
    other_child = create_child(other, name="Fakey")
    replay(reply([K_INITIAL]), reply([K_INITIAL]))
    foreign = _propose(other, other_child["id"], "/k/").json()
    mine = _propose(c, child["id"], "/k/").json()
    r = _propose(c, child["id"], "/k/ again", replaces_goal_id=foreign["id"])
    assert r.status_code == 404
    db.expire_all()
    assert db.get(Goal, foreign["id"]).status == "draft"  # type: ignore[union-attr]
    assert db.get(Goal, mine["id"]).status == "draft"  # type: ignore[union-attr]
    assert [g["id"] for g in c.get(f"/api/children/{child['id']}/goals").json()] == [mine["id"]]


def test_regenerate_refuses_a_draft_approved_during_the_llm_call(
    parent, replay: Replay, app: FastAPI, db: Session
) -> None:
    c, _, child = parent
    replay(reply([K_INITIAL]))
    old = _propose(c, child["id"], "/k/").json()
    completion = ReplayCompletion([reply([K_INITIAL])])

    def approve_then_reply(**kwargs: Any) -> Any:
        with Session(app.state.engine) as tab:
            g = tab.get(Goal, old["id"])
            assert g is not None
            g.status = "approved"
            tab.add(g)
            tab.commit()
        return completion(**kwargs)

    settings = app.state.settings.model_copy(update={"llm_model": "replay/model"})
    app.state.llm = LLMClient(settings, approve_then_reply)
    r = _propose(c, child["id"], "/k/ again", replaces_goal_id=old["id"])
    assert r.status_code == 409
    assert c.get(f"/api/goals/{old['id']}").json()["status"] == "approved"
    assert len(c.get(f"/api/children/{child['id']}/goals").json()) == 1


# --- redaction list and nicknames ------------------------------------------------------------


def test_redaction_list_view_and_edit(parent) -> None:
    c, household_id, child = parent
    url = f"/api/households/{household_id}/redaction-terms"
    assert [t["text"] for t in c.get(url).json()] == ["Dr. Fakename", "Pretend Speech Clinic"]
    r = c.put(
        url,
        json={
            "terms": [
                {"kind": "school", "text": "  Nowhere Elementary "},
                {"kind": "sibling", "text": "Siblingo"},
                {"kind": "other", "text": "nowhere   elementary"},  # duplicate
            ]
        },
    )
    assert r.status_code == 200, r.text
    assert [(t["kind"], t["text"]) for t in r.json()] == [
        ("school", "Nowhere Elementary"),
        ("sibling", "Siblingo"),
    ]
    assert c.get(url).json() == r.json()
    preview = c.post(
        f"/api/children/{child['id']}/goals/redact",
        json={"text": "Siblingo goes to Nowhere Elementary; Dr. Fakename"},
    ).json()
    assert preview["text"] == "[SIBLING] goes to [SCHOOL]; Dr. Fakename"
    assert c.put(url, json={"terms": []}).json() == []


@pytest.mark.parametrize(
    "term",
    [{"kind": "slp", "text": "x"}, {"kind": "doctor", "text": "Dr. Fakename"}, {"kind": "slp"}],
)
def test_redaction_list_validation(parent, term: dict[str, str]) -> None:
    c, household_id, _ = parent
    r = c.put(f"/api/households/{household_id}/redaction-terms", json={"terms": [term]})
    assert r.status_code == 422


def test_nicknames_on_child(parent) -> None:
    c, _, child = parent
    assert child["nicknames"] == ["Bug"]
    r = c.patch(f"/api/children/{child['id']}", json={"nicknames": ["Bugsy", "Tes"]})
    assert r.status_code == 200 and r.json()["nicknames"] == ["Bugsy", "Tes"]
    assert r.json()["settings_source"] == "age_default"  # names aren't settings
    preview = c.post(
        f"/api/children/{child['id']}/goals/redact", json={"text": "Bugsy and Tes, not Bug"}
    ).json()
    assert preview["text"] == "[CHILD] and [CHILD], not Bug"
    assert c.patch(f"/api/children/{child['id']}", json={"nicknames": ["B"]}).status_code == 422
