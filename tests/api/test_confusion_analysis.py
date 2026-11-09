"""Confusion log analysis and the goal from it (SPEC 12 steps 1 to 4, SPEC 8 source 3; TASK-10).

The LLM is a replay of hand-written replies; nothing talks to a provider. Household isolation,
login and CSRF for the new routes are covered by the route-table sweeps in test_isolation.py
(World logs an entry, so the owner's positive control reaches each route). Words, names and
entries are invented.
"""

import json
import logging
from collections.abc import Callable
from typing import Any

import litellm
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.api import confusion as confusion_api
from app.engine.cmudict import DictLookup
from app.llm import LLMClient, ReplayCompletion
from app.models import ConfusionAnalysis, Goal
from tests.api.conftest import FakeClock, create_child

Replay = Callable[..., ReplayCompletion]


@pytest.fixture
def replay(app: FastAPI) -> Replay:
    def install(*replies: str | BaseException) -> ReplayCompletion:
        completion = ReplayCompletion(replies)
        settings = app.state.settings.model_copy(update={"llm_model": "replay/model"})
        app.state.llm = LLMClient(settings, completion)
        return completion

    return install


@pytest.fixture(autouse=True)
def no_cmudict(app: FastAPI) -> None:
    app.state.cmudict = None  # word-bank words only, unless a test installs a dictionary


def add(client: TestClient, child_id: int, meant: str, heard: str) -> int:
    r = client.post(f"/api/children/{child_id}/confusion", data={"meant": meant, "heard": heard})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def labels(*entries: tuple[list[tuple[str, str | None]], list[str]]) -> str:
    return json.dumps(
        {
            "entries": [
                {
                    "entry": i,
                    "substitutions": [{"from_phoneme": f, "to_phoneme": t} for f, t in subs],
                    "process_ids": pids,
                }
                for i, (subs, pids) in enumerate(entries)
            ]
        }
    )


def child_with_log(signed_in, approach: str = "minimal_pairs", **kw: Any):
    client, household_id = signed_in("conf")
    child = create_child(client, approach_id=approach, **kw)
    cid = child["id"]
    # Oldest first; child_entries reads newest first, so the LLM sees them reversed.
    ids = [
        add(client, cid, "cookie", "tootie"),
        add(client, cid, "car", "tar"),
        add(client, cid, "sun", "tun"),
        add(client, cid, "Zorblat", "zoblat"),  # neither the bank nor CMUdict knows it
    ]
    return client, household_id, cid, ids


# Newest first: Zorblat (not sent), sun, car, cookie.
THREE = labels(
    ([("s", "t")], ["stopping"]),
    ([("k", "t")], ["fronting"]),
    ([("k", "t"), ("k", "t")], ["fronting"]),
)


def test_analysis_counts_ranks_stores_and_reports_unmapped(
    signed_in, replay: Replay, db: Session
) -> None:
    client, _, cid, ids = child_with_log(signed_in)
    completion = replay(THREE)
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 201, r.text
    out = r.json()
    assert [(p["process_id"], p["entries"]) for p in out["processes"]] == [
        ("fronting", 2),
        ("stopping", 1),
    ]
    assert out["processes"][0]["substitutions"][0] == {
        "from_phoneme": "k",
        "to_phoneme": "t",
        "entries": 2,
        "instances": 3,
    }
    assert out["substitutions"][0]["from_phoneme"] == "k"
    assert out["unmapped_words"] == [
        {"entry_id": ids[3], "meant": "Zorblat", "reason": "not_in_dictionary"}
    ]
    assert {lab["entry_id"] for lab in out["labels"]} == set(ids[:3])
    assert sorted(out["entry_ids"]) == sorted(ids)
    assert (out["new_entries"], out["removed_entries"]) == (0, 0)
    assert out["mention_to_slp"] is None and out["inconsistent_words"] == []
    assert out["min_heard_forms"] == 3
    # Ranked suggestions for a pattern approach (minimal pairs).
    assert [(s["rank"], s["process_id"], s["pick"]) for s in out["suggestions"]] == [
        (1, "fronting", {"kind": "pattern", "process_id": "fronting", "phoneme_id": None}),
        (2, "stopping", {"kind": "pattern", "process_id": "stopping", "phoneme_id": None}),
    ]
    # One call with the meant word, its transcription and the heard spelling; no unmapped word.
    prompt = completion.calls[0]["messages"][-1]["content"]
    assert "meant 'cookie' (k uh . k iy), sounded like 'tootie'" in prompt
    assert "Zorblat" not in prompt
    assert len(completion.calls) == 1
    # Stored as CONFUSION_ANALYSIS; GET returns the newest.
    rows = db.exec(select(ConfusionAnalysis)).all()
    assert len(rows) == 1 and sorted(rows[0].entry_ids) == sorted(ids)
    # Worked out on read: suggestions, and the counts (recounted from the labels, SPEC 6).
    assert not {"suggestions", "processes", "substitutions"} & set(rows[0].result)
    assert len(rows[0].result["labels"]) == 3
    got = client.get(f"/api/children/{cid}/confusion/analysis")
    assert got.status_code == 200 and got.json() == out


def test_get_before_any_analysis_is_null(signed_in) -> None:
    client, _ = signed_in()
    child = create_child(client)
    r = client.get(f"/api/children/{child['id']}/confusion/analysis")
    assert r.status_code == 200 and r.json() is None


def test_no_entries_is_refused(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    child = create_child(client)
    completion = replay()
    r = client.post(f"/api/children/{child['id']}/confusion/analysis")
    assert r.status_code == 422
    assert r.json()["code"] == "confusion_no_entries"
    assert completion.calls == []


def test_cmudict_maps_words_the_bank_lacks(app: FastAPI, signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client, approach_id="cycles")["id"]
    add(client, cid, "Biscuit!", "bitsuit")
    app.state.cmudict = DictLookup({"biscuit": ["B IH1 S K AH0 T"]})
    completion = replay(labels(([("s", "t")], ["stopping"])))
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert out["unmapped_words"] == []
    assert "(b ih . s k ax t)" in completion.calls[0]["messages"][-1]["content"]


def test_everything_unmapped_makes_no_llm_call(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client)["id"]
    add(client, cid, "Zorblat", "zoblat")
    completion = replay()
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 201, r.text
    assert r.json()["processes"] == [] and r.json()["suggestions"] == []
    assert completion.calls == []


def test_child_name_is_never_sent(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client, nicknames=["Bug"])["id"]
    private = add(client, cid, "Testy", "Tetty")  # the child's own name
    add(client, cid, "car", "Bug car")  # a nickname in what was heard
    completion = replay(labels())
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert {u["reason"] for u in out["unmapped_words"]} == {"private"}
    assert private in {u["entry_id"] for u in out["unmapped_words"]}
    assert completion.calls == []  # both entries held back, nothing left to send


def test_inconsistent_words_add_mention_to_slp(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client)["id"]
    for heard in ("tootie", "Tookie!", "cootie"):
        add(client, cid, "Cookie", heard)
    replay(labels(([("k", "t")], ["fronting"]), ([], []), ([("k", "t")], ["fronting"])))
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert out["inconsistent_words"] == [
        {"meant": "cookie", "heard_forms": ["cootie", "tookie", "tootie"], "entries": 3}
    ]
    said = out["mention_to_slp"]
    assert said["code"] == "mention_to_slp" and said["params"] == {"words": 1}
    assert said["text"].startswith("Some words come out differently each time.")
    assert "motor-planning difference" in said["text"]


def test_inconsistency_below_threshold(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client)["id"]
    for heard in ("tootie", "TOOTIE", "tookie"):
        add(client, cid, "cookie", heard)
    replay(labels(([], []), ([], []), ([], [])))
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert out["mention_to_slp"] is None


def test_threshold_comes_from_config(app: FastAPI, signed_in, replay: Replay) -> None:
    from dataclasses import replace

    from app.reference.models import AnalysisConfig

    app.state.reference = replace(
        app.state.reference, analysis=AnalysisConfig(inconsistency_min_heard_forms=2)
    )
    client, _ = signed_in()
    cid = create_child(client)["id"]
    add(client, cid, "cookie", "tootie")
    add(client, cid, "cookie", "tookie")
    replay(labels(([], []), ([], [])))
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert out["min_heard_forms"] == 2 and out["mention_to_slp"] is not None


def test_invalid_reply_is_retried_then_succeeds(signed_in, replay: Replay) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    bad = json.dumps({"entries": [{"entry": 0, "process_ids": ["not_a_process"]}]})
    completion = replay(bad, THREE)
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 201, r.text
    assert len(completion.calls) == 2
    assert "not_a_process" in json.dumps(completion.calls[1]["messages"])  # errors sent back


def test_invalid_replies_fail_with_502_and_store_nothing(
    signed_in, replay: Replay, db: Session
) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    bad = json.dumps({"entries": [{"entry": 0, "process_ids": ["not_a_process"]}]})
    completion = replay(bad, bad, bad)
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 502
    assert r.json()["code"] == "analysis_llm_invalid_reply"
    assert r.json()["params"] == {"retries": 2}
    assert len(completion.calls) == 3
    assert db.exec(select(ConfusionAnalysis)).all() == []


def test_provider_failure_is_503_without_retry(
    signed_in, replay: Replay, db: Session, caplog: pytest.LogCaptureFixture
) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    down = litellm.APIConnectionError(message="down", llm_provider="x", model="replay/model")
    completion = replay(down)
    with caplog.at_level(logging.WARNING, logger="app.llm"):
        r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 503
    assert r.json()["code"] == "analysis_llm_unavailable"
    assert r.json()["params"] == {"cause": "APIConnectionError"}
    assert len(completion.calls) == 1
    assert db.exec(select(ConfusionAnalysis)).all() == []


def test_llm_not_configured_is_503(signed_in) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 503
    assert r.json()["code"] == "analysis_llm_not_configured"


def test_new_and_deleted_entries_show_against_the_stored_analysis(
    signed_in, replay: Replay, clock: FakeClock
) -> None:
    client, _, cid, ids = child_with_log(signed_in)
    replay(THREE)
    client.post(f"/api/children/{cid}/confusion/analysis")
    assert client.delete(f"/api/confusion/{ids[0]}").status_code == 204
    add(client, cid, "bus", "bu")
    add(client, cid, "fish", "pish")
    out = client.get(f"/api/children/{cid}/confusion/analysis").json()
    assert (out["new_entries"], out["removed_entries"]) == (2, 1)
    assert ids[0] in out["entry_ids"]  # stored ids may name deleted entries


def test_newest_analysis_wins(signed_in, replay: Replay, clock: FakeClock) -> None:
    from datetime import timedelta

    client, _, cid, _ = child_with_log(signed_in)
    replay(THREE)
    first = client.post(f"/api/children/{cid}/confusion/analysis").json()
    clock.current = clock.current + timedelta(minutes=5)
    replay(labels(([], ["gliding"]), ([], []), ([], [])))
    second = client.post(f"/api/children/{cid}/confusion/analysis").json()
    got = client.get(f"/api/children/{cid}/confusion/analysis").json()
    assert got["id"] == second["id"] != first["id"]
    assert [p["process_id"] for p in got["processes"]] == ["gliding"]


def test_sound_approach_suggests_sounds(signed_in, replay: Replay) -> None:
    client, _, cid, _ = child_with_log(signed_in, approach="traditional")
    replay(THREE)
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    assert [(s["process_id"], s["pick"]) for s in out["suggestions"]] == [
        ("fronting", {"kind": "sound", "process_id": None, "phoneme_id": "k"}),
        ("stopping", {"kind": "sound", "process_id": None, "phoneme_id": "s"}),
    ]


# --- goal source 3 -----------------------------------------------------------------------------


def test_goal_from_analysis_is_a_confusion_draft(signed_in, replay: Replay, db: Session) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    replay(THREE)
    client.post(f"/api/children/{cid}/confusion/analysis")
    r = client.post(
        f"/api/children/{cid}/goals/from-confusion",
        json={"process_ids": ["stopping", "fronting"]},
    )
    assert r.status_code == 201, r.text
    goal = r.json()
    assert (goal["source"], goal["status"]) == ("confusion", "draft")
    # Ranking order, not request order; engine-built word lists.
    assert [(t["kind"], t["process_id"]) for t in goal["targets"]] == [
        ("pattern", "fronting"),
        ("pattern", "stopping"),
    ]
    assert all(t["words"] for t in goal["targets"])
    assert goal["unmapped"] == []
    approved = client.post(f"/api/goals/{goal['id']}/approve")
    assert approved.status_code == 200, approved.text
    assert len(approved.json()["target_ids"]) == 2


def test_goal_for_sound_approach_merges_duplicate_sounds(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client, approach_id="traditional")["id"]
    add(client, cid, "car", "tar")
    add(client, cid, "key", "ee")
    replay(labels(([("k", None)], ["initial_consonant_deletion"]), ([("k", "t")], ["fronting"])))
    client.post(f"/api/children/{cid}/confusion/analysis")
    goal = client.post(
        f"/api/children/{cid}/goals/from-confusion",
        json={"process_ids": ["fronting", "initial_consonant_deletion"]},
    ).json()
    assert [(t["kind"], t["phoneme_id"]) for t in goal["targets"]] == [("sound", "k")]
    assert [n["code"] for n in goal["notes"]] == ["note_merged"]


def test_goal_needs_an_analysis_and_a_suggested_process(signed_in, replay: Replay) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    r = client.post(f"/api/children/{cid}/goals/from-confusion", json={"process_ids": ["fronting"]})
    assert r.status_code == 409 and r.json()["code"] == "confusion_no_analysis"
    replay(THREE)
    client.post(f"/api/children/{cid}/confusion/analysis")
    r = client.post(f"/api/children/{cid}/goals/from-confusion", json={"process_ids": ["gliding"]})
    assert r.status_code == 422
    assert r.json()["code"] == "not_in_analysis"
    assert r.json()["params"] == {"process_id": "gliding"}
    r = client.post(f"/api/children/{cid}/goals/from-confusion", json={"process_ids": []})
    assert r.status_code == 422


def test_goal_regenerate_archives_the_old_draft(signed_in, replay: Replay, db: Session) -> None:
    client, _, cid, _ = child_with_log(signed_in)
    replay(THREE)
    client.post(f"/api/children/{cid}/confusion/analysis")
    url = f"/api/children/{cid}/goals/from-confusion"
    first = client.post(url, json={"process_ids": ["fronting"]}).json()
    second = client.post(url, json={"process_ids": ["stopping"], "replaces_goal_id": first["id"]})
    assert second.status_code == 201, second.text
    old = db.get(Goal, first["id"])
    assert old is not None
    db.refresh(old)
    assert old.status == "archived"


def test_no_target_for_approach_is_listed_as_not_mapped(signed_in, replay: Replay) -> None:
    client, _ = signed_in()
    cid = create_child(client, approach_id="traditional")["id"]
    add(client, cid, "banana", "nana")
    replay(labels(([("ax", None)], ["weak_syllable_deletion"])))
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    (s,) = out["suggestions"]
    assert s["pick"] is None and s["reason"]["code"] == "confusion_no_target"
    assert s["reason"]["params"] == {
        "process_id": "weak_syllable_deletion",
        "approach": "traditional",
    }
    goal = client.post(
        f"/api/children/{cid}/goals/from-confusion",
        json={"process_ids": ["weak_syllable_deletion"]},
    ).json()
    assert goal["targets"] == []
    assert [u["code"] for u in goal["unmapped"]] == ["confusion_no_target"]


def test_regenerate_cannot_name_another_childs_goal(signed_in, replay: Replay, db: Session) -> None:
    """`replaces_goal_id` naming another household's or another child's draft is a 404 and
    archives nothing (SPEC 18), and it is checked before the analysis is: the other child has
    none, so a 409 would mean the id was never looked at."""
    client, _, cid, _ = child_with_log(signed_in)
    replay(THREE)
    client.post(f"/api/children/{cid}/confusion/analysis")
    url = f"/api/children/{cid}/goals/from-confusion"
    draft = client.post(url, json={"process_ids": ["fronting"]}).json()
    sibling = create_child(client, name="Other Testchild")["id"]
    other_client, _ = signed_in("elsewhere")
    stranger = create_child(other_client)["id"]
    body = {"process_ids": ["fronting"], "replaces_goal_id": draft["id"]}
    for c, child_id in [(client, sibling), (other_client, stranger)]:
        r = c.post(f"/api/children/{child_id}/goals/from-confusion", json=body)
        assert r.status_code == 404, r.text
    goal = db.get(Goal, draft["id"])
    assert goal is not None
    db.refresh(goal)
    assert goal.status == "draft"


# Newest first: cake (k->t, fronting), sock (s->t and k->t, stopping and fronting).
TWO_PROCESSES = labels(
    ([("k", "t")], ["fronting"]),
    ([("s", "t"), ("k", "t")], ["stopping", "fronting"]),
)


def test_two_process_entry_attributes_each_substitution(signed_in, replay: Replay) -> None:
    """Each process counts only the substitutions its reference rules match (SPEC 12 step 3):
    stopping gets s->t, not sock's k->t, so the sounds-only suggestion for it is /s/."""
    client, _ = signed_in()
    cid = create_child(client, approach_id="traditional")["id"]
    add(client, cid, "sock", "tot")
    add(client, cid, "cake", "tate")
    replay(TWO_PROCESSES)
    out = client.post(f"/api/children/{cid}/confusion/analysis").json()
    by_id = {p["process_id"]: p for p in out["processes"]}
    assert [(p["process_id"], p["entries"], p["instances"]) for p in out["processes"]] == [
        ("fronting", 2, 2),
        ("stopping", 1, 1),
    ]
    assert [(s["from_phoneme"], s["to_phoneme"]) for s in by_id["stopping"]["substitutions"]] == [
        ("s", "t")
    ]
    assert [(s["from_phoneme"], s["to_phoneme"]) for s in by_id["fronting"]["substitutions"]] == [
        ("k", "t")
    ]
    assert [(s["process_id"], s["pick"]["phoneme_id"]) for s in out["suggestions"]] == [
        ("fronting", "k"),
        ("stopping", "s"),
    ]


def test_stored_result_is_recounted_on_read(signed_in, replay: Replay, db: Session) -> None:
    """A row stored before SPEC 1.31 (stopping given sock's k->t too) reads with attributed
    counts, worked out again from its stored labels."""
    client, _ = signed_in()
    cid = create_child(client, approach_id="traditional")["id"]
    add(client, cid, "sock", "tot")
    add(client, cid, "cake", "tate")
    replay(TWO_PROCESSES)
    client.post(f"/api/children/{cid}/confusion/analysis")
    row = db.exec(select(ConfusionAnalysis)).one()
    old = dict(row.result)
    k_t = {"from_phoneme": "k", "to_phoneme": "t", "entries": 1, "instances": 1}
    old["processes"] = [
        {
            "process_id": "stopping",
            "entries": 1,
            "entry_ids": [1],
            "instances": 2,
            "substitutions": [k_t, {**k_t, "from_phoneme": "s"}],
        },
    ]
    row.result = old
    db.add(row)
    db.commit()
    out = client.get(f"/api/children/{cid}/confusion/analysis").json()
    stopping = next(p for p in out["processes"] if p["process_id"] == "stopping")
    assert stopping["instances"] == 1
    assert (
        next(s for s in out["suggestions"] if s["process_id"] == "stopping")["pick"]["phoneme_id"]
        == "s"
    )


def test_a_long_log_is_sent_in_chunks_and_merged(
    signed_in, replay: Replay, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SPEC 12: at most ENTRIES_PER_CALL entries per call, each chunk numbered from 0, the labels
    merged back onto the right entries."""
    monkeypatch.setattr(confusion_api, "ENTRIES_PER_CALL", 2)
    client, _ = signed_in()
    cid = create_child(client)["id"]
    # Oldest first; read newest first: sun, car, cake, cookie, cup.
    ids = [
        add(client, cid, m, h)
        for m, h in [
            ("cup", "tup"),
            ("cookie", "tootie"),
            ("cake", "tate"),
            ("car", "tar"),
            ("sun", "tun"),
        ]
    ]
    completion = replay(
        labels(([("s", "t")], ["stopping"]), ([("k", "t")], ["fronting"])),
        # Index 2 is outside this chunk's input and is ignored, not given to the next chunk.
        json.dumps(
            {
                "entries": [
                    {
                        "entry": 0,
                        "substitutions": [{"from_phoneme": "k", "to_phoneme": "t"}],
                        "process_ids": ["fronting"],
                    },
                    {"entry": 2, "substitutions": [], "process_ids": ["stopping"]},
                ]
            }
        ),
        labels(([("k", "t")], ["fronting"])),
    )
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 201, r.text
    out = r.json()
    assert len(completion.calls) == 3
    prompts = [c["messages"][-1]["content"] for c in completion.calls]
    assert ["'sun'" in prompts[0], "'car'" in prompts[0], "'cup'" in prompts[0]] == [
        True,
        True,
        False,
    ]
    assert "'cake'" in prompts[1] and "'cookie'" in prompts[1] and "'sun'" not in prompts[1]
    assert "'cup'" in prompts[2] and "'cake'" not in prompts[2]
    by_entry = {lab["entry_id"]: lab["process_ids"] for lab in out["labels"]}
    assert by_entry == {
        ids[4]: ["stopping"],
        ids[3]: ["fronting"],
        ids[2]: ["fronting"],
        ids[1]: [],  # its chunk's reply left it out (the stray index 2 was ignored)
        ids[0]: ["fronting"],
    }
    assert [(p["process_id"], p["entries"]) for p in out["processes"]] == [
        ("fronting", 3),
        ("stopping", 1),
    ]


def test_a_failing_chunk_stores_nothing(
    signed_in, replay: Replay, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(confusion_api, "ENTRIES_PER_CALL", 2)
    client, _, cid, _ = child_with_log(signed_in)  # three entries are sent: two chunks
    down = litellm.APIConnectionError(message="down", llm_provider="x", model="replay/model")
    completion = replay(labels(([("s", "t")], ["stopping"]), ([("k", "t")], ["fronting"])), down)
    r = client.post(f"/api/children/{cid}/confusion/analysis")
    assert r.status_code == 503 and r.json()["code"] == "analysis_llm_unavailable"
    assert len(completion.calls) == 2
    assert db.exec(select(ConfusionAnalysis)).all() == []


def test_unreadable_cmudict_path_is_logged(
    app: FastAPI, tmp_path, caplog: pytest.LogCaptureFixture
) -> None:
    """A set `CMUDICT_PATH` that is not a readable file warns (at startup and on first use)
    instead of passing for "not configured"; analysis then uses the word bank only."""
    from types import SimpleNamespace

    from app.api.deps import get_cmudict, warn_unreadable_cmudict

    missing = tmp_path / "cmudict-typo.dict"
    with caplog.at_level(logging.WARNING, logger="app.api.deps"):
        assert warn_unreadable_cmudict(missing) is True
        assert warn_unreadable_cmudict(tmp_path) is True  # a directory is not a file
        assert warn_unreadable_cmudict(None) is False
        del app.state.cmudict
        app.state.settings = app.state.settings.model_copy(update={"cmudict_path": missing})
        assert get_cmudict(SimpleNamespace(app=app)) is None  # type: ignore[arg-type]
    assert sum("cmudict-typo.dict" in r.getMessage() for r in caplog.records) == 2
    good = tmp_path / "cmudict.dict"
    good.write_text("BISCUIT  B IH1 S K AH0 T\n", encoding="utf-8")
    assert warn_unreadable_cmudict(good) is False
    del app.state.cmudict
    app.state.settings = app.state.settings.model_copy(update={"cmudict_path": good})
    assert get_cmudict(SimpleNamespace(app=app)) is not None  # type: ignore[arg-type]
