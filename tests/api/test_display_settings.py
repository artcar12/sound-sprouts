"""Household display settings (SPEC 6, TASK-31, TASK-34.2, TASK-32.1): defaults, PATCH, isolation,
the migration."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlmodel import Session

from app.config import REPO_ROOT
from app.db import make_engine
from app.display_settings import DisplaySettings, read_display_settings
from app.models import Household
from tests.api.conftest import World

# The revision before display settings existed.
BEFORE_DISPLAY_SETTINGS = "ef2f69dfdd87"


DEFAULTS = {
    "show_review_badges": False,
    "terms": "plain",
    "walkthrough": True,
    "walkthrough_seen": [],
    "style": "soft",
}


def _url(hid: int) -> str:
    return f"/api/households/{hid}/display-settings"


def test_new_household_defaults_to_badges_off(signed_in) -> None:
    c, hid = signed_in()
    r = c.get(_url(hid))
    assert r.status_code == 200, r.text
    assert r.json() == {**DEFAULTS, "show_review_badges": False}


def test_new_household_defaults_to_plain_terms(signed_in) -> None:
    c, hid = signed_in()
    assert c.get(_url(hid)).json()["terms"] == "plain"


def test_patch_switches_terms_and_it_persists(signed_in) -> None:
    c, hid = signed_in()
    r = c.patch(_url(hid), json={"terms": "clinical"})
    assert r.status_code == 200, r.text
    assert r.json() == {**DEFAULTS, "terms": "clinical"}
    assert c.get(_url(hid)).json() == {**DEFAULTS, "terms": "clinical"}
    # Changing another key leaves terms alone.
    c.patch(_url(hid), json={"show_review_badges": True})
    assert c.get(_url(hid)).json() == {**DEFAULTS, "show_review_badges": True, "terms": "clinical"}
    r = c.patch(_url(hid), json={"terms": "plain"})
    assert r.json() == {**DEFAULTS, "show_review_badges": True, "terms": "plain"}


def test_patch_refuses_unknown_terms(signed_in) -> None:
    c, hid = signed_in()
    assert c.patch(_url(hid), json={"terms": "slp"}).status_code == 422
    assert c.patch(_url(hid), json={"terms": None}).status_code == 422
    assert c.get(_url(hid)).json()["terms"] == "plain"


def test_terms_are_per_household(world_a: World, world_b: World) -> None:
    r = world_a.client.patch(_url(world_a.household_id), json={"terms": "clinical"})
    assert r.status_code == 200
    assert world_b.client.get(_url(world_b.household_id)).json()["terms"] == "plain"
    assert world_a.client.get(_url(world_a.household_id)).json()["terms"] == "clinical"


def test_new_household_shows_tips_with_nothing_seen(signed_in) -> None:
    c, hid = signed_in()
    body = c.get(_url(hid)).json()
    assert body["walkthrough"] is True
    assert body["walkthrough_seen"] == []


def test_patch_hides_tips_and_changes_nothing_else(signed_in) -> None:
    c, hid = signed_in()
    c.patch(_url(hid), json={"terms": "clinical", "walkthrough_seen": ["scoring"]})
    r = c.patch(_url(hid), json={"walkthrough": False})
    assert r.status_code == 200, r.text
    expected = {
        **DEFAULTS,
        "terms": "clinical",
        "walkthrough": False,
        "walkthrough_seen": ["scoring"],
    }
    assert r.json() == expected
    assert c.get(_url(hid)).json() == expected


def test_patch_marks_a_step_seen_and_reopen_clears_it(signed_in) -> None:
    c, hid = signed_in()
    r = c.patch(_url(hid), json={"walkthrough_seen": ["scoring"]})
    assert r.status_code == 200, r.text
    assert r.json() == {**DEFAULTS, "walkthrough_seen": ["scoring"]}
    # A repeated id is stored once.
    r = c.patch(_url(hid), json={"walkthrough_seen": ["scoring", "scoring"]})
    assert r.json()["walkthrough_seen"] == ["scoring"]
    c.patch(_url(hid), json={"walkthrough": False})
    # Reopen from Settings: tips on and the one-time ones unseen again, in one PATCH.
    r = c.patch(_url(hid), json={"walkthrough": True, "walkthrough_seen": []})
    assert r.json() == DEFAULTS
    assert c.get(_url(hid)).json() == DEFAULTS


def test_patch_refuses_unknown_step_ids_and_bad_values(signed_in) -> None:
    c, hid = signed_in()
    assert c.patch(_url(hid), json={"walkthrough_seen": ["tour"]}).status_code == 422
    assert c.patch(_url(hid), json={"walkthrough_seen": ["scoring", "tour"]}).status_code == 422
    assert c.patch(_url(hid), json={"walkthrough_seen": "scoring"}).status_code == 422
    assert c.patch(_url(hid), json={"walkthrough_seen": None}).status_code == 422
    assert c.patch(_url(hid), json={"walkthrough": None}).status_code == 422
    assert c.patch(_url(hid), json={"walkthrough": "maybe"}).status_code == 422
    assert c.get(_url(hid)).json() == DEFAULTS


def test_stored_unknown_step_ids_are_dropped_on_read(signed_in, db: Session) -> None:
    c, hid = signed_in()
    household = db.get(Household, hid)
    assert household is not None
    household.display_settings = {"walkthrough_seen": ["retired_tip", "scoring"]}
    db.add(household)
    db.commit()
    assert c.get(_url(hid)).json() == {**DEFAULTS, "walkthrough_seen": ["scoring"]}


def test_new_household_defaults_to_the_soft_style(signed_in) -> None:
    c, hid = signed_in()
    assert c.get(_url(hid)).json()["style"] == "soft"


def test_patch_sets_the_style_alone_and_it_persists(signed_in) -> None:
    c, hid = signed_in()
    c.patch(_url(hid), json={"terms": "clinical", "walkthrough": False})
    for style in ("playful", "calm", "plain", "soft"):
        r = c.patch(_url(hid), json={"style": style})
        assert r.status_code == 200, r.text
        expected = {**DEFAULTS, "terms": "clinical", "walkthrough": False, "style": style}
        assert r.json() == expected
        assert c.get(_url(hid)).json() == expected


def test_patch_refuses_an_unknown_style_and_null(signed_in) -> None:
    c, hid = signed_in()
    c.patch(_url(hid), json={"style": "calm"})
    assert c.patch(_url(hid), json={"style": "dark"}).status_code == 422
    assert c.patch(_url(hid), json={"style": None}).status_code == 422
    assert c.patch(_url(hid), json={"style": ""}).status_code == 422
    assert c.get(_url(hid)).json()["style"] == "calm"


def test_style_is_per_household(world_a: World, world_b: World) -> None:
    r = world_a.client.patch(_url(world_a.household_id), json={"style": "playful"})
    assert r.status_code == 200
    assert world_b.client.get(_url(world_b.household_id)).json()["style"] == "soft"


def test_stored_unknown_style_reads_as_soft(signed_in, db: Session) -> None:
    """A style a later version added (or one since retired) shows the default, not an error."""
    c, hid = signed_in()
    household = db.get(Household, hid)
    assert household is not None
    household.display_settings = {"style": "neon", "terms": "clinical"}
    db.add(household)
    db.commit()
    assert c.get(_url(hid)).json() == {**DEFAULTS, "terms": "clinical"}
    # The next write stores a known value.
    r = c.patch(_url(hid), json={"show_review_badges": True})
    assert r.json() == {**DEFAULTS, "terms": "clinical", "show_review_badges": True}
    db.refresh(household)
    assert household.display_settings["style"] == "soft"


def test_patch_turns_badges_on_and_off(signed_in) -> None:
    c, hid = signed_in()
    r = c.patch(_url(hid), json={"show_review_badges": True})
    assert r.status_code == 200, r.text
    assert r.json() == {**DEFAULTS, "show_review_badges": True}
    assert c.get(_url(hid)).json() == {**DEFAULTS, "show_review_badges": True}
    r = c.patch(_url(hid), json={"show_review_badges": False})
    assert r.json() == {**DEFAULTS, "show_review_badges": False}
    assert c.get(_url(hid)).json() == {**DEFAULTS, "show_review_badges": False}


def test_empty_patch_changes_nothing(signed_in) -> None:
    c, hid = signed_in()
    c.patch(_url(hid), json={"show_review_badges": True})
    r = c.patch(_url(hid), json={})
    assert r.status_code == 200
    assert r.json() == {**DEFAULTS, "show_review_badges": True}


def test_patch_refuses_unknown_keys_and_bad_values(signed_in) -> None:
    c, hid = signed_in()
    assert c.patch(_url(hid), json={"show_badges": True}).status_code == 422
    assert c.patch(_url(hid), json={"show_review_badges": "maybe"}).status_code == 422
    assert c.patch(_url(hid), json={"show_review_badges": None}).status_code == 422
    assert c.get(_url(hid)).json() == {**DEFAULTS, "show_review_badges": False}


def test_patch_needs_csrf_header(signed_in) -> None:
    c, hid = signed_in()
    r = c.patch(_url(hid), json={"show_review_badges": True}, headers={"X-Requested-With": ""})
    assert r.status_code == 403


def test_settings_are_per_household(world_a: World, world_b: World) -> None:
    r = world_a.client.patch(_url(world_a.household_id), json={"show_review_badges": True})
    assert r.status_code == 200
    assert world_b.client.get(_url(world_b.household_id)).json() == DEFAULTS
    # B can neither read nor change A's settings: 404, same as a missing household.
    assert world_b.client.get(_url(world_a.household_id)).status_code == 404
    r = world_b.client.patch(_url(world_a.household_id), json={"show_review_badges": False})
    assert r.status_code == 404
    a_now = world_a.client.get(_url(world_a.household_id)).json()
    assert a_now == {**DEFAULTS, "show_review_badges": True}


def test_stored_keys_this_version_does_not_know_are_ignored(signed_in, db: Session) -> None:
    """A key written by a later version (or dropped since) doesn't break reads."""
    c, hid = signed_in()
    household = db.get(Household, hid)
    assert household is not None
    household.display_settings = {"show_review_badges": True, "retired_key": 3}
    db.add(household)
    db.commit()
    assert c.get(_url(hid)).json() == {**DEFAULTS, "show_review_badges": True}
    r = c.patch(_url(hid), json={"show_review_badges": False})
    assert r.json() == {**DEFAULTS, "show_review_badges": False}


def test_read_helper_fills_defaults() -> None:
    assert read_display_settings(Household(name="Fake", display_settings={})) == DisplaySettings()
    assert DisplaySettings().show_review_badges is False
    # A household stored before the terms key existed reads as plain (no migration).
    old = Household(name="Fake", display_settings={"show_review_badges": True})
    assert read_display_settings(old).terms == "plain"
    # And one stored before the walkthrough keys shows the tips, nothing seen.
    assert read_display_settings(old).walkthrough is True
    assert read_display_settings(old).walkthrough_seen == []
    # And one stored before the style key reads as soft.
    assert read_display_settings(old).style == "soft"
    for stored in (None, 3, "neon", ""):
        fake = Household(name="Fake", display_settings={"style": stored})
        assert read_display_settings(fake).style == "soft"


def test_migration_gives_an_existing_household_the_default(tmp_path: Path) -> None:
    """A household created before the column existed reads as badges off after upgrading."""
    url = f"sqlite:///{tmp_path / 'existing.db'}"
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, BEFORE_DISPLAY_SETTINGS)
    engine = make_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO household (name, settings) VALUES ('Old fake', '{}')"))
    engine.dispose()

    command.upgrade(cfg, "head")
    engine = make_engine(url)
    with Session(engine) as db:
        household = db.get(Household, 1)
        assert household is not None
        assert household.display_settings == {}
        assert read_display_settings(household).show_review_badges is False
        assert read_display_settings(household).terms == "plain"
        assert read_display_settings(household).style == "soft"
    engine.dispose()

    # And back down: the column goes, the household stays.
    command.downgrade(cfg, BEFORE_DISPLAY_SETTINGS)
    engine = make_engine(url)
    with engine.connect() as conn:
        cols = [r[1] for r in conn.execute(text("PRAGMA table_info(household)"))]
        assert "display_settings" not in cols
        assert conn.execute(text("SELECT name FROM household")).scalar_one() == "Old fake"
    engine.dispose()
