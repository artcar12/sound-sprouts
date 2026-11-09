"""Child profiles (SPEC 7): age from DOB, settings from age bands, band crossing, approach
change; manual level override (SPEC 11)."""

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Child, LevelChange, Target
from tests.api.conftest import NOW, FakeClock, approve_k_goal, create_child

BAND_4_TO_5 = {
    "session_minutes": [5, 10],
    "attempt_goal": [20, 40],
    "show_text": False,
    "reward_every": 5,
    "visual_complexity": "game",
    "listening_items": 8,
}
BAND_5_UP = {
    "session_minutes": [10, 15],
    "attempt_goal": [30, 50],
    "show_text": "optional",
    "reward_every": 8,
    "visual_complexity": "game",
    "listening_items": 10,
}


def test_create_child_copies_age_band(signed_in) -> None:
    c, hid = signed_in()
    child = create_child(c)
    assert child["household_id"] == hid
    assert child["age_months"] == 52
    assert child["settings"] == BAND_4_TO_5
    assert child["settings_source"] == "age_default"
    assert child["band_offer"] is None
    assert child["settings_moved_from"] is None
    assert child["approach"]["id"] == "traditional"
    assert child["approach"]["review_status"] == "unreviewed"
    assert child["approach"]["plain_name"] == "One sound at a time"


def test_no_age_is_stored(signed_in, db: Session) -> None:
    c, _ = signed_in()
    create_child(c)
    row = db.exec(select(Child)).one()
    assert not hasattr(row, "age_months")
    assert "age" not in str(row.settings)


def test_age_follows_the_clock(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child = create_child(c)
    clock.current = NOW + timedelta(days=28)
    assert c.get(f"/api/children/{child['id']}").json()["age_months"] == 53


def test_editing_settings_makes_them_custom(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    r = c.patch(
        f"/api/children/{child['id']}", json={"settings": BAND_4_TO_5 | {"reward_every": 3}}
    )
    assert r.status_code == 200
    assert r.json()["settings_source"] == "custom"
    assert r.json()["settings"]["reward_every"] == 3
    # Editing other fields leaves the settings alone.
    r = c.patch(f"/api/children/{child['id']}", json={"interests": ["animals"]})
    assert r.json()["settings_source"] == "custom"
    assert r.json()["interests"] == ["animals"]


def test_invalid_settings_refused(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    bad = BAND_4_TO_5 | {"attempt_goal": [0, 10]}
    assert c.patch(f"/api/children/{child['id']}", json={"settings": bad}).status_code == 422


def test_band_crossing_applies_to_age_default_child(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child = create_child(c, dob="2021-11-20")  # 59 months at NOW, 60 a few weeks later
    assert child["settings"] == BAND_4_TO_5
    clock.current = NOW + timedelta(days=20)
    later = c.get(f"/api/children/{child['id']}").json()
    assert later["age_months"] == 60
    assert later["settings"] == BAND_5_UP
    assert later["settings_source"] == "age_default"
    assert later["band_offer"] is None
    # Finding 8: the UI can tell the parent the settings just moved, until acknowledged.
    assert later["settings_moved_from"] == BAND_4_TO_5
    assert c.get(f"/api/children/{child['id']}").json()["settings_moved_from"] == BAND_4_TO_5
    r = c.post(f"/api/children/{child['id']}/age-defaults", json={"action": "acknowledge"})
    assert r.json()["settings_moved_from"] is None
    assert r.json()["settings"] == BAND_5_UP
    assert c.get(f"/api/children/{child['id']}").json()["settings_moved_from"] is None


def test_band_crossing_only_offers_to_custom_child(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child = create_child(c, dob="2021-11-20")
    custom = BAND_4_TO_5 | {"reward_every": 4}
    c.patch(f"/api/children/{child['id']}", json={"settings": custom})
    clock.current = NOW + timedelta(days=20)
    later = c.get(f"/api/children/{child['id']}").json()
    assert later["settings"] == custom  # never applied silently
    assert later["band_offer"] == BAND_5_UP

    # Dismissing keeps the custom settings and stops offering this band.
    r = c.post(f"/api/children/{child['id']}/age-defaults", json={"action": "dismiss"})
    assert r.json()["settings"] == custom
    assert r.json()["band_offer"] is None
    assert c.get(f"/api/children/{child['id']}").json()["band_offer"] is None


def test_accepting_band_offer(signed_in, clock: FakeClock) -> None:
    c, _ = signed_in()
    child = create_child(c, dob="2021-11-20")
    c.patch(f"/api/children/{child['id']}", json={"settings": BAND_4_TO_5 | {"reward_every": 4}})
    clock.current = NOW + timedelta(days=20)
    r = c.post(f"/api/children/{child['id']}/age-defaults", json={"action": "apply"})
    assert r.json()["settings"] == BAND_5_UP
    assert r.json()["settings_source"] == "age_default"


def test_unknown_approach_refused(signed_in) -> None:
    c, _ = signed_in()
    r = c.post(
        "/api/children",
        json={"name": "Fakey", "dob": "2022-01-01", "approach_id": "nope"},
    )
    assert r.status_code == 422


def test_household_required_when_ambiguous(signed_in, db: Session) -> None:
    from app.models import Household, Membership, User

    c, _hid = signed_in()
    user = db.exec(select(User)).one()
    other = Household(name="Second fake household")
    db.add(other)
    db.commit()
    db.add(Membership(user_id=user.id, household_id=other.id, role="member"))
    db.commit()
    body = {"name": "Fakey", "dob": "2022-01-01", "approach_id": "traditional"}
    assert c.post("/api/children", json=body).status_code == 422
    r = c.post("/api/children", json=body | {"household_id": other.id})
    assert r.status_code == 201
    assert r.json()["household_id"] == other.id


def test_approach_change(signed_in, db: Session) -> None:
    """SPEC 7: keep supported targets at their level with reset scheduler state and a
    LevelChange(approach_change); unsupported ones are shown and archived on confirmation."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    sound = approve_k_goal(c, child["id"])["target_ids"][0]
    pattern = approve_k_goal(
        c, child["id"], kind="pattern", process_id="fronting", phoneme_id=None, position=None
    )["target_ids"][0]
    t = db.get(Target, sound)
    t.scheduler_state = {"window": [1, 0, 1]}
    db.add(t)
    db.commit()

    preview = c.get(
        f"/api/children/{child['id']}/approach-change", params={"approach_id": "traditional"}
    ).json()
    assert [t["id"] for t in preview["kept"]] == [sound]
    assert [t["id"] for t in preview["unsupported"]] == [pattern]

    r = c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "traditional"})
    assert r.status_code == 409  # unsupported targets need confirmation
    assert c.get(f"/api/children/{child['id']}").json()["approach"]["id"] == "minimal_pairs"

    r = c.post(
        f"/api/children/{child['id']}/approach",
        json={"approach_id": "traditional", "archive_unsupported": True},
    )
    assert r.status_code == 200
    assert r.json()["approach"]["id"] == "traditional"
    db.expire_all()
    kept, archived = db.get(Target, sound), db.get(Target, pattern)
    assert kept.status == "active" and kept.level == "word" and kept.scheduler_state == {}
    assert archived.status == "archived"
    changes = db.exec(select(LevelChange).where(LevelChange.target_id == sound)).all()
    assert [(x.reason, x.from_level, x.to_level) for x in changes] == [
        ("approach_change", "word", "word")
    ]
    archived_changes = db.exec(select(LevelChange).where(LevelChange.target_id == pattern)).all()
    assert [(x.reason, x.to_status) for x in archived_changes] == [("approach_change", "archived")]


def test_approach_change_without_unsupported_needs_no_confirmation(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    r = c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "minimal_pairs"})
    assert r.status_code == 200


def test_manual_level_override(signed_in, db: Session) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    r = c.patch(f"/api/targets/{tid}", json={"level": "phrase"})
    assert r.status_code == 422
    assert "minimal_pairs" in r.json()["detail"]

    c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "traditional"})
    r = c.patch(f"/api/targets/{tid}", json={"level": "phrase"})
    assert r.status_code == 200
    assert r.json()["level"] == "phrase"
    r = c.patch(f"/api/targets/{tid}", json={"status": "mastered"})
    assert r.json()["status"] == "mastered"
    history = c.get(f"/api/targets/{tid}/level-changes").json()
    assert [(h["reason"], h["from_level"], h["to_level"]) for h in history][-2:] == [
        ("manual", "word", "phrase"),
        ("manual", "phrase", "phrase"),
    ]
    assert history[-1]["to_status"] == "mastered"


def test_delete_child_removes_everything(world_a, db: Session, settings) -> None:
    """The household's only child: every child-scoped table is empty afterwards and the
    child's recordings are gone from disk; the parent's recording and picture stay.
    tests/api/test_data_rights.py counts every table and file for a fully filled child."""
    from app.models import (
        Attempt,
        ConfusionAnalysis,
        ConfusionEntry,
        Goal,
        IntelligibilityProbe,
        LevelChange,
        MediaFile,
        PracticeSession,
        ProbeRating,
        Suggestion,
        TargetWord,
    )

    folder = settings.media_dir / str(world_a.household_id)
    assert (folder / world_a.confusion_key).is_file() and (folder / world_a.probe_key).is_file()
    r = world_a.client.delete(f"/api/children/{world_a.child_id}")
    assert r.status_code == 204
    db.expire_all()
    for model in (
        Child,
        Goal,
        Target,
        TargetWord,
        LevelChange,
        PracticeSession,
        Attempt,
        Suggestion,
        ConfusionEntry,
        ConfusionAnalysis,
        IntelligibilityProbe,
        ProbeRating,
    ):
        assert db.exec(select(model)).all() == [], model
    keys = set(db.exec(select(MediaFile.key)).all())
    assert keys == {world_a.recording_key, world_a.picture_key}
    assert {p.name for p in folder.iterdir()} == keys


def test_child_scoped_by_household_list(signed_in) -> None:
    c, _ = signed_in()
    create_child(c)
    create_child(c, name="Fakey Two")
    assert [x["name"] for x in c.get("/api/children").json()] == ["Testy McTestface", "Fakey Two"]


def _unused(_: TestClient) -> None:  # keep the import used for type checkers
    pass


def test_approach_change_moves_unsupported_levels(signed_in, db: Session) -> None:
    """Finding 2 / SPEC 7: a kept target at a level the new approach can't run moves to the
    nearest supported level (next lower first), and the preview says so."""
    c, _ = signed_in()
    child = create_child(c)  # traditional
    tid = approve_k_goal(c, child["id"])["target_ids"][0]
    assert c.patch(f"/api/targets/{tid}", json={"level": "phrase"}).status_code == 200
    preview = c.get(
        f"/api/children/{child['id']}/approach-change", params={"approach_id": "minimal_pairs"}
    ).json()
    assert preview["level_moves"] == [
        {"target_id": tid, "from_level": "phrase", "to_level": "word"}
    ]
    r = c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "minimal_pairs"})
    assert r.status_code == 200
    assert c.get(f"/api/targets/{tid}").json()["level"] == "word"
    last = c.get(f"/api/targets/{tid}/level-changes").json()[-1]
    assert (last["reason"], last["from_level"], last["to_level"]) == (
        "approach_change",
        "phrase",
        "word",
    )


def test_nearest_supported_level() -> None:
    from app.children import nearest_supported_level

    assert nearest_supported_level("phrase", frozenset({"word"})) == "word"
    assert nearest_supported_level("isolation", frozenset({"word", "sentence"})) == "word"
    assert nearest_supported_level("sentence", frozenset({"syllable", "phrase"})) == "phrase"
    assert nearest_supported_level("word", frozenset()) is None


def test_reactivating_unsupported_kind_refused(signed_in) -> None:
    """Finding 3: a target archived by an approach change can't be made active again under an
    approach that can't practise its kind."""
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    tid = approve_k_goal(
        c, child["id"], kind="pattern", process_id="fronting", phoneme_id=None, position=None
    )["target_ids"][0]
    c.post(
        f"/api/children/{child['id']}/approach",
        json={"approach_id": "traditional", "archive_unsupported": True},
    )
    r = c.patch(f"/api/targets/{tid}", json={"status": "active"})
    assert r.status_code == 422
    assert c.get(f"/api/targets/{tid}").json()["status"] == "archived"
    c.post(f"/api/children/{child['id']}/approach", json={"approach_id": "minimal_pairs"})
    assert c.patch(f"/api/targets/{tid}", json={"status": "active"}).status_code == 200


def _drop_listening_items(db: Session, child_id: int, source: str = "age_default") -> None:
    """A row as stored before TASK-11: no listening_items key."""
    row = db.get(Child, child_id)
    row.settings = {k: v for k, v in row.settings.items() if k != "listening_items"}
    row.settings_source = source
    db.add(row)
    db.commit()


def test_listening_items_is_a_setting_with_a_default_for_old_rows(signed_in, db: Session) -> None:
    """TASK-11: settings stored before listening_items existed read as their band's value
    (8 at 4 to 5); a PATCH sets it."""
    c, _ = signed_in()
    child = create_child(c)
    _drop_listening_items(db, child["id"])
    assert c.get(f"/api/children/{child['id']}").json()["settings"]["listening_items"] == 8
    r = c.patch(
        f"/api/children/{child['id']}", json={"settings": BAND_4_TO_5 | {"listening_items": 4}}
    )
    assert r.status_code == 200, r.text
    assert r.json()["settings"]["listening_items"] == 4
    assert r.json()["settings_source"] == "custom"
    bad = c.patch(
        f"/api/children/{child['id']}", json={"settings": BAND_4_TO_5 | {"listening_items": 0}}
    )
    assert bad.status_code == 422


def test_old_age_default_rows_get_their_bands_listening_items(signed_in, db: Session) -> None:
    """TASK-11 fix round 1 (SPEC 5.6): an age_default child stored without listening_items gets
    its band's value when read, with no band-move notice; a custom child's reads as 8."""
    c, _ = signed_in()
    for dob, band_value in (("2024-01-01", 6), ("2020-01-01", 10)):
        child = create_child(c, dob=dob)
        _drop_listening_items(db, child["id"])
        got = c.get(f"/api/children/{child['id']}").json()
        assert got["settings"]["listening_items"] == band_value
        assert got["settings_source"] == "age_default"
        assert got["settings_moved_from"] is None
        row = db.get(Child, child["id"])
        db.refresh(row)
        assert row.settings["listening_items"] == band_value  # stored, so later reads agree
        listed = {ch["id"]: ch for ch in c.get("/api/children").json()}
        assert listed[child["id"]]["settings"]["listening_items"] == band_value
    custom = create_child(c, dob="2020-01-01")
    _drop_listening_items(db, custom["id"], source="custom")
    got = c.get(f"/api/children/{custom['id']}").json()
    assert got["settings"]["listening_items"] == 8
    assert got["settings_source"] == "custom"


def test_stored_settings_with_unknown_keys_still_read(signed_in, db: Session) -> None:
    """TASK-40: a later release may store setting keys this one doesn't know; after a rollback
    the child still loads, plans a session and edits, while a request body with an unknown key
    is still refused."""
    c, _ = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    row = db.get(Child, child["id"])
    row.settings = dict(row.settings) | {"from_a_later_release": True}
    db.add(row)
    db.commit()

    r = c.get(f"/api/children/{child['id']}")
    assert r.status_code == 200, r.text
    assert r.json()["settings"] == BAND_4_TO_5
    assert c.get("/api/children").status_code == 200
    assert c.post(f"/api/children/{child['id']}/sessions").status_code == 201
    r = c.patch(
        f"/api/children/{child['id']}",
        json={"settings": BAND_4_TO_5 | {"from_a_later_release": True}},
    )
    assert r.status_code == 422
    r = c.patch(f"/api/children/{child['id']}", json={"settings": BAND_4_TO_5})
    assert r.status_code == 200, r.text
