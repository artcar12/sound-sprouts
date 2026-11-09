"""Goals (SPEC 8): pick-from-lists drafts, review, edit, approve; flags never stored; review
status exposed (AC7)."""

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Goal, Target, TargetWord
from tests.api.conftest import NOW, FakeClock, create_child, login

S_PICK = {"kind": "sound", "phoneme_id": "s"}  # /s/ mastery norm is 60 months in the seed


def _draft(c: TestClient, child_id: int, *picks: dict) -> dict:
    r = c.post(f"/api/children/{child_id}/goals/from-lists", json={"picks": list(picks)})
    assert r.status_code == 201, r.text
    return r.json()


def test_draft_from_lists(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    goal = _draft(c, child["id"], {"kind": "pattern", "process_id": "fronting"})
    assert goal["status"] == "draft"
    assert goal["source"] == "lists"
    target = goal["targets"][0]
    assert target["process"]["id"] == "fronting"
    assert target["process"]["review_status"] == "unreviewed"
    # Both forms of the name travel with the ref; the UI picks by the terms setting.
    assert target["process"]["name"] == "Velar fronting"
    assert target["process"]["plain_name"] == "Saying t for k and d for g"
    assert target["words"]
    assert {p["id"] for p in target["pair_sets"]} == {"derived:fronting:key:tea"}
    assert goal["approach"] == {
        "id": "minimal_pairs",
        "name": "Minimal pairs",
        "plain_name": "Word pairs (key and tea)",
        "review_status": "unreviewed",
    }


def test_flags_never_stored_and_follow_age(signed_in, db: Session, clock: FakeClock) -> None:
    c, _ = signed_in()
    child = create_child(c)  # 52 months
    goal = _draft(c, child["id"], S_PICK)
    flags = goal["targets"][0]["flags"]
    assert [(f["kind"], f["child_age_months"]) for f in flags] == [("typical_for_age", 52)]
    assert flags[0]["review_status"] == "unreviewed"

    stored = db.get(Goal, goal["id"])
    assert "flag" not in str(stored.proposal)
    assert "typical_for_age" not in str(stored.proposal)
    assert "child_age_months" not in str(stored.proposal)

    clock.current = NOW + timedelta(days=365)
    login(c, "solo@example.test")  # the login session has expired by then
    again = c.get(f"/api/goals/{goal['id']}").json()
    assert [(f["kind"], f["child_age_months"]) for f in again["targets"][0]["flags"]] == [
        ("beyond_typical", 64)
    ]


def test_bad_picks_refused(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    for pick in (
        {"kind": "pattern", "process_id": "nope"},
        {"kind": "sound", "phoneme_id": "iy"},  # a vowel
        {"kind": "sound_position", "phoneme_id": "k"},  # no position
    ):
        r = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pick]})
        assert r.status_code == 422, pick
    r = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": []})
    assert r.status_code == 422


def test_edit_then_approve_creates_targets(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child = create_child(c)
    goal = _draft(
        c, child["id"], {"kind": "sound_position", "phoneme_id": "k", "position": "initial"}
    )
    target = goal["targets"][0]
    words = [w for w in target["words"] if w["role"] == "target"][:3]
    edited = {
        "targets": [
            {
                "kind": target["kind"],
                "phoneme_id": "k",
                "position": "initial",
                "in_cluster": None,
                "level": "phrase",
                "words": words,
            }
        ]
    }
    r = c.put(f"/api/goals/{goal['id']}/targets", json=edited)
    assert r.status_code == 200, r.text
    assert r.json()["targets"][0]["level"] == "phrase"
    assert len(r.json()["targets"][0]["words"]) == 3
    assert r.json()["targets"][0]["flags"]  # recomputed on every read

    r = c.post(f"/api/goals/{goal['id']}/approve")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "approved"
    assert body["approved_at"]
    [tid] = body["target_ids"]
    row = db.get(Target, tid)
    assert (row.kind, row.phoneme_id, row.position, row.in_cluster, row.level, row.status) == (
        "sound_position",
        "k",
        "initial",
        None,
        "phrase",
        "active",
    )
    stored = db.exec(select(TargetWord).where(TargetWord.target_id == tid)).all()
    assert [w.word_id for w in stored] == [w["word_id"] for w in words]

    # Approved goals can't be edited or approved again.
    assert c.put(f"/api/goals/{goal['id']}/targets", json=edited).status_code == 409
    assert c.post(f"/api/goals/{goal['id']}/approve").status_code == 409


def test_edit_refuses_unknown_words_and_unsupported_levels(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    goal = _draft(c, child["id"], {"kind": "pattern", "process_id": "fronting"})
    base = {"kind": "pattern", "process_id": "fronting", "level": "word"}
    bad_word = base | {"words": [{"word_id": "not-a-word", "role": "target"}]}
    r = c.put(f"/api/goals/{goal['id']}/targets", json={"targets": [bad_word]})
    assert r.status_code == 422
    bad_pair = base | {
        "words": [{"word_id": "tea", "role": "contrast", "pair_set_id": "derived:x:y:z"}]
    }
    r = c.put(f"/api/goals/{goal['id']}/targets", json={"targets": [bad_pair]})
    assert r.status_code == 422
    bad_level = base | {"level": "sentence", "words": []}
    r = c.put(f"/api/goals/{goal['id']}/targets", json={"targets": [bad_level]})
    assert r.status_code == 422


def test_regenerate_archives_old_draft(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    first = _draft(c, child["id"], S_PICK)
    r = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "sound", "phoneme_id": "k"}], "replaces_goal_id": first["id"]},
    )
    assert r.status_code == 201
    assert c.get(f"/api/goals/{first['id']}").json()["status"] == "archived"
    goals = c.get(f"/api/children/{child['id']}/goals").json()
    assert [g["status"] for g in goals] == ["archived", "draft"]


def test_archive_goal(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    goal = _draft(c, child["id"], S_PICK)
    r = c.post(f"/api/goals/{goal['id']}/archive")
    assert r.json()["status"] == "archived"
    assert c.post(f"/api/goals/{goal['id']}/approve").status_code == 409


def test_reference_exposes_review_status(client: TestClient, signed_in) -> None:
    c, _ = signed_in()
    ref = c.get("/api/reference").json()
    assert ref["phonemes"]["k"]["review"]["status"] == "unreviewed"
    assert ref["processes"]["fronting"]["review"]["status"] == "unreviewed"
    assert ref["approaches"]["cycles"]["review"]["status"] == "unreviewed"
    assert ref["activities"]["minimal_pairs"]["levels"] == ["word"]
    assert ref["age_defaults"][0]["max_age_months"] == 47


def test_reference_carries_plain_and_clinical_forms(client: TestClient, signed_in) -> None:
    c, _ = signed_in()
    ref = c.get("/api/reference").json()
    assert ref["processes"]["fronting"]["name"] == "Velar fronting"
    assert ref["processes"]["fronting"]["plain_name"] == "Saying t for k and d for g"
    assert ref["processes"]["fronting"]["plain_description"] is None  # falls back in the UI
    assert ref["processes"]["fronting"]["plain_heard"] == "Says t for k or d for g (tat for cat)"
    assert ref["approaches"]["cycles"]["plain_name"] == "Sound patterns in turns"
    assert ref["phonemes"]["th_voiceless"]["plain_name"] == "th (as in thin)"
    assert ref["phonemes"]["iy"]["plain_name"] is None  # vowels show as /ipa/


def test_kind_the_approach_does_not_take_is_refused(signed_in) -> None:
    """Finding 1: a traditional child can't draft or approve a pattern target."""
    c, _ = signed_in()
    child = create_child(c)  # traditional: sound and sound_position only
    pattern = {"kind": "pattern", "process_id": "fronting"}
    r = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pattern]})
    assert r.status_code == 422
    assert "minimal_pairs" in r.json()["detail"] and "cycles" in r.json()["detail"]

    goal = _draft(c, child["id"], S_PICK)
    edit = {
        "targets": [pattern | {"level": "word", "words": [{"word_id": "key", "role": "target"}]}]
    }
    assert c.put(f"/api/goals/{goal['id']}/targets", json=edit).status_code == 422


def test_target_needs_a_word(signed_in) -> None:
    """Finding 5: an empty word list is refused on edit and approve."""
    c, _ = signed_in()
    child = create_child(c)
    goal = _draft(c, child["id"], S_PICK)
    empty = {"targets": [S_PICK | {"level": "word", "words": []}]}
    assert c.put(f"/api/goals/{goal['id']}/targets", json=empty).status_code == 422
    contrast_only = {
        "targets": [
            {
                "kind": "sound_position",
                "phoneme_id": "k",
                "position": "initial",
                "words": [
                    {
                        "word_id": "tea",
                        "role": "contrast",
                        "pair_set_id": "derived:fronting:key:tea",
                    }
                ],
            }
        ]
    }
    assert c.put(f"/api/goals/{goal['id']}/targets", json=contrast_only).status_code == 422


def test_notes_and_unmapped_stored_as_plain_strings_read_back_uncoded(
    signed_in, db: Session
) -> None:
    """A goal stored before TASK-34.4 has notes and unmapped items as English strings: they
    read back through the API with no code, shown as written (StoredProposal validators)."""
    c, _ = signed_in()
    child = create_child(c)
    goal = _draft(c, child["id"], S_PICK)
    stored = db.get(Goal, goal["id"])
    assert stored is not None
    stored.proposal = {
        **stored.proposal,
        "notes": ["Merged two goals for /k/."],
        "unmapped": ["Will answer wh- questions"],
    }
    db.add(stored)
    db.commit()

    r = c.get(f"/api/goals/{goal['id']}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["notes"] == [{"text": "Merged two goals for /k/.", "code": None, "params": {}}]
    assert [(u["text"], u["code"], u["params"]) for u in body["unmapped"]] == [
        ("Will answer wh- questions", None, {})
    ]
