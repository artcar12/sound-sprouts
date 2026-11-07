"""Confusion log quick-add (SPEC 12, TASK-9): create, list, delete, validation, audio media.

Household isolation, login and CSRF for these routes are covered by the route-table sweeps in
test_isolation.py (World logs one entry with audio); the tests here check the behaviour.
"""

from datetime import timedelta
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import ConfusionEntry, MediaFile
from tests.api.conftest import MP4, NOW, PNG, WEBM, FakeClock, World, create_child


def _add(client: TestClient, child_id: int, meant: str = "cookie", heard: str = "tootie", **kw):
    return client.post(
        f"/api/children/{child_id}/confusion", data={"meant": meant, "heard": heard}, **kw
    )


def _media_file(app: FastAPI, household_id: int, key: str) -> Path:
    return app.state.settings.media_dir / str(household_id) / key


def test_add_without_audio_stamps_the_time(signed_in, clock: FakeClock) -> None:
    client, _ = signed_in()
    child = create_child(client)
    r = _add(client, child["id"], meant="  cookie ", heard="tootie  ")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["meant"] == "cookie" and body["heard"] == "tootie"  # trimmed
    assert body["audio_key"] is None
    assert body["child_id"] == child["id"]
    assert body["created_at"].startswith(NOW.strftime("%Y-%m-%dT%H:%M"))


def test_add_with_audio_stores_household_media(app: FastAPI, signed_in, db: Session) -> None:
    client, household_id = signed_in()
    child = create_child(client)
    r = _add(client, child["id"], files={"file": ("said.m4a", MP4, "audio/mp4")})
    assert r.status_code == 201, r.text
    key = r.json()["audio_key"]
    media = db.get(MediaFile, key)
    assert media is not None
    assert (media.household_id, media.kind, media.content_type) == (
        household_id,
        "confusion_audio",
        "audio/mp4",
    )
    assert _media_file(app, household_id, key).read_bytes() == MP4
    played = client.get(f"/api/media/{key}")
    assert played.status_code == 200
    assert played.content == MP4


def test_audio_must_be_audio(signed_in, db: Session) -> None:
    client, _ = signed_in()
    child = create_child(client)
    r = _add(client, child["id"], files={"file": ("pic.png", PNG, "image/png")})
    assert r.status_code == 415
    assert r.json()["code"] == "expected_audio"
    assert db.exec(select(ConfusionEntry)).all() == []


def test_list_is_newest_first_and_limited(signed_in, clock: FakeClock) -> None:
    client, _ = signed_in()
    child = create_child(client)
    for i, word in enumerate(["cookie", "spoon", "cup"]):
        clock.current = NOW + timedelta(minutes=i)
        assert _add(client, child["id"], meant=word, heard=word[::-1]).status_code == 201
    entries = client.get(f"/api/children/{child['id']}/confusion").json()
    assert [e["meant"] for e in entries] == ["cup", "spoon", "cookie"]
    limited = client.get(f"/api/children/{child['id']}/confusion", params={"limit": 2}).json()
    assert [e["meant"] for e in limited] == ["cup", "spoon"]
    assert client.get(f"/api/children/{child['id']}/confusion?limit=0").status_code == 422
    assert client.get(f"/api/children/{child['id']}/confusion?limit=501").status_code == 422


def test_list_is_per_child(signed_in) -> None:
    client, _ = signed_in()
    one = create_child(client)
    two = create_child(client, name="Fakey Testerson")
    _add(client, one["id"])
    assert client.get(f"/api/children/{two['id']}/confusion").json() == []
    assert len(client.get(f"/api/children/{one['id']}/confusion").json()) == 1


def test_validation(signed_in, db: Session) -> None:
    client, _ = signed_in()
    child = create_child(client)
    cid = child["id"]
    bad = [
        {"meant": "", "heard": "tootie"},
        {"meant": "cookie", "heard": "   "},
        {"meant": "c" * 81, "heard": "tootie"},
        {"meant": "cookie", "heard": "t" * 81},
        {"meant": "cookie"},
        {"heard": "tootie"},
    ]
    for data in bad:
        r = client.post(f"/api/children/{cid}/confusion", data=data)
        assert r.status_code == 422, data
        assert r.json()["code"] == "invalid_request"
    assert _add(client, cid, meant="c" * 80, heard="a phrase, said fast").status_code == 201
    assert len(db.exec(select(ConfusionEntry)).all()) == 1


def test_unknown_child_is_not_found(signed_in) -> None:
    client, _ = signed_in()
    assert _add(client, 999).status_code == 404
    assert client.get("/api/children/999/confusion").status_code == 404


def test_delete_removes_entry_and_audio(app: FastAPI, signed_in, db: Session) -> None:
    client, household_id = signed_in()
    child = create_child(client)
    r = _add(client, child["id"], files={"file": ("said.webm", WEBM, "audio/webm")})
    entry_id, key = r.json()["id"], r.json()["audio_key"]
    assert client.delete(f"/api/confusion/{entry_id}").status_code == 204
    assert client.get(f"/api/children/{child['id']}/confusion").json() == []
    db.expire_all()
    assert db.get(MediaFile, key) is None
    assert not _media_file(app, household_id, key).exists()
    assert client.get(f"/api/media/{key}").status_code == 404
    assert client.delete(f"/api/confusion/{entry_id}").status_code == 404


def test_other_household_cannot_add_list_delete_or_play(
    world_a: World, world_b: World, db: Session
) -> None:
    b = world_b.client
    assert _add(b, world_a.child_id).status_code == 404
    assert b.get(f"/api/children/{world_a.child_id}/confusion").status_code == 404
    assert b.delete(f"/api/confusion/{world_a.entry_id}").status_code == 404
    assert b.get(f"/api/media/{world_a.confusion_key}").status_code == 404
    # A's entry and recording are untouched.
    assert db.get(ConfusionEntry, world_a.entry_id) is not None
    assert world_a.client.get(f"/api/media/{world_a.confusion_key}").status_code == 200
    # B's list never shows A's entry.
    mine = b.get(f"/api/children/{world_b.child_id}/confusion").json()
    assert world_a.entry_id not in {e["id"] for e in mine}


def test_deleting_the_child_removes_entries_and_recordings(
    app: FastAPI, world_a: World, db: Session
) -> None:
    c = world_a.client
    assert c.delete(f"/api/children/{world_a.child_id}").status_code == 204
    db.expire_all()
    assert db.get(ConfusionEntry, world_a.entry_id) is None
    assert db.get(MediaFile, world_a.confusion_key) is None
    assert not _media_file(app, world_a.household_id, world_a.confusion_key).exists()
    # Household recordings stay.
    assert c.get(f"/api/media/{world_a.recording_key}").status_code == 200


def test_needs_csrf_header(app: FastAPI, world_a: World) -> None:
    bare = TestClient(app, base_url="https://testserver", cookies=world_a.client.cookies)
    r = bare.post(
        f"/api/children/{world_a.child_id}/confusion", data={"meant": "cup", "heard": "tup"}
    )
    assert r.status_code == 403
    assert bare.delete(f"/api/confusion/{world_a.entry_id}").status_code == 403
