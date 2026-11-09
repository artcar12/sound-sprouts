"""Recording retention (SPEC 17, 18; TASK-22 AC #2).

The household setting picks how long the child's voice recordings (attempt recordings,
confusion log audio, intelligibility check recordings) are kept; the job deletes older ones,
files and rows, and clears the key on the row that named it. Parent word recordings and
pictures are never touched. The default keeps everything.
"""

import logging
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from sqlmodel import Session, select

from app.media import file_path
from app.models import (
    Attempt,
    ConfusionEntry,
    Household,
    IntelligibilityProbe,
    MediaFile,
    ProbeRating,
)
from app.retention import RETENTION_DAYS, read_retention, run_retention
from app.speech.assess import FakeAssessor
from tests.api.conftest import NOW, WEBM, World, attempt_body, build_world, login
from tests.api.test_data_rights import media_files


def add_attempt_recording(world: World, db: Session) -> tuple[str, int]:
    """An attempt recording named by a parent-scored attempt with an auto suggestion."""
    c = world.client
    up = c.post(
        f"/api/sessions/{world.session_id}/recordings",
        files={"file": ("try.webm", WEBM, "audio/webm")},
    )
    assert up.status_code == 201, up.text
    key = up.json()["recording_key"]
    cid = str(uuid.uuid4())
    r = c.post(
        f"/api/sessions/{world.session_id}/attempts",
        json={"attempts": [attempt_body(cid, world.target_id, recording_key=key)]},
    )
    assert r.status_code == 200, r.text
    attempt = db.exec(select(Attempt).where(Attempt.recording_key == key)).one()
    attempt.auto_suggestion = {"provider": "fake", "result": "close", "score": 65, "phonemes": []}
    db.add(attempt)
    db.commit()
    assert attempt.id is not None
    return key, attempt.id


def set_retention(world: World, value: str):
    return world.client.patch(
        f"/api/households/{world.household_id}/retention", json={"recording_retention": value}
    )


def stop_link(world: World) -> None:
    r = world.client.delete(f"/api/probes/{world.probe_id}/rater-link")
    assert r.status_code in (200, 204), r.text


def run(app: FastAPI, settings, when) -> dict[str, int]:
    return run_retention(app.state.engine, settings.media_dir, when).as_dict()


def test_the_default_keeps_every_recording_forever(app: FastAPI, db: Session, settings) -> None:
    world = build_world(app, db, "alpha")
    add_attempt_recording(world, db)
    stop_link(world)
    before = media_files(settings.media_dir)
    household = db.get(Household, world.household_id)
    assert household is not None and household.settings == {}
    assert read_retention(household) == "keep"
    assert world.client.get(f"/api/households/{world.household_id}/retention").json() == {
        "recording_retention": "keep",
        "removed": 0,
    }
    counts = run(app, settings, NOW + timedelta(days=3650))
    assert counts["total"] == 0
    assert media_files(settings.media_dir) == before


def test_unknown_or_missing_stored_values_read_as_keep() -> None:
    assert read_retention(Household(name="Fake", settings={})) == "keep"
    assert (
        read_retention(Household(name="Fake", settings={"recording_retention": "1_week"})) == "keep"
    )
    assert read_retention(Household(name="Fake", settings={"recording_retention": None})) == "keep"
    assert (
        read_retention(Household(name="Fake", settings={"recording_retention": "90_days"}))
        == "90_days"
    )


@pytest.mark.parametrize("value", ["30_days", "90_days", "1_year"])
def test_window_deletes_older_recordings_and_keeps_the_rest(
    app: FastAPI, db: Session, settings, clock, value: str
) -> None:
    days = RETENTION_DAYS[value]
    world = build_world(app, db, "alpha")
    stop_link(world)
    old_key, attempt_id = add_attempt_recording(world, db)
    clock.current = NOW + timedelta(days=2)
    new_key, new_attempt = add_attempt_recording(world, db)
    clock.current = NOW
    assert set_retention(world, value).json()["recording_retention"] == value

    # One day short of the window for the old recordings: nothing goes.
    counts = run(app, settings, NOW + timedelta(days=days) - timedelta(seconds=1))
    assert counts["total"] == 0
    # Past the window for the old ones only (the newer one is two days younger).
    counts = run(app, settings, NOW + timedelta(days=days, hours=1))
    assert counts == {"attempt_recording": 1, "confusion_audio": 1, "probe": 1, "total": 3}
    db.expire_all()
    assert db.get(MediaFile, old_key) is None and db.get(MediaFile, world.confusion_key) is None
    assert db.get(MediaFile, world.probe_key) is None
    assert db.get(MediaFile, new_key) is not None
    files = media_files(settings.media_dir)
    hh = str(world.household_id)
    assert f"{hh}/{old_key}" not in files and f"{hh}/{new_key}" in files
    # The rows that named them stay, scores and suggestions included; only the key is cleared.
    attempt = db.get(Attempt, attempt_id)
    assert attempt is not None and attempt.recording_key is None
    assert attempt.result == "correct" and attempt.auto_suggestion is not None
    assert db.get(Attempt, new_attempt).recording_key == new_key  # type: ignore[union-attr]
    entry = db.get(ConfusionEntry, world.entry_id)
    assert entry is not None and entry.audio_key is None and entry.meant == "cookie"
    probe = db.get(IntelligibilityProbe, world.probe_id)
    assert probe is not None and probe.recording_key is None and probe.items
    assert db.get(ProbeRating, world.rating_id) is not None
    # The parent's own recordings and pictures are not child data and stay.
    assert db.get(MediaFile, world.recording_key) is not None
    assert db.get(MediaFile, world.picture_key) is not None
    assert world.client.get(f"/api/media/{world.recording_key}").status_code == 200


def test_a_recording_out_on_a_live_listening_link_waits_for_the_link(
    app: FastAPI, db: Session, settings
) -> None:
    world = build_world(app, db, "alpha")  # its rater link is live for 14 days
    set_retention(world, "30_days")
    db.expire_all()
    probe = db.get(IntelligibilityProbe, world.probe_id)
    assert probe is not None and probe.rater_token_expires is not None
    probe.rater_token_expires = NOW + timedelta(days=60)
    db.add(probe)
    db.commit()
    counts = run(app, settings, NOW + timedelta(days=40))
    assert counts["probe"] == 0
    assert db.get(MediaFile, world.probe_key) is not None
    counts = run(app, settings, NOW + timedelta(days=61))
    assert counts["probe"] == 1


def test_only_the_household_that_chose_a_window_loses_recordings(
    app: FastAPI, db: Session, settings
) -> None:
    alpha = build_world(app, db, "alpha")
    bravo = build_world(app, db, "bravo")
    stop_link(alpha)
    stop_link(bravo)
    alpha_key, _ = add_attempt_recording(alpha, db)
    bravo_key, _ = add_attempt_recording(bravo, db)
    set_retention(alpha, "30_days")
    run(app, settings, NOW + timedelta(days=400))
    db.expire_all()
    assert db.get(MediaFile, alpha_key) is None
    assert db.get(MediaFile, bravo_key) is not None
    assert db.get(MediaFile, bravo.confusion_key) is not None


def test_an_unnamed_attempt_recording_goes_too(app: FastAPI, db: Session, settings) -> None:
    """An attempt recording no attempt names (the tab closed between the two calls) is still
    the child's voice and goes with the window."""
    world = build_world(app, db, "alpha")
    up = world.client.post(
        f"/api/sessions/{world.session_id}/recordings",
        files={"file": ("try.webm", WEBM, "audio/webm")},
    )
    key = up.json()["recording_key"]
    set_retention(world, "30_days")
    run(app, settings, NOW + timedelta(days=31))
    db.expire_all()
    assert db.get(MediaFile, key) is None


def test_patch_applies_the_window_at_once_and_says_how_many_went(
    app: FastAPI, db: Session, settings, clock
) -> None:
    world = build_world(app, db, "alpha")
    stop_link(world)
    add_attempt_recording(world, db)
    clock.current = NOW + timedelta(days=45)
    login(world.client, "alpha@example.test")  # the first login lasted 30 days
    r = set_retention(world, "30_days")
    assert r.status_code == 200, r.text
    assert r.json() == {"recording_retention": "30_days", "removed": 3}
    assert world.client.get(f"/api/households/{world.household_id}/retention").json() == {
        "recording_retention": "30_days",
        "removed": 0,
    }
    r = set_retention(world, "keep")
    assert r.json() == {"recording_retention": "keep", "removed": 0}


def test_patch_refuses_unknown_values_and_other_households(world_a: World, world_b: World) -> None:
    assert set_retention(world_a, "1_week").status_code == 422
    r = world_a.client.patch(f"/api/households/{world_a.household_id}/retention", json={})
    assert r.status_code == 422
    c = world_a.client
    assert c.get(f"/api/households/{world_b.household_id}/retention").status_code == 404
    r = c.patch(
        f"/api/households/{world_b.household_id}/retention",
        json={"recording_retention": "30_days"},
    )
    assert r.status_code == 404


def test_the_job_logs_counts_only(
    app: FastAPI, db: Session, settings, caplog: pytest.LogCaptureFixture
) -> None:
    world = build_world(app, db, "alpha")
    stop_link(world)
    set_retention(world, "30_days")
    with caplog.at_level(logging.INFO, logger="app.retention"):
        run(app, settings, NOW + timedelta(days=31))
    text = caplog.text
    assert "removed 2 recordings" in text
    for secret in (world.confusion_key, world.probe_key, "cookie", "Testy"):
        assert secret not in text


def test_the_command_line_entry_runs_the_job(
    app: FastAPI, db: Session, settings, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    from app import retention

    world = build_world(app, db, "alpha")
    stop_link(world)
    set_retention(world, "30_days")
    monkeypatch.setattr(retention, "get_settings", lambda: settings)
    monkeypatch.setattr(retention, "utcnow", lambda: NOW + timedelta(days=31))
    assert retention.main([]) == 0
    db.expire_all()
    assert db.get(MediaFile, world.confusion_key) is None


def test_the_command_line_entry_never_creates_a_database(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    from app import retention
    from app.config import Settings

    missing = tmp_path / "none.db"
    fake = Settings(_env_file=None, database_url=f"sqlite:///{missing}", media_dir=tmp_path)  # type: ignore[call-arg]
    monkeypatch.setattr(retention, "get_settings", lambda: fake)
    assert retention.main([]) == 0
    assert not missing.exists()


def test_retention_clears_attempt_recordings_from_upload_and_attachment(
    app: FastAPI, db: Session, settings, clock
) -> None:
    """TASK-39 AC #4: the path kid mode's try capture will use (SPEC 15): tries recorded through
    the upload route, attached by an attempt batch and assessed by the auto-assist gate, plus
    one upload no attempt ever named. Past the window the job removes every file and row and
    clears the attempts' keys; the attempts, the parent's scores and the stored suggestions
    stay."""
    world = build_world(app, db, "alpha")
    stop_link(world)
    app.state.assessor = FakeAssessor()
    c = world.client
    r = c.patch(f"/api/children/{world.child_id}", json={"auto_assist": True})
    assert r.status_code == 200, r.text

    def upload(data: bytes) -> str:
        up = c.post(
            f"/api/sessions/{world.session_id}/recordings",
            files={"file": ("try.webm", data, "audio/webm")},
        )
        assert up.status_code == 201, up.text
        return up.json()["recording_key"]

    tries = {"correct": upload(WEBM + b"FAKE:close"), "not_yet": upload(WEBM + b"FAKE:not_yet")}
    orphan = upload(WEBM)
    client_ids = {result: str(uuid.uuid4()) for result in tries}
    r = c.post(
        f"/api/sessions/{world.session_id}/attempts",
        json={
            "attempts": [
                attempt_body(client_ids[result], world.target_id, result=result, recording_key=key)
                for result, key in tries.items()
            ]
        },
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    attempts = {
        result: db.exec(select(Attempt).where(Attempt.client_id == uuid.UUID(cid))).one()
        for result, cid in client_ids.items()
    }
    assert {r: a.recording_key for r, a in attempts.items()} == tries
    assert attempts["correct"].auto_suggestion["result"] == "close"  # type: ignore[index]
    assert attempts["not_yet"].auto_suggestion["result"] == "not_yet"  # type: ignore[index]
    keys = [*tries.values(), orphan]
    rows = {k: db.get(MediaFile, k) for k in keys}
    assert all(row is not None and row.kind == "attempt_recording" for row in rows.values())
    paths = [file_path(settings.media_dir, row) for row in rows.values() if row]
    assert all(p.exists() for p in paths)

    assert set_retention(world, "30_days").status_code == 200
    counts = run(app, settings, NOW + timedelta(days=30, hours=1))
    assert counts["attempt_recording"] == 3

    db.expire_all()
    for key in keys:
        assert db.get(MediaFile, key) is None, key
        assert c.get(f"/api/media/{key}").status_code == 404
    assert not any(p.exists() for p in paths)
    for result, cid in client_ids.items():
        a = db.exec(select(Attempt).where(Attempt.client_id == uuid.UUID(cid))).one()
        assert a.recording_key is None
        assert a.result == result and a.scorer == "parent"
        assert a.auto_suggestion is not None and a.auto_suggestion["score"] in (65, 20)
    listed = c.get(f"/api/sessions/{world.session_id}/attempts").json()
    assert {str(a["client_id"]) for a in listed} >= set(client_ids.values())
