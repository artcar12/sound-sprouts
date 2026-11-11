"""Kid mode's per-child color scheme (SPEC 6, 10; TASK-51). The parent picks it; nothing about
the child sets it. Every household and child here is obviously fake."""

from fastapi import FastAPI
from sqlmodel import Session

from app.api.children import KID_COLORS
from app.models import Child
from tests.api.conftest import World, build_world, create_child
from tests.api.test_data_rights import export


def test_a_new_child_starts_on_its_interest_theme_colors(signed_in) -> None:
    c, _ = signed_in("alpha")
    # Interests and name never pick a scheme.
    child = create_child(c, name="Pinky Testface", interests=["princess", "pink"])
    assert child["kid_colors"] == "theme"
    assert c.get(f"/api/children/{child['id']}").json()["kid_colors"] == "theme"


def test_every_scheme_can_be_saved_and_reads_back(world_a: World) -> None:
    c, url = world_a.client, f"/api/children/{world_a.child_id}"
    assert set(KID_COLORS) == {"theme", "blue", "pink", "mint", "lavender", "sunny", "peach"}
    for scheme in KID_COLORS:
        r = c.patch(url, json={"kid_colors": scheme})
        assert r.status_code == 200, r.text
        assert r.json()["kid_colors"] == scheme
        assert c.get(url).json()["kid_colors"] == scheme
        # Not a practice setting: the settings stay the age defaults.
        assert r.json()["settings_source"] == "age_default"
    assert [ch["kid_colors"] for ch in c.get("/api/children").json()] == ["peach"]


def test_a_patch_without_the_key_keeps_the_scheme(world_a: World) -> None:
    c, url = world_a.client, f"/api/children/{world_a.child_id}"
    c.patch(url, json={"kid_colors": "mint"})
    assert c.patch(url, json={"name": "Testy Renamed"}).json()["kid_colors"] == "mint"
    assert c.patch(url, json={"kid_colors": None}).json()["kid_colors"] == "mint"


def test_an_unknown_scheme_is_refused(world_a: World) -> None:
    c, url = world_a.client, f"/api/children/{world_a.child_id}"
    for bad in ("purple", "", "Blue", 3):
        r = c.patch(url, json={"kid_colors": bad})
        assert r.status_code == 422, bad
    assert c.get(url).json()["kid_colors"] == "theme"


def test_a_stored_unknown_value_reads_as_theme(world_a: World, db: Session) -> None:
    child = db.get(Child, world_a.child_id)
    assert child is not None
    child.kid_colors = "neon"  # a scheme a later release might have added, then removed
    db.add(child)
    db.commit()
    assert world_a.client.get(f"/api/children/{world_a.child_id}").json()["kid_colors"] == "theme"


def test_the_scheme_survives_settings_edits_and_an_age_band_reset(world_a: World) -> None:
    c, url = world_a.client, f"/api/children/{world_a.child_id}"
    c.patch(url, json={"kid_colors": "lavender"})
    settings = c.get(url).json()["settings"]
    r = c.patch(url, json={"settings": {**settings, "reward_every": settings["reward_every"] + 1}})
    assert r.json()["settings_source"] == "custom" and r.json()["kid_colors"] == "lavender"
    r = c.post(f"{url}/age-defaults", json={"action": "apply"})
    assert r.status_code == 200 and r.json()["kid_colors"] == "lavender"


def test_the_scheme_is_per_child_and_per_household(app: FastAPI, db: Session) -> None:
    a = build_world(app, db, "alpha")
    b = build_world(app, db, "bravo")
    second = create_child(a.client, name="Fakey")
    a.client.patch(f"/api/children/{a.child_id}", json={"kid_colors": "blue"})
    assert a.client.get(f"/api/children/{second['id']}").json()["kid_colors"] == "theme"
    assert b.client.get(f"/api/children/{b.child_id}").json()["kid_colors"] == "theme"
    # Another household cannot set it.
    r = b.client.patch(f"/api/children/{a.child_id}", json={"kid_colors": "pink"})
    assert r.status_code in (403, 404)
    assert a.client.get(f"/api/children/{a.child_id}").json()["kid_colors"] == "blue"


def test_the_child_export_carries_the_scheme(world_a: World) -> None:
    c = world_a.client
    c.patch(f"/api/children/{world_a.child_id}", json={"kid_colors": "sunny"})
    data, _ = export(c, f"/api/children/{world_a.child_id}/export")
    assert [row["kid_colors"] for row in data["tables"]["child"]] == ["sunny"]
    data, _ = export(c, f"/api/households/{world_a.household_id}/export")
    assert [row["kid_colors"] for row in data["tables"]["child"]] == ["sunny"]
