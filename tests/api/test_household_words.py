"""Household words (SPEC 5.4, TASK-15): adding a word by each transcription route, editing,
the delete rule, isolation, and household words taking part in word lists, pairs and rounds.

The dictionary is a tiny hand-written fixture passed through CMUDICT_PATH; the LLM is a replay
of hand-written replies with a fake key, so nothing talks to a provider. Words and names are
invented. Login, CSRF and cross-household 404s for every new route are also covered by the
route-table sweeps in test_isolation.py (World adds a household word).
"""

import json
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

import litellm
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlmodel import Session, select

from app.config import REPO_ROOT
from app.llm import LLMClient, ReplayCompletion
from app.models import HouseholdWord, MediaFile, PictureUpload, Target, WordRecording
from app.models.integrity import find_dangling_ids
from tests.api.conftest import PNG, WEBM, World, approve_k_goal, attempt_body, create_child

CMUDICT = REPO_ROOT / "tests" / "fixtures" / "cmudict-mini.dict"
SignedIn = Callable[..., tuple[TestClient, int]]
Replay = Callable[..., ReplayCompletion]


@pytest.fixture
def replay(app: FastAPI) -> Replay:
    """Install an LLM client that replays hand-written replies (a fake key, no network)."""

    def install(
        *replies: str | BaseException, key: str | None = "fake-test-key"
    ) -> ReplayCompletion:
        completion = ReplayCompletion(replies)
        settings = app.state.settings.model_copy(
            update={
                "llm_model": "replay/model",
                "llm_api_key": SecretStr(key) if key is not None else None,
            }
        )
        app.state.llm = LLMClient(settings, completion)
        return completion

    return install


@pytest.fixture
def cmudict(app: FastAPI) -> None:
    """CMUDICT_PATH set to the fixture dictionary; read on first use like production."""
    app.state.settings = app.state.settings.model_copy(update={"cmudict_path": CMUDICT})
    if hasattr(app.state, "cmudict"):
        del app.state.cmudict


def words_url(hid: int) -> str:
    return f"/api/households/{hid}/household-words"


def preview(c: TestClient, hid: int, word: str):
    return c.post(f"{words_url(hid)}/transcription", json={"word": word})


def add(c: TestClient, hid: int, word: str, **body: Any) -> dict[str, Any]:
    r = c.post(words_url(hid), json={"word": word} | body)
    assert r.status_code == 201, r.text
    return r.json()


def syllables(*ss: str) -> list[list[str]]:
    return [s.split() for s in ss]


# --- Transcription routes --------------------------------------------------------------------


def test_a_bank_word_is_refused_as_a_duplicate(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    for word in ("key", "Key", " KEY "):
        r = preview(c, hid, word)
        assert r.status_code == 409, r.text
        assert r.json()["code"] == "household_word_duplicate"
        assert r.json()["params"] == {"word": "key"}
    r = c.post(words_url(hid), json={"word": "key", "ipa": syllables("k iy")})
    assert r.status_code == 409 and r.json()["code"] == "household_word_duplicate"

    zib = add(c, hid, "Zib", ipa=syllables("z ih b"))
    for call in (preview(c, hid, "zib"), c.post(words_url(hid), json={"word": "ZIB"})):
        assert call.status_code == 409
        assert call.json()["params"] == {"word": zib["word_id"]}


def test_the_dictionary_route_reads_cmudict_path(signed_in: SignedIn, cmudict: None) -> None:
    c, hid = signed_in()
    r = preview(c, hid, "Tar")
    assert r.status_code == 200, r.text
    assert r.json() == {
        "word": "Tar",
        "route": "dictionary",
        "ipa": syllables("t aa r"),
        "confirmed": True,
    }
    # A phrase is looked up word by word.
    teddy = preview(c, hid, "teddy bear").json()
    assert teddy["route"] == "dictionary"
    assert teddy["ipa"] == syllables("t eh", "d iy", "b eh r")

    # Saving with no ipa transcribes from the dictionary on the server.
    tar = add(c, hid, "Tar", picture_key="emoji:🛢️", categories=[" Pets ", "pets", "toys"])
    assert tar["word_id"] == f"hw:{tar['id']}"
    assert tar["ipa"] == syllables("t aa r")
    assert tar["ipa_source"] == "dictionary"
    assert tar["word"] == "Tar"
    assert tar["categories"] == ["pets", "toys"]
    assert tar["picture"] == {"kind": "emoji", "value": "🛢️"}
    # Sending exactly the dictionary's transcription still counts as from the dictionary.
    kipper = add(c, hid, "kipper", ipa=syllables("k ih", "p axr"))
    assert kipper["ipa_source"] == "dictionary"


def test_no_dictionary_and_no_ipa_needs_sounds(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    r = c.post(words_url(hid), json={"word": "Zib"})
    assert r.status_code == 422
    assert r.json()["code"] == "household_word_needs_sounds"
    assert preview(c, hid, "Zib").json() == {
        "word": "Zib",
        "route": "manual",
        "ipa": None,
        "confirmed": False,
    }


def test_an_unreadable_cmudict_path_falls_back_quietly(
    app: FastAPI, signed_in: SignedIn, tmp_path: Path
) -> None:
    app.state.settings = app.state.settings.model_copy(
        update={"cmudict_path": tmp_path / "missing.dict"}
    )
    if hasattr(app.state, "cmudict"):
        del app.state.cmudict
    c, hid = signed_in()
    assert preview(c, hid, "tar").json()["route"] == "manual"


def test_the_assistant_route_uses_the_llm_when_the_dictionary_lacks_the_word(
    signed_in: SignedIn, cmudict: None, replay: Replay
) -> None:
    c, hid = signed_in()
    completion = replay(json.dumps({"syllables": syllables("m ow", "ch iy")}))
    r = preview(c, hid, "Mochi")
    assert r.status_code == 200, r.text
    assert r.json() == {
        "word": "Mochi",
        "route": "assistant",
        "ipa": syllables("m ow", "ch iy"),
        "confirmed": False,
    }
    assert len(completion.calls) == 1
    prompt = json.dumps(completion.calls[0]["messages"])
    assert "Mochi" in prompt and "th_voiceless" in prompt
    assert "as in thin" not in prompt  # plain names never reach a prompt (SPEC 16)
    # The dictionary wins: no LLM call for a word it has.
    assert preview(c, hid, "tar").json()["route"] == "dictionary"
    assert len(completion.calls) == 1
    # The parent checks the suggestion and saves it.
    mochi = add(c, hid, "Mochi", ipa=syllables("m ow", "ch iy"))
    assert mochi["ipa_source"] == "parent"


def test_the_assistant_reply_is_validated_and_retried(signed_in: SignedIn, replay: Replay) -> None:
    c, hid = signed_in()
    no_vowel = json.dumps({"syllables": [["m"], ["ow", "ch", "iy"]]})
    not_an_id = json.dumps({"syllables": [["m", "o"], ["ch", "iy"]]})
    good = json.dumps({"syllables": syllables("m ow", "ch iy")})
    completion = replay(no_vowel, not_an_id, good)
    r = preview(c, hid, "Mochi").json()
    assert r["route"] == "assistant" and r["ipa"] == syllables("m ow", "ch iy")
    assert len(completion.calls) == 3


@pytest.mark.parametrize(
    "replies",
    [
        ['{"syllables": [["m"]]}'] * 3,  # never valid
        [litellm.APIConnectionError(message="down", llm_provider="x", model="replay/model")],
    ],
    ids=["invalid", "unavailable"],
)
def test_an_llm_failure_offers_manual_entry(
    signed_in: SignedIn, replay: Replay, replies: list[Any]
) -> None:
    c, hid = signed_in()
    replay(*replies)
    r = preview(c, hid, "Mochi")
    assert r.status_code == 200
    assert r.json()["route"] == "manual" and r.json()["ipa"] is None


def test_no_llm_key_or_model_skips_the_assistant(
    app: FastAPI, signed_in: SignedIn, replay: Replay
) -> None:
    c, hid = signed_in()
    completion = replay("never used", key=None)
    assert preview(c, hid, "Mochi").json()["route"] == "manual"
    assert completion.calls == []
    app.state.llm = LLMClient(app.state.settings)  # LLM_MODEL empty
    assert preview(c, hid, "Mochi").json()["route"] == "manual"


def test_a_private_word_is_never_sent(signed_in: SignedIn, replay: Replay) -> None:
    """The child's name, a nickname or a household redaction term goes to manual entry."""
    c, hid = signed_in()
    create_child(c, name="Testy McTestface", nicknames=["Bugsy"])
    r = c.put(
        f"/api/households/{hid}/redaction-terms",
        json={"terms": [{"kind": "sibling", "text": "Siblingo"}]},
    )
    assert r.status_code == 200, r.text
    completion = replay()
    for word in ("Testy", "bugsy", "Siblingo"):
        assert preview(c, hid, word).json()["route"] == "manual"
    assert completion.calls == []


def test_manual_ipa_is_checked(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    cases = [
        ([["z", "q", "b"]], "transcription_unknown_phoneme", {"phoneme_id": "q"}),
        ([["z", "b"]], "transcription_syllable_vowel", {"syllable": 1}),
        ([["z", "ih"], ["iy", "ae", "b"]], "transcription_syllable_vowel", {"syllable": 2}),
        ([["z", "ih"], []], "transcription_syllable_vowel", {"syllable": 2}),
        ([], "transcription_empty", {}),
    ]
    for ipa, code, params in cases:
        r = c.post(words_url(hid), json={"word": "Zib", "ipa": ipa})
        assert r.status_code == 422, (ipa, r.text)
        assert (r.json()["code"], r.json()["params"]) == (code, params), ipa
    zib = add(c, hid, "Zib", ipa=syllables("z ih b"))
    assert zib["ipa_source"] == "parent" and zib["ipa"] == syllables("z ih b")
    assert zib["picture"] is None and zib["picture_key"] == ""


def test_spelling_and_picture_rules(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    ipa = syllables("z ih b")
    for word in ("z1b", "zib!", "---", "x" * 41):
        r = c.post(words_url(hid), json={"word": word, "ipa": ipa})
        assert r.status_code == 422, word
        assert r.json()["code"] == "household_word_spelling", word
    r = c.post(words_url(hid), json={"word": "   ", "ipa": ipa})
    assert r.status_code == 422
    for key in ("emoji:cat", "upload:abcdefghijklmnop", "zz"):
        r = c.post(words_url(hid), json={"word": "Zib", "ipa": ipa, "picture_key": key})
        assert r.status_code == 422 and r.json()["code"] == "bad_picture_key", key
    # Letters beyond ASCII, a hyphen, an apostrophe and a space are fine.
    assert add(c, hid, "Zoë's ted-dy", ipa=syllables("z ow", "iy z", "t eh", "d iy"))["word"]


# --- List, pictures, edit ----------------------------------------------------------------------


def test_list_and_words_needing_a_picture(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    zib = add(c, hid, "Zib", ipa=syllables("z ih b"), min_age_months=36)
    tar = add(c, hid, "Tar", ipa=syllables("t aa r"), picture_key="emoji:🛢️")
    listed = c.get(words_url(hid)).json()
    assert [w["word_id"] for w in listed] == [zib["word_id"], tar["word_id"]]
    assert listed[0]["min_age_months"] == 36

    bank = {w["id"]: w for w in c.get(f"/api/households/{hid}/words").json()}
    assert bank[zib["word_id"]]["source"] == "household"
    assert bank[tar["word_id"]]["picture"] == {"kind": "emoji", "value": "🛢️"}
    missing = [w["id"] for w in c.get(f"/api/households/{hid}/words/unpicturable").json()]
    assert zib["word_id"] in missing and tar["word_id"] not in missing

    r = c.put(
        f"/api/households/{hid}/pictures/{zib['word_id']}",
        files={"file": ("zib.png", PNG, "image/png")},
    )
    assert r.status_code == 200, r.text
    missing = [w["id"] for w in c.get(f"/api/households/{hid}/words/unpicturable").json()]
    assert zib["word_id"] not in missing
    assert c.get(words_url(hid)).json()[0]["picture"]["kind"] == "upload"


def test_edit_a_word(signed_in: SignedIn, cmudict: None) -> None:
    c, hid = signed_in()
    tar = add(c, hid, "Tar", categories=["toys"], min_age_months=30)
    url = f"{words_url(hid)}/{tar['id']}"

    r = c.patch(url, json={"ipa": syllables("t ao r")})
    assert r.status_code == 200, r.text
    assert r.json()["ipa"] == syllables("t ao r") and r.json()["ipa_source"] == "parent"
    # Setting it back to the dictionary's transcription says so again.
    assert c.patch(url, json={"ipa": syllables("t aa r")}).json()["ipa_source"] == "dictionary"

    r = c.patch(url, json={"categories": ["Pets"], "min_age_months": None})
    assert (r.json()["categories"], r.json()["min_age_months"]) == (["pets"], None)
    assert r.json()["ipa"] == syllables("t aa r")  # untouched fields stay
    assert c.patch(url, json={"picture_key": "emoji:🛢️"}).json()["picture"]["value"] == "🛢️"
    assert c.patch(url, json={"picture_key": ""}).json()["picture"] is None

    r = c.patch(url, json={"ipa": [["t", "r"]]})
    assert r.status_code == 422 and r.json()["code"] == "transcription_syllable_vowel"
    assert c.patch(f"{words_url(hid)}/999999", json={}).status_code == 404


# --- Delete ------------------------------------------------------------------------------------


def _hw(db: Session, word_id: int) -> HouseholdWord | None:
    db.expire_all()
    return db.get(HouseholdWord, word_id)


def test_deleting_an_unused_word_removes_it_with_its_picture_and_recordings(
    signed_in: SignedIn, db: Session
) -> None:
    c, hid = signed_in()
    zib = add(c, hid, "Zib", ipa=syllables("z ih b"))
    wid = zib["word_id"]
    assert (
        c.put(
            f"/api/households/{hid}/pictures/{wid}", files={"file": ("z.png", PNG, "image/png")}
        ).status_code
        == 200
    )
    rec = c.post(
        f"/api/households/{hid}/recordings",
        data={"word_id": wid},
        files={"file": ("z.webm", WEBM, "audio/webm")},
    )
    assert rec.status_code == 201
    r = c.delete(f"{words_url(hid)}/{zib['id']}")
    assert r.status_code == 204, r.text
    assert _hw(db, zib["id"]) is None  # nothing refers to it: gone for good
    assert db.exec(select(PictureUpload).where(PictureUpload.word_id == wid)).all() == []
    assert db.exec(select(WordRecording).where(WordRecording.word_id == wid)).all() == []
    assert db.exec(select(MediaFile).where(MediaFile.household_id == hid)).all() == []
    assert c.get(words_url(hid)).json() == []
    assert c.delete(f"{words_url(hid)}/{zib['id']}").status_code == 404


def test_a_word_in_an_active_target_or_a_draft_cannot_be_deleted(
    signed_in: SignedIn, db: Session, app: FastAPI
) -> None:
    c, hid = signed_in()
    kipper = add(c, hid, "Kipper", ipa=syllables("k ih", "p axr"), picture_key="emoji:🐟")
    child = create_child(c)
    draft = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "sound_position", "phoneme_id": "k", "position": "initial"}]},
    ).json()
    url = f"{words_url(hid)}/{kipper['id']}"
    r = c.delete(url)
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "household_word_in_use"
    assert r.json()["params"] == {"targets": 0, "drafts": 1}

    goal = c.post(f"/api/goals/{draft['id']}/approve").json()
    r = c.delete(url)
    assert r.json()["params"] == {"targets": 1, "drafts": 0}

    # Practise it, then put the target away: the word can go, but its id stays valid.
    session = c.post(f"/api/children/{child['id']}/sessions").json()
    target_id = goal["target_ids"][0]
    a = attempt_body("00000000-0000-4000-8000-000000000001", target_id, word_id=kipper["word_id"])
    r = c.post(f"/api/sessions/{session['id']}/attempts", json={"attempts": [a]})
    assert len(r.json()["accepted"]) == 1, r.text
    assert c.patch(f"/api/targets/{target_id}", json={"status": "archived"}).status_code == 200
    r = c.delete(url)
    assert r.status_code == 204, r.text
    row = _hw(db, kipper["id"])
    assert row is not None and isinstance(row.deleted_at, datetime)  # kept for history
    assert c.get(words_url(hid)).json() == []
    assert kipper["word_id"] not in {w["id"] for w in c.get(f"/api/households/{hid}/words").json()}
    assert c.patch(url, json={}).status_code == 404
    assert c.delete(url).status_code == 404
    assert find_dangling_ids(db, app.state.reference) == []
    # A late attempt on the deleted word (a queued batch) is still accepted.
    late = attempt_body(
        "00000000-0000-4000-8000-000000000002", target_id, word_id=kipper["word_id"]
    )
    r = c.post(f"/api/sessions/{session['id']}/attempts", json={"attempts": [late]})
    assert len(r.json()["accepted"]) == 1, r.text
    # The spelling is free again.
    again = add(c, hid, "Kipper", ipa=syllables("k ih", "p axr"))
    assert again["id"] != kipper["id"]
    # The archived target still lists the old id; reactivating it just drops the word: a
    # planned session never names the deleted hw: id (SPEC 5.4 delete rule).
    tw = db.exec(select(Target).where(Target.id == target_id)).one()
    assert tw.status == "archived"
    r = c.patch(f"/api/targets/{target_id}", json={"status": "active"})
    assert r.status_code == 200, r.text
    db.refresh(tw)
    assert tw.status == "active"
    planned = c.post(f"/api/children/{child['id']}/sessions")
    assert planned.status_code == 201, planned.text
    rounds = planned.json()["rounds"]
    named = {i.get("word_id") for rnd in rounds for i in rnd["items"]}
    assert rounds and named - {None}  # the target still plays, with its other words
    assert kipper["word_id"] not in named


# --- Isolation ---------------------------------------------------------------------------------


def test_other_households_never_see_a_household_word(
    signed_in: SignedIn, db: Session, app: FastAPI
) -> None:
    a, hid_a = signed_in("alpha")
    b, hid_b = signed_in("bravo")
    tar = add(a, hid_a, "Tar", ipa=syllables("t aa r"), picture_key="emoji:🛢️")
    url = f"{words_url(hid_a)}/{tar['id']}"
    assert b.get(words_url(hid_a)).status_code == 404
    assert b.get(words_url(hid_b)).json() == []
    assert b.patch(url, json={"ipa": syllables("t ao r")}).status_code == 404
    assert b.delete(url).status_code == 404
    assert b.patch(f"{words_url(hid_b)}/{tar['id']}", json={}).status_code == 404
    assert b.delete(f"{words_url(hid_b)}/{tar['id']}").status_code == 404
    assert tar["word_id"] not in {w["id"] for w in b.get(f"/api/households/{hid_b}/words").json()}
    # Not a duplicate for B, and B may add the same spelling.
    assert preview(b, hid_b, "tar").json()["route"] == "manual"
    add(b, hid_b, "Tar", ipa=syllables("t aa r"))

    # B's goals and pairs never use A's word.
    child_b = create_child(b, approach_id="minimal_pairs")
    draft = b.post(
        f"/api/children/{child_b['id']}/goals/from-lists",
        json={"picks": [{"kind": "pattern", "process_id": "fronting"}]},
    ).json()
    used = {w["word_id"] for t in draft["targets"] for w in t["words"]}
    assert tar["word_id"] not in used
    assert all(
        tar["word_id"] not in (p["word_a"], p["word_b"])
        for t in draft["targets"]
        for p in t["pair_sets"]
    )
    # B can't put A's word in an edited draft, a picture or a recording.
    target = draft["targets"][0] | {"words": [{"word_id": tar["word_id"], "role": "target"}]}
    r = b.put(f"/api/goals/{draft['id']}/targets", json={"targets": [target]})
    assert r.status_code == 422 and r.json()["code"] == "unknown_word"
    r = b.put(
        f"/api/households/{hid_b}/pictures/{tar['word_id']}",
        files={"file": ("t.png", PNG, "image/png")},
    )
    assert r.status_code == 404


def test_startup_check_reports_another_households_word(
    world_a: World, world_b: World, db: Session, app: FastAPI
) -> None:
    from app.models import TargetWord

    assert find_dangling_ids(db, app.state.reference) == []
    db.add(
        TargetWord(
            target_id=world_b.target_id, word_id=f"hw:{world_a.household_word_id}", role="target"
        )
    )
    db.commit()
    found = find_dangling_ids(db, app.state.reference)
    assert [(d.table, d.value) for d in found] == [
        ("target_word", f"hw:{world_a.household_word_id}")
    ]


# --- Household words in the engine (through the API) -----------------------------------------


def test_a_household_word_forms_a_minimal_pair_with_a_seed_word(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    tar = add(c, hid, "Tar", ipa=syllables("t aa r"), picture_key="emoji:🛢️")
    child = create_child(c, approach_id="minimal_pairs")
    draft = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "pattern", "process_id": "fronting"}]},
    ).json()
    pairs = {(p["word_a"], p["word_b"]): p for p in draft["targets"][0]["pair_sets"]}
    pair = pairs[("car", tar["word_id"])]
    assert pair["id"] == f"derived:fronting:car:{tar['word_id']}"
    assert pair["contrast"] == {"from": "k", "to": "t"} and pair["position"] == "initial"
    contrast = [w for w in draft["targets"][0]["words"] if w["word_id"] == tar["word_id"]]
    assert contrast == [{"word_id": tar["word_id"], "role": "contrast", "pair_set_id": pair["id"]}]

    # Without a picture the pair is listed as needing one rather than used.
    c.patch(f"{words_url(hid)}/{tar['id']}", json={"picture_key": ""})
    draft = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "pattern", "process_id": "fronting"}]},
    ).json()
    target = draft["targets"][0]
    assert all(tar["word_id"] not in (p["word_a"], p["word_b"]) for p in target["pair_sets"])
    assert any(p["word_b"] == tar["word_id"] for p in target["pairs_needing_picture"])
    assert tar["word_id"] in draft["unpicturable_words"]


def test_household_words_join_word_lists_with_interest_theming(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    kipper = add(
        c,
        hid,
        "Kipper",
        ipa=syllables("k ih", "p axr"),
        picture_key="emoji:🐟",
        categories=["pets"],
    )
    young = add(
        c,
        hid,
        "Kazoozle",
        ipa=syllables("k ax", "z uw", "z ax l"),
        picture_key="emoji:🎺",
        min_age_months=72,
    )
    pick = {"kind": "sound_position", "phoneme_id": "k", "position": "initial"}

    fan = create_child(c, interests=["pets"])
    words = [
        w["word_id"]
        for w in c.post(
            f"/api/children/{fan['id']}/goals/from-lists", json={"picks": [pick]}
        ).json()["targets"][0]["words"]
    ]
    assert words[0] == kipper["word_id"]  # the pets fan gets the pets word first
    assert young["word_id"] not in words  # too old for a 52-month-old

    other = create_child(c, interests=["vehicles"])
    words = [
        w["word_id"]
        for w in c.post(
            f"/api/children/{other['id']}/goals/from-lists", json={"picks": [pick]}
        ).json()["targets"][0]["words"]
    ]
    assert kipper["word_id"] in words and words[0] != kipper["word_id"]


def test_household_words_play_in_listening_and_say_it_rounds(signed_in: SignedIn) -> None:
    c, hid = signed_in()
    kipper = add(
        c,
        hid,
        "Kipper",
        ipa=syllables("k ih", "p axr"),
        picture_key="emoji:🐟",
        categories=["pets"],
    )
    child = create_child(c, approach_id="cycles", interests=["pets"])
    approve_k_goal(
        c, child["id"], kind="pattern", process_id="fronting", phoneme_id=None, position=None
    )
    s = c.post(f"/api/children/{child['id']}/sessions")
    assert s.status_code == 201, s.text
    rounds = s.json()["rounds"]
    assert [r["activity_id"] for r in rounds] == ["listening", "say_it", "listening"]
    for rnd in rounds[:2]:
        item = next(i for i in rnd["items"] if i["word_id"] == kipper["word_id"])
        assert item.get("word", item.get("label")) == "Kipper"
        assert item["picture"] == {"kind": "emoji", "value": "🐟"}
