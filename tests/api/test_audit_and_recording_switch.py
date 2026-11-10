"""The audit log of exports, deletes and retention changes, and the per-child switch for
recording tries (SPEC 18, TASK-36 AC #6 and #7). Every household, login and child is obviously
fake."""

from fastapi import FastAPI
from sqlmodel import Session, select

from app.models import AuditEvent, MediaFile
from app.seed import add_member
from tests.api.conftest import NOW, PASSWORD, WEBM, World, build_world, create_child, make_client
from tests.api.test_data_rights import media_files


def events(db: Session, household_id: int) -> list[tuple[str, int, str | None]]:
    db.expire_all()
    rows = db.exec(
        select(AuditEvent).where(AuditEvent.household_id == household_id).order_by(AuditEvent.id)  # type: ignore[arg-type]
    ).all()
    return [(e.action, e.target_id, e.detail) for e in rows]


def audit(client, household_id: int):
    return client.get(f"/api/households/{household_id}/audit-events")


def test_exports_deletes_and_retention_changes_are_logged_without_content(
    world_a: World, world_b: World, db: Session
) -> None:
    c, hid = world_a.client, world_a.household_id
    assert c.get(f"/api/children/{world_a.child_id}/export").status_code == 200
    assert c.get(f"/api/households/{hid}/export").status_code == 200
    r = c.patch(f"/api/households/{hid}/retention", json={"recording_retention": "90_days"})
    assert r.status_code == 200
    # Saving the same window again is not a change.
    c.patch(f"/api/households/{hid}/retention", json={"recording_retention": "90_days"})
    second = create_child(c, name="Fakey")
    assert c.delete(f"/api/children/{second['id']}").status_code == 204
    assert events(db, hid) == [
        ("export_child", world_a.child_id, None),
        ("export_household", hid, None),
        ("retention_change", hid, "90_days"),
        ("delete_child", second["id"], None),
    ]
    assert events(db, world_b.household_id) == []

    body = audit(c, hid).json()
    assert [e["action"] for e in body] == [
        "delete_child",
        "retention_change",
        "export_household",
        "export_child",
    ]
    assert body[0]["child_id"] == second["id"] and body[0]["child_name"] is None  # gone
    assert body[3]["child_name"] == "Testy McTestface"
    assert body[1]["recording_retention"] == "90_days"
    assert {e["by"] for e in body} == {"alpha@example.test"}
    # Nothing but ids, actions, times and the window is stored.
    stored = db.exec(select(AuditEvent)).all()
    for e in stored:
        assert set(e.model_dump()) == {
            "id",
            "household_id",
            "user_id",
            "action",
            "target_id",
            "detail",
            "created_at",
        }


def test_the_audit_log_is_for_the_owner_of_that_household_only(
    app: FastAPI, db: Session, world_a: World, world_b: World
) -> None:
    from app.auth import hash_password
    from app.models import Membership, User

    member = User(email="member@example.test", password_hash=hash_password(PASSWORD))
    db.add(member)
    db.commit()
    db.add(Membership(user_id=member.id, household_id=world_a.household_id, role="member"))  # type: ignore[arg-type]
    db.commit()
    c = make_client(app)
    c.post("/api/auth/login", json={"email": "member@example.test", "password": PASSWORD})
    r = audit(c, world_a.household_id)
    assert r.status_code == 403 and r.json()["code"] == "owner_only"
    assert audit(world_a.client, world_b.household_id).status_code == 404
    assert audit(make_client(app), world_a.household_id).status_code == 401
    assert audit(world_a.client, world_a.household_id).json() == []


def test_a_household_delete_leaves_only_its_own_event(
    app: FastAPI, db: Session, world_a: World
) -> None:
    c, hid = world_a.client, world_a.household_id
    assert c.get(f"/api/households/{hid}/export").status_code == 200
    r = c.request("DELETE", f"/api/households/{hid}", json={"password": PASSWORD})
    assert r.status_code == 204
    assert events(db, hid) == [("delete_household", hid, None)]


def test_a_refused_delete_logs_nothing(world_a: World, db: Session) -> None:
    c, hid = world_a.client, world_a.household_id
    r = c.request("DELETE", f"/api/households/{hid}", json={"password": "wrong password"})
    assert r.status_code == 403
    assert events(db, hid) == []


def test_household_export_holds_its_audit_events(world_a: World) -> None:
    import io
    import json
    import zipfile

    c, hid = world_a.client, world_a.household_id
    c.get(f"/api/children/{world_a.child_id}/export")
    r = c.get(f"/api/households/{hid}/export")
    data = json.loads(zipfile.ZipFile(io.BytesIO(r.content)).read("data.json"))
    assert [e["action"] for e in data["tables"]["audit_event"]] == [
        "export_child",
        "export_household",
    ]
    r = c.get(f"/api/children/{world_a.child_id}/export")
    data = json.loads(zipfile.ZipFile(io.BytesIO(r.content)).read("data.json"))
    assert data["tables"]["audit_event"] == []


# --- No recordings switch ----------


def test_tries_are_recorded_by_default_and_the_switch_refuses_uploads(
    app: FastAPI, db: Session, settings
) -> None:
    world = build_world(app, db, "alpha")
    c = world.client
    child = c.get(f"/api/children/{world.child_id}").json()
    assert child["record_attempts"] is True
    url = f"/api/sessions/{world.session_id}/recordings"
    assert c.post(url, files={"file": ("t.webm", WEBM, "audio/webm")}).status_code == 201

    r = c.patch(f"/api/children/{world.child_id}", json={"record_attempts": False})
    assert r.status_code == 200
    assert r.json()["record_attempts"] is False
    assert r.json()["settings_source"] == "age_default"  # not a practice setting
    rows = len(db.exec(select(MediaFile)).all())
    files = media_files(settings.media_dir)
    r = c.post(url, files={"file": ("t.webm", WEBM, "audio/webm")})
    assert r.status_code == 422 and r.json()["code"] == "recording_disabled"
    db.expire_all()
    assert len(db.exec(select(MediaFile)).all()) == rows
    assert media_files(settings.media_dir) == files

    # Turning it back on lets recordings in again.
    c.patch(f"/api/children/{world.child_id}", json={"record_attempts": True})
    assert c.post(url, files={"file": ("t.webm", WEBM, "audio/webm")}).status_code == 201


def test_the_switch_survives_an_age_band_reset(app: FastAPI, db: Session) -> None:
    world = build_world(app, db, "alpha")
    c = world.client
    c.patch(f"/api/children/{world.child_id}", json={"record_attempts": False})
    r = c.post(f"/api/children/{world.child_id}/age-defaults", json={"action": "apply"})
    assert r.status_code == 200
    assert r.json()["record_attempts"] is False


# --- Ids the audit log names are never reused (TASK-36 fix round 1) ----------


def _export_events(client, household_id: int) -> list[dict]:
    import io
    import json
    import zipfile

    r = client.get(f"/api/households/{household_id}/export")
    assert r.status_code == 200
    data = json.loads(zipfile.ZipFile(io.BytesIO(r.content)).read("data.json"))
    return data["tables"]["audit_event"]


def test_a_new_household_never_inherits_a_deleted_households_events(db: Session, signed_in) -> None:
    """Delete the household with the highest id, then create one: the new household gets a
    new id, so its audit list is empty and its export holds only its own export event."""
    signed_in("older")
    c, hid = signed_in("newest")
    r = c.request("DELETE", f"/api/households/{hid}", json={"password": PASSWORD})
    assert r.status_code == 204
    assert events(db, hid) == [("delete_household", hid, None)]
    c2, hid2 = signed_in("stranger")
    assert hid2 > hid
    assert audit(c2, hid2).json() == []
    assert [(e["action"], e["target_id"]) for e in _export_events(c2, hid2)] == [
        ("export_household", hid2)
    ]


def test_a_new_child_is_never_named_on_a_deleted_childs_events(world_a: World) -> None:
    c, hid = world_a.client, world_a.household_id
    gone = create_child(c, name="Fakey Gone")
    assert c.delete(f"/api/children/{gone['id']}").status_code == 204
    new = create_child(c, name="Fakey New")
    assert new["id"] > gone["id"]
    (event,) = audit(c, hid).json()
    assert event["action"] == "delete_child"
    assert event["child_id"] == gone["id"] and event["child_name"] is None


def test_a_new_user_is_never_named_on_a_deleted_users_events(
    app: FastAPI, db: Session, world_a: World, signed_in
) -> None:
    from app.audit import record

    other, other_hid = signed_in("leaving")
    leaving_id = other.get("/api/auth/me").json()["id"]
    # An event in world_a's household by the user who is about to be deleted.
    record(
        db,
        household_id=world_a.household_id,
        user_id=leaving_id,
        action="export_household",
        target_id=world_a.household_id,
        now=app.state.clock.now(),
    )
    db.commit()
    r = other.request("DELETE", f"/api/households/{other_hid}", json={"password": PASSWORD})
    assert r.status_code == 204  # the user had no other household, so the login goes too
    newcomer, _ = signed_in("newcomer")
    assert newcomer.get("/api/auth/me").json()["id"] > leaving_id
    (event,) = audit(world_a.client, world_a.household_id).json()
    assert event["by"] is None


def test_audit_list_names_the_added_login_and_null_when_gone(
    app: FastAPI, db: Session, world_a: World
) -> None:
    """add_member events resolve the target login's email while it exists; child actions and
    gone logins read null."""
    owner_id = world_a.client.get("/api/auth/me").json()["id"]
    added = add_member(
        db,
        world_a.household_id,
        "added@example.test",
        "a fine horse battery staple",
        "member",
        now=NOW,
        audit_user_id=owner_id,
    )
    assert world_a.client.get(f"/api/children/{world_a.child_id}/export").status_code == 200

    body = audit(world_a.client, world_a.household_id).json()
    by_action = {e["action"]: e for e in body}
    assert by_action["add_member"]["target_email"] == "added@example.test"
    assert by_action["export_child"]["target_email"] is None

    db.delete(added)
    db.commit()
    body = audit(world_a.client, world_a.household_id).json()
    add_event = next(e for e in body if e["action"] == "add_member")
    assert add_event["target_email"] is None
