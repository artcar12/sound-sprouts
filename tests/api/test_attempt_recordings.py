"""Attempt recordings (SPEC 15, TASK-39): an attempt names only a recording of this child's own
try, and an ended session takes no new recordings while its late attempts still land. Every
child here is obviously fake."""

import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

import app.api.sessions as sessions_api
from app.media import file_path
from app.models import Attempt, MediaFile, PracticeSession
from tests.api.conftest import NOW, WEBM, World, approve_k_goal, attempt_body, create_child
from tests.api.test_data_rights import export, media_files


def _upload(client: TestClient, session_id: int) -> Any:
    return client.post(
        f"/api/sessions/{session_id}/recordings",
        files={"file": ("try.webm", WEBM, "audio/webm")},
    )


def _key(client: TestClient, session_id: int) -> str:
    r = _upload(client, session_id)
    assert r.status_code == 201, r.text
    return r.json()["recording_key"]


def _post(client: TestClient, session_id: int, *attempts: dict[str, Any]) -> Any:
    return client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": list(attempts)})


def _start(client: TestClient, child_id: int) -> int:
    r = client.post(f"/api/children/{child_id}/sessions")
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _attempts(db: Session, session_id: int) -> list[Attempt]:
    db.expire_all()
    return list(db.exec(select(Attempt).where(Attempt.session_id == session_id)))


def _refused(r: Any) -> None:
    assert r.status_code == 422, r.text
    assert r.json()["code"] == "invalid_attempt_recording"
    assert isinstance(r.json()["detail"], list) and r.json()["detail"]


# --- AC #1: which recording an attempt may name ----------------------------------------------


def test_a_parent_word_recording_is_refused_and_survives_deleting_the_child(
    app: FastAPI, world_a: World, db: Session
) -> None:
    """The household's model recording named by an attempt is refused, so it is never tied to
    the child's attempts and delete_child (which removes what those attempts name) leaves it."""
    c = world_a.client
    before = len(_attempts(db, world_a.session_id))
    cid = str(uuid.uuid4())
    body = attempt_body(cid, world_a.target_id, recording_key=world_a.recording_key)
    _refused(_post(c, world_a.session_id, body))
    assert len(_attempts(db, world_a.session_id)) == before  # nothing of the batch stored

    model = db.get(MediaFile, world_a.recording_key)
    assert model is not None and model.kind == "word_recording"
    path = file_path(app.state.settings.media_dir, model)
    assert path.exists()
    assert c.delete(f"/api/children/{world_a.child_id}").status_code == 204
    db.expire_all()
    assert db.get(MediaFile, world_a.recording_key) is not None
    assert path.exists()
    assert c.get(f"/api/media/{world_a.recording_key}").status_code == 200


def test_an_attempt_from_before_the_rule_naming_a_parent_recording_keeps_it(
    app: FastAPI, world_a: World, db: Session
) -> None:
    """An attempt row stored before TASK-39 may name the parent's model recording. The child's
    export leaves it out (it is household media) and deleting the child keeps it."""
    c = world_a.client
    legacy = Attempt(
        client_id=uuid.uuid4(),
        session_id=world_a.session_id,
        target_id=world_a.target_id,
        word_id="key",
        activity_id="say_it",
        result="correct",
        scorer="parent",
        recording_key=world_a.recording_key,
        created_at=NOW,
    )
    db.add(legacy)
    db.commit()
    data, _zf = export(c, f"/api/children/{world_a.child_id}/export")
    exported = {m["key"]: m["kind"] for m in data["tables"]["media_file"]}
    assert world_a.recording_key not in exported
    assert set(exported.values()) <= {"attempt_recording", "confusion_audio", "probe"}

    model = db.get(MediaFile, world_a.recording_key)
    assert model is not None
    path = file_path(app.state.settings.media_dir, model)
    assert c.delete(f"/api/children/{world_a.child_id}").status_code == 204
    db.expire_all()
    assert db.get(MediaFile, world_a.recording_key) is not None and path.exists()


def test_an_attempt_from_before_the_rule_naming_a_siblings_recording_keeps_it(
    app: FastAPI, world_a: World, db: Session
) -> None:
    """The old rule let an attempt name any household audio, a sibling's try included. That
    recording is the sibling's: the child's export leaves it out and deleting the child keeps
    it (SPEC 15 legacy rows, SPEC 18)."""
    c = world_a.client
    sibling = create_child(c, name="Sibby Testface")
    approve_k_goal(c, sibling["id"])
    sibling_key = _key(c, _start(c, sibling["id"]))
    legacy = Attempt(
        client_id=uuid.uuid4(),
        session_id=world_a.session_id,
        target_id=world_a.target_id,
        word_id="key",
        activity_id="say_it",
        result="correct",
        scorer="parent",
        recording_key=sibling_key,
        created_at=NOW,
    )
    db.add(legacy)
    db.commit()
    data, _zf = export(c, f"/api/children/{world_a.child_id}/export")
    assert sibling_key not in {m["key"] for m in data["tables"]["media_file"]}

    row = db.get(MediaFile, sibling_key)
    assert row is not None and row.child_id == sibling["id"]
    path = file_path(app.state.settings.media_dir, row)
    assert c.delete(f"/api/children/{world_a.child_id}").status_code == 204
    db.expire_all()
    assert db.get(MediaFile, sibling_key) is not None and path.exists()
    data, _zf = export(c, f"/api/children/{sibling['id']}/export")
    assert sibling_key in {m["key"] for m in data["tables"]["media_file"]}


def test_other_household_audio_kinds_are_refused(world_a: World) -> None:
    """Confusion log audio and an intelligibility probe's recording are the child's voice but
    not a try; a picture is not audio at all."""
    for key in (world_a.confusion_key, world_a.probe_key, world_a.picture_key):
        body = attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)
        _refused(_post(world_a.client, world_a.session_id, body))


def test_a_siblings_attempt_recording_is_refused(world_a: World, db: Session) -> None:
    c = world_a.client
    sibling = create_child(c, name="Sibby Testface")
    approve_k_goal(c, sibling["id"])
    sibling_session = _start(c, sibling["id"])
    sibling_key = _key(c, sibling_session)

    body = attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=sibling_key)
    _refused(_post(c, world_a.session_id, body))
    row = db.get(MediaFile, sibling_key)
    assert row is not None and row.child_id == sibling["id"]


def test_another_households_attempt_recording_is_refused(world_a: World, world_b: World) -> None:
    key = _key(world_a.client, world_a.session_id)
    body = attempt_body(str(uuid.uuid4()), world_b.target_id, recording_key=key)
    _refused(_post(world_b.client, world_b.session_id, body))


def test_an_attempt_recording_naming_no_child_is_refused(world_a: World, db: Session) -> None:
    """A row from before MediaFile.child_id that no attempt named (the migration left it null)
    can't be tied to this child, so it is refused too."""
    key = _key(world_a.client, world_a.session_id)
    row = db.get(MediaFile, key)
    assert row is not None
    row.child_id = None
    db.add(row)
    db.commit()
    body = attempt_body(str(uuid.uuid4()), world_a.target_id, recording_key=key)
    _refused(_post(world_a.client, world_a.session_id, body))


def test_the_childs_own_attempt_recording_is_accepted(world_a: World, db: Session) -> None:
    c = world_a.client
    key = _key(c, world_a.session_id)
    cid = str(uuid.uuid4())
    r = _post(c, world_a.session_id, attempt_body(cid, world_a.target_id, recording_key=key))
    assert r.status_code == 200, r.text
    assert r.json()["accepted"] == [cid]
    stored = [a for a in _attempts(db, world_a.session_id) if str(a.client_id) == cid]
    assert len(stored) == 1 and stored[0].recording_key == key


def test_a_recording_from_the_childs_earlier_session_is_accepted(
    world_a: World, db: Session
) -> None:
    """The rule is the child, not the session: a try recorded in one session whose attempt is
    logged against another of the same child's sessions is still the child's own."""
    c = world_a.client
    key = _key(c, world_a.session_id)
    later = _start(c, world_a.child_id)
    cid = str(uuid.uuid4())
    r = _post(c, later, attempt_body(cid, world_a.target_id, recording_key=key))
    assert r.status_code == 200, r.text


def test_other_problems_keep_the_general_code(world_a: World) -> None:
    """A batch with an unknown word and a wrong recording is `invalid_attempts`: the recording
    code means the recording is the only thing wrong."""
    c = world_a.client
    bad_word = attempt_body(str(uuid.uuid4()), world_a.target_id, word_id="no-such-word")
    bad_rec = attempt_body(
        str(uuid.uuid4()), world_a.target_id, recording_key=world_a.recording_key
    )
    r = _post(c, world_a.session_id, bad_word, bad_rec)
    assert r.status_code == 422 and r.json()["code"] == "invalid_attempts"


# --- AC #3: an ended session takes no new recordings -----------------------------------------


def test_an_ended_session_refuses_uploads_and_stores_nothing(
    app: FastAPI, world_a: World, db: Session
) -> None:
    c = world_a.client
    key = _key(c, world_a.session_id)  # recorded while the session was open
    assert c.post(f"/api/sessions/{world_a.session_id}/end").status_code == 200
    rows = len(db.exec(select(MediaFile)).all())
    files = media_files(app.state.settings.media_dir)

    r = _upload(c, world_a.session_id)
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "session_ended"
    db.expire_all()
    assert len(db.exec(select(MediaFile)).all()) == rows
    assert media_files(app.state.settings.media_dir) == files

    # Late attempts still land on the ended session, the one recorded before it ended too.
    late = str(uuid.uuid4())
    plain = str(uuid.uuid4())
    r = _post(
        c,
        world_a.session_id,
        attempt_body(late, world_a.target_id, recording_key=key),
        attempt_body(plain, world_a.target_id),
    )
    assert r.status_code == 200, r.text
    assert sorted(r.json()["accepted"]) == sorted([late, plain])
    stored = {str(a.client_id): a for a in _attempts(db, world_a.session_id)}
    assert stored[late].recording_key == key and stored[plain].recording_key is None


def test_a_session_closed_by_the_next_start_refuses_uploads(world_a: World) -> None:
    """Starting a new session closes the open one (SPEC 10); its uploads stop with it, and the
    new session takes them."""
    c = world_a.client
    new = _start(c, world_a.child_id)
    r = _upload(c, world_a.session_id)
    assert r.status_code == 409 and r.json()["code"] == "session_ended"
    assert _upload(c, new).status_code == 201


def test_recording_switched_off_answers_before_the_ended_check(world_a: World) -> None:
    c = world_a.client
    assert c.post(f"/api/sessions/{world_a.session_id}/end").status_code == 200
    r = c.patch(f"/api/children/{world_a.child_id}", json={"record_attempts": False})
    assert r.status_code == 200
    r = _upload(c, world_a.session_id)
    assert r.status_code == 422 and r.json()["code"] == "recording_disabled"


def test_a_session_ended_while_the_upload_is_read_stores_nothing(
    app: FastAPI, world_a: World, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The ended check runs again after the file is read: an end that commits while the upload
    is in flight still answers 409, and the stored file and row roll back (SPEC 15)."""
    real = sessions_api.store_upload

    async def end_mid_way(db_: Session, *args: Any, **kwargs: Any) -> MediaFile:
        row = await real(db_, *args, **kwargs)
        with Session(app.state.engine) as other:  # the end call, on its own connection
            session = other.get(PracticeSession, world_a.session_id)
            assert session is not None and session.ended_at is None
            session.ended_at = NOW
            other.add(session)
            other.commit()
        return row

    monkeypatch.setattr(sessions_api, "store_upload", end_mid_way)
    rows = len(db.exec(select(MediaFile)).all())
    files = media_files(app.state.settings.media_dir)

    r = _upload(world_a.client, world_a.session_id)
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "session_ended"
    db.expire_all()
    assert len(db.exec(select(MediaFile)).all()) == rows
    assert media_files(app.state.settings.media_dir) == files
