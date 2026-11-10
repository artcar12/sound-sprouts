"""Data export and delete per household and per child (SPEC 18, TASK-22 AC #1).

Completeness is checked against every table in the schema: a helper puts at least one row
belonging to the household (or the child) into every table, and the tests count rows per table
and media files on disk before and after. Every household, login and child is obviously fake.
"""

import io
import json
import uuid
import zipfile
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func
from sqlmodel import Session, SQLModel, select

from app.data_rights import EXPORT_TABLES, NOT_EXPORTED
from app.models import (
    Attempt,
    ConfusionAnalysis,
    MediaFile,
    PracticeSession,
    User,
)
from app.seed import add_member
from tests.api.conftest import (
    MP4,
    NOW,
    PASSWORD,
    WEBM,
    World,
    approve_k_goal,
    attempt_body,
    build_world,
    create_child,
    make_client,
)


def table_counts(db: Session) -> dict[str, int]:
    db.expire_all()
    return {
        name: db.exec(select(func.count()).select_from(table)).one()  # type: ignore[call-overload]
        for name, table in SQLModel.metadata.tables.items()
    }


def media_files(media_dir: Path) -> set[str]:
    if not media_dir.exists():
        return set()
    return {str(p.relative_to(media_dir)) for p in media_dir.rglob("*") if p.is_file()}


def fill_child(client: TestClient, db: Session, child_id: int, household_id: int) -> dict[str, Any]:
    """Every child-scoped table gets a row for this child: goal, target, target words, a level
    change, a session, an attempt with an attempt recording and an auto suggestion, an attempt
    recording no attempt names, a suggestion, a confusion entry with audio, an analysis, a
    probe with a recording and a rating."""
    goal = approve_k_goal(client, child_id)
    target_id = goal["target_ids"][0]
    r = client.patch(f"/api/targets/{target_id}", json={"level": "phrase"})
    assert r.status_code == 200, r.text
    session_id = client.post(f"/api/children/{child_id}/sessions").json()["id"]
    up = client.post(
        f"/api/sessions/{session_id}/recordings", files={"file": ("try.webm", WEBM, "audio/webm")}
    )
    assert up.status_code == 201, up.text
    key = up.json()["recording_key"]
    loose = client.post(
        f"/api/sessions/{session_id}/recordings", files={"file": ("try.mp4", MP4, "audio/mp4")}
    )
    assert loose.status_code == 201, loose.text
    r = client.post(
        f"/api/sessions/{session_id}/attempts",
        json={"attempts": [attempt_body(str(uuid.uuid4()), target_id, recording_key=key)]},
    )
    assert r.status_code == 200, r.text
    attempt = db.exec(select(Attempt).where(Attempt.recording_key == key)).one()
    attempt.auto_suggestion = {
        "provider": "fake",
        "result": "correct",
        "score": 90,
        "phonemes": [],
        "created_at": NOW.isoformat(),
    }
    db.add(attempt)
    entry = client.post(
        f"/api/children/{child_id}/confusion",
        data={"meant": "cookie", "heard": "tootie"},
        files={"file": ("said.webm", WEBM, "audio/webm")},
    )
    assert entry.status_code == 201, entry.text
    db.add(
        ConfusionAnalysis(
            child_id=child_id, entry_ids=[entry.json()["id"]], result={}, created_at=NOW
        )
    )
    db.commit()
    probe = client.post(f"/api/children/{child_id}/probes", json={"kind": "naming"}).json()
    rec = client.put(
        f"/api/probes/{probe['id']}/recording", files={"file": ("p.webm", WEBM, "audio/webm")}
    )
    assert rec.status_code == 200, rec.text
    link = client.post(f"/api/probes/{probe['id']}/rater-link", json={}).json()
    token = link["rater_link"]["token"]
    rated = TestClient(client.app, base_url="https://testserver").post(
        f"/api/rate/{token}",
        json={"rater_relation": "neighbour", "items": [{"understood": True}] * len(probe["items"])},
    )
    assert rated.status_code == 201, rated.text
    from app.models import Suggestion

    db.add(
        Suggestion(
            child_id=child_id,
            target_id=target_id,
            kind="level_up",
            detail={"from_level": "phrase", "to_level": "sentence"},
            status="open",
            created_at=NOW,
        )
    )
    db.commit()
    return {"session_id": session_id, "recording_key": key, "token": token}


def fill_household(world: World, db: Session) -> None:
    """The household-only tables the world fixture leaves empty: the redaction list."""
    r = world.client.put(
        f"/api/households/{world.household_id}/redaction-terms",
        json={"terms": [{"kind": "slp", "text": "Dr Fakename"}]},
    )
    assert r.status_code == 200, r.text
    fill_child(world.client, db, world.child_id, world.household_id)
    # An audit event (TASK-36): the child's data was downloaded once.
    r = world.client.get(f"/api/children/{world.child_id}/export")
    assert r.status_code == 200, r.text


def export(client: TestClient, url: str) -> tuple[dict[str, Any], zipfile.ZipFile]:
    r = client.get(url)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/zip"
    assert r.headers["cache-control"] == "private, no-store"
    zf = zipfile.ZipFile(io.BytesIO(r.content))
    return json.loads(zf.read("data.json")), zf


# --- Coverage guard ----------


def test_every_table_is_exported_or_named_as_not_exported() -> None:
    tables = set(SQLModel.metadata.tables)
    assert set(EXPORT_TABLES) | set(NOT_EXPORTED) == tables
    assert not set(EXPORT_TABLES) & set(NOT_EXPORTED)


# --- Export ----------


def test_household_export_holds_every_row_and_file_of_the_household(
    app: FastAPI, db: Session, settings
) -> None:
    other = build_world(app, db, "bravo")
    world = build_world(app, db, "alpha")
    fill_household(world, db)
    data, zf = export(world.client, f"/api/households/{world.household_id}/export")
    r = world.client.get(f"/api/households/{world.household_id}/export")
    disposition = r.headers["content-disposition"]
    assert f'filename="sound-sprouts-household-{world.household_id}-2026-11-05.zip"' in disposition
    assert "alpha" not in disposition and "Testy" not in disposition

    assert data["format"] == "sound-sprouts-export"
    assert data["scope"] == "household"
    assert data["household"]["id"] == world.household_id
    assert data["household"]["members"] == [{"email": "alpha@example.test", "role": "owner"}]
    assert "display_settings" in data["household"]
    assert data["household"]["recording_retention"] == "keep"
    # Every exported table has rows here, and they all belong to this household.
    rows = data["tables"]
    for table in EXPORT_TABLES:
        assert rows[table], table
    assert {c["id"] for c in rows["child"]} == {world.child_id}
    assert all(m["household_id"] == world.household_id for m in rows["media_file"])
    assert rows["child"][0]["nicknames"] == []
    assert rows["redaction_term"][0]["text"] == "Dr Fakename"
    assert any(a["auto_suggestion"] for a in rows["attempt"])
    # Rater tokens never leave; the expiry does.
    for probe in rows["intelligibility_probe"]:
        assert "rater_token" not in probe
        assert "rater_token_expires" in probe
    blob = json.dumps(data)
    assert world.rater_token not in blob and "password" not in blob
    # No row of the other household, by id.
    assert other.child_id not in {c["id"] for c in rows["child"]}
    assert other.recording_key not in blob and other.picture_key not in blob

    # Every media file of the household is in the zip, under media/, with its bytes.
    keys = {m["key"] for m in rows["media_file"]}
    on_disk = {
        p.name for p in (settings.media_dir / str(world.household_id)).iterdir() if p.is_file()
    }
    assert keys == on_disk
    names = set(zf.namelist())
    assert "README.txt" in names
    for m in rows["media_file"]:
        assert m["file"] in names and m["file"].startswith("media/")
        assert (
            zf.read(m["file"])
            == (settings.media_dir / str(world.household_id) / m["key"]).read_bytes()
        )
    assert {n for n in names if n.startswith("media/")} == {m["file"] for m in rows["media_file"]}


def test_child_export_holds_only_that_child(app: FastAPI, db: Session, settings) -> None:
    world = build_world(app, db, "alpha")
    sibling = create_child(world.client, name="Fakey Sibling")
    fill_child(world.client, db, sibling["id"], world.household_id)
    fill_child(world.client, db, world.child_id, world.household_id)
    data, zf = export(world.client, f"/api/children/{world.child_id}/export")
    assert data["scope"] == "child"
    assert data["household"] is None
    rows = data["tables"]
    assert {c["id"] for c in rows["child"]} == {world.child_id}
    for table in ("goal", "target", "session", "suggestion", "confusion_entry"):
        assert rows[table] and all(r["child_id"] == world.child_id for r in rows[table]), table
    sessions = {s["id"] for s in rows["session"]}
    assert all(a["session_id"] in sessions for a in rows["attempt"])
    # Household tables are not part of a child's export; the child's recordings are.
    for table in ("redaction_term", "household_word", "word_recording", "picture_upload"):
        assert rows[table] == [], table
    kinds = {m["kind"] for m in rows["media_file"]}
    assert kinds == {"attempt_recording", "confusion_audio", "probe"}
    sibling_keys = set(
        db.exec(select(MediaFile.key).where(MediaFile.child_id == sibling["id"])).all()
    )
    assert sibling_keys and not sibling_keys & {m["key"] for m in rows["media_file"]}
    assert all(m["file"] in zf.namelist() for m in rows["media_file"])


def test_export_of_a_child_with_no_data(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    data, zf = export(c, f"/api/children/{child['id']}/export")
    assert [x["id"] for x in data["tables"]["child"]] == [child["id"]]
    assert data["tables"]["attempt"] == [] and data["tables"]["media_file"] == []
    assert set(zf.namelist()) == {"data.json", "README.txt"}


def test_export_names_a_missing_file_instead_of_failing(
    app: FastAPI, db: Session, settings
) -> None:
    world = build_world(app, db, "alpha")
    (settings.media_dir / str(world.household_id) / world.picture_key).unlink()
    data, zf = export(world.client, f"/api/households/{world.household_id}/export")
    row = next(m for m in data["tables"]["media_file"] if m["key"] == world.picture_key)
    assert row["file"] is None
    assert not any(world.picture_key in n for n in zf.namelist())


def test_exports_are_refused_across_households(world_a: World, world_b: World) -> None:
    c = world_a.client
    assert c.get(f"/api/children/{world_b.child_id}/export").status_code == 404
    assert c.get(f"/api/households/{world_b.household_id}/export").status_code == 404
    anon = make_client(c.app)  # type: ignore[arg-type]
    assert anon.get(f"/api/children/{world_a.child_id}/export").status_code == 401


# --- Child delete ----------


def test_delete_child_removes_every_row_and_recording_of_the_child(
    app: FastAPI, db: Session, settings
) -> None:
    """Counts every table and every file before and after: deleting a fully filled child puts
    the database and the media folder back exactly where they were before the child existed."""
    world = build_world(app, db, "alpha")
    before_rows = table_counts(db)
    before_files = media_files(settings.media_dir)
    child = create_child(world.client, name="Fakey Gone", nicknames=["Fakester"])
    fill_child(world.client, db, child["id"], world.household_id)
    filled = table_counts(db)
    child_tables = {
        "child", "goal", "target", "target_word", "level_change", "session", "attempt",
        "suggestion", "confusion_entry", "confusion_analysis", "intelligibility_probe",
        "probe_rating", "media_file",
    }  # fmt: skip
    for table in child_tables:
        assert filled[table] > before_rows[table], table
    assert len(media_files(settings.media_dir)) == len(before_files) + 4

    r = world.client.delete(f"/api/children/{child['id']}")
    assert r.status_code == 204
    # Back where it was, plus the one audit event that says the child was deleted (TASK-36).
    assert table_counts(db) == before_rows | {"audit_event": before_rows["audit_event"] + 1}
    assert media_files(settings.media_dir) == before_files


# --- Household delete ----------


def delete_household(client: TestClient, household_id: int, password: str = PASSWORD):
    return client.request("DELETE", f"/api/households/{household_id}", json={"password": password})


def test_delete_household_removes_everything_it_owns(app: FastAPI, db: Session, settings) -> None:
    """Another household exists throughout; after the delete, every table and the media folder
    are exactly as they were before this household was created."""
    other = build_world(app, db, "bravo")
    before_rows = table_counts(db)
    before_files = media_files(settings.media_dir)
    world = build_world(app, db, "alpha")
    fill_household(world, db)
    filled = table_counts(db)
    for table, n in filled.items():
        assert n > before_rows[table], table  # every table holds a row of this household
    assert (settings.media_dir / str(world.household_id)).is_dir()

    r = delete_household(world.client, world.household_id)
    assert r.status_code == 204, r.text
    # Back where it was, plus the delete's own audit event (ids and a time; TASK-36).
    assert table_counts(db) == before_rows | {"audit_event": before_rows["audit_event"] + 1}
    assert media_files(settings.media_dir) == before_files
    assert not (settings.media_dir / str(world.household_id)).exists()
    # The login ended with it: the cookie is cleared and the old one no longer works.
    assert "ss_session" in r.headers.get("set-cookie", "")
    assert world.client.get("/api/auth/me").status_code == 401
    assert world.client.get(f"/api/children/{world.child_id}").status_code == 401
    # The other household is untouched and still signed in.
    assert other.client.get(f"/api/children/{other.child_id}").status_code == 200
    assert other.client.get(f"/api/media/{other.recording_key}").status_code == 200
    # The deleted login can't sign in again.
    again = make_client(app)
    r = again.post("/api/auth/login", json={"email": "alpha@example.test", "password": PASSWORD})
    assert r.status_code == 401


def test_delete_household_needs_the_password(world_a: World, db: Session, settings) -> None:
    """A refused delete changes nothing: every table count, every file, the memberships and
    the login stay (SPEC 20)."""
    from app.models import Membership

    fill_household(world_a, db)
    rows = table_counts(db)
    files = media_files(settings.media_dir)
    members = db.exec(select(Membership)).all()
    r = delete_household(world_a.client, world_a.household_id, "wrong password")
    assert r.status_code == 403
    assert r.json()["code"] == "reauth_failed"
    r = world_a.client.request("DELETE", f"/api/households/{world_a.household_id}", json={})
    assert r.status_code == 422
    assert table_counts(db) == rows
    assert media_files(settings.media_dir) == files
    assert db.exec(select(Membership)).all() == members
    assert world_a.client.get("/api/auth/me").status_code == 200
    assert world_a.client.get(f"/api/children/{world_a.child_id}").status_code == 200


def test_delete_household_is_owner_only_and_household_scoped(
    app: FastAPI, db: Session, settings, world_a: World, world_b: World
) -> None:
    from app.auth import hash_password
    from app.models import Membership, User

    member = User(email="member@example.test", password_hash=hash_password(PASSWORD))
    db.add(member)
    db.commit()
    member_id = member.id
    db.add(Membership(user_id=member_id, household_id=world_a.household_id, role="member"))  # type: ignore[arg-type]
    db.commit()
    fill_household(world_a, db)
    c = make_client(app)
    c.post("/api/auth/login", json={"email": "member@example.test", "password": PASSWORD})
    rows = table_counts(db)
    files = media_files(settings.media_dir)
    members = db.exec(select(Membership)).all()
    r = delete_household(c, world_a.household_id)
    assert r.status_code == 403 and r.json()["code"] == "owner_only"
    # Another household's id looks like it doesn't exist.
    assert delete_household(world_a.client, world_b.household_id).status_code == 404
    # Neither refusal changed anything: rows, files, memberships, both logins.
    assert table_counts(db) == rows
    assert media_files(settings.media_dir) == files
    assert db.exec(select(Membership)).all() == members
    assert c.get("/api/auth/me").status_code == 200
    assert world_a.client.get("/api/auth/me").status_code == 200
    # A member of the deleted household who belongs nowhere else goes with it.
    assert delete_household(world_a.client, world_a.household_id).status_code == 204
    db.expire_all()
    assert db.get(User, member_id) is None
    assert c.get("/api/auth/me").status_code == 401


def test_a_user_in_another_household_keeps_their_login(
    app: FastAPI, db: Session, world_a: World, world_b: World
) -> None:
    from app.models import Membership, User

    bravo = db.exec(select(User).where(User.email == "bravo@example.test")).one()
    db.add(Membership(user_id=bravo.id, household_id=world_a.household_id, role="member"))  # type: ignore[arg-type]
    db.commit()
    assert delete_household(world_a.client, world_a.household_id).status_code == 204
    db.expire_all()
    assert db.get(User, bravo.id) is not None
    me = world_b.client.get("/api/auth/me").json()
    assert [h["id"] for h in me["households"]] == [world_b.household_id]


@pytest.mark.parametrize("path", ["/api/households/{hid}/export", "/api/children/{cid}/export"])
def test_exports_are_not_cached(world_a: World, path: str) -> None:
    url = path.format(hid=world_a.household_id, cid=world_a.child_id)
    r = world_a.client.get(url)
    assert r.headers["cache-control"] == "private, no-store"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_session_rows_survive_nothing_after_household_delete(
    app: FastAPI, db: Session, world_a: World
) -> None:
    """The attempt queue's sessions are gone, so a queued batch from a device answers 401
    (signed out) rather than writing anywhere."""
    sid = world_a.session_id
    assert delete_household(world_a.client, world_a.household_id).status_code == 204
    db.expire_all()
    assert db.get(PracticeSession, sid) is None
    r = world_a.client.post(
        f"/api/sessions/{sid}/attempts", json={"attempts": [attempt_body(str(uuid.uuid4()), 1)]}
    )
    assert r.status_code == 401


def test_household_export_lists_added_member(app: FastAPI, db: Session) -> None:
    """A member added with add_member shows up in the household export's members list
    (TASK-46)."""
    world = build_world(app, db, "alpha")
    add_member(
        db,
        world.household_id,
        "added@example.test",
        "a fine horse battery staple",
        "member",
    )
    data, _ = export(world.client, f"/api/households/{world.household_id}/export")
    members = data["household"]["members"]
    assert {"email": "alpha@example.test", "role": "owner"} in members
    assert {"email": "added@example.test", "role": "member"} in members


def test_delete_household_removes_added_member_with_no_other_household(
    app: FastAPI, db: Session, world_a: World
) -> None:
    """A member added to a household is deleted when the household is deleted and they belong
    nowhere else (TASK-46)."""
    user = add_member(
        db,
        world_a.household_id,
        "added@example.test",
        "a fine horse battery staple",
        "member",
    )
    user_id = user.id
    fill_household(world_a, db)
    assert delete_household(world_a.client, world_a.household_id).status_code == 204
    db.expire_all()
    assert db.get(User, user_id) is None


def test_delete_household_keeps_added_member_in_another_household(
    app: FastAPI, db: Session, world_a: World, world_b: World
) -> None:
    """A member who also belongs to another household keeps their login when one household is
    deleted (TASK-46)."""
    user = add_member(
        db,
        world_a.household_id,
        "added@example.test",
        "a fine horse battery staple",
        "member",
    )
    from app.models import Membership

    db.add(Membership(user_id=user.id, household_id=world_b.household_id, role="member"))  # type: ignore[arg-type]
    db.commit()
    user_id = user.id
    assert delete_household(world_a.client, world_a.household_id).status_code == 204
    db.expire_all()
    assert db.get(User, user_id) is not None
    kept = db.get(User, user_id)
    assert kept is not None
    assert kept.email == "added@example.test"
