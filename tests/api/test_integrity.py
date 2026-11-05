"""AC10: the startup check reports rows whose reference ids no longer resolve."""

import logging
import uuid

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.models import (
    Attempt,
    Child,
    HouseholdWord,
    MediaFile,
    Target,
    TargetWord,
    WordRecording,
)
from app.models.integrity import find_dangling_ids
from tests.api.conftest import NOW, World


def _media(db: Session, hid: int, key: str) -> None:
    db.add(
        MediaFile(
            key=key,
            household_id=hid,
            kind="word_recording",
            content_type="audio/webm",
            size=1,
            created_at=NOW,
        )
    )


def test_clean_world_has_no_dangling_ids(app: FastAPI, world_a: World, db: Session) -> None:
    assert find_dangling_ids(db, app.state.reference) == []


def test_reports_each_kind_of_dangling_id(app: FastAPI, world_a: World, db: Session) -> None:
    ref = app.state.reference
    hid = world_a.household_id
    hw = HouseholdWord(household_id=hid, word="zog", ipa=[["z", "aa", "g"]], picture_key="x")
    db.add(hw)
    db.commit()
    child = db.get(Child, world_a.child_id)
    child.approach_id = "gone_approach"
    db.add(child)
    db.add(
        Target(
            child_id=child.id,
            kind="pattern",
            process_id="gone_process",
            level="word",
            status="active",
            scheduler_state={},
        )
    )
    db.add(TargetWord(target_id=world_a.target_id, word_id="gone_word", role="target"))
    db.add(TargetWord(target_id=world_a.target_id, word_id=f"hw:{hw.id}", role="target"))
    db.add(TargetWord(target_id=world_a.target_id, word_id="hw:999999", role="target"))
    db.add(
        TargetWord(
            target_id=world_a.target_id,
            word_id="tea",
            role="contrast",
            pair_set_id="derived:gone_process:key:tea",
        )
    )
    for i, word_id in enumerate(
        ("model:isolation:k:kkk", "model:isolation:gone:x", "model:paragraph:k:x")
    ):
        key = f"testkey{i:020d}"
        _media(db, hid, key)
        db.add(WordRecording(household_id=hid, word_id=word_id, recording_key=key, created_at=NOW))
    db.add(
        Attempt(
            client_id=uuid.uuid4(),
            session_id=world_a.session_id,
            word_id="key",
            activity_id="gone_activity",
            error_process_id="distortion",
            heard_word_id="gone_heard",
            created_at=NOW,
        )
    )
    db.commit()

    found = {(d.table, d.column, d.value) for d in find_dangling_ids(db, ref)}
    assert found == {
        ("child", "approach_id", "gone_approach"),
        ("target", "process_id", "gone_process"),
        ("target_word", "word_id", "gone_word"),
        ("target_word", "word_id", "hw:999999"),
        ("target_word", "pair_set_id", "derived:gone_process:key:tea"),
        ("word_recording", "word_id", "model:isolation:gone:x"),
        ("word_recording", "word_id", "model:paragraph:k:x"),
        ("attempt", "activity_id", "gone_activity"),
        ("attempt", "heard_word_id", "gone_heard"),
    }


def test_hw_id_of_another_household_is_dangling(
    app: FastAPI, world_a: World, world_b: World, db: Session
) -> None:
    hw = HouseholdWord(
        household_id=world_b.household_id, word="zog", ipa=[["z", "aa", "g"]], picture_key="x"
    )
    db.add(hw)
    db.commit()
    db.add(TargetWord(target_id=world_a.target_id, word_id=f"hw:{hw.id}", role="target"))
    db.commit()
    found = find_dangling_ids(db, app.state.reference)
    assert [(d.table, d.value) for d in found] == [("target_word", f"hw:{hw.id}")]


def test_startup_logs_dangling_ids(app: FastAPI, world_a: World, db: Session, caplog) -> None:
    child = db.get(Child, world_a.child_id)
    child.approach_id = "gone_approach"
    db.add(child)
    db.commit()
    with caplog.at_level(logging.WARNING, logger="app.models.integrity"), TestClient(app):
        pass
    assert "gone_approach" in caplog.text
    assert app.state.dangling_ids


def test_startup_tolerates_missing_tables(tmp_path) -> None:
    from app.config import Settings
    from app.main import create_app

    app = create_app(Settings(_env_file=None, database_url=f"sqlite:///{tmp_path / 'empty.db'}"))  # type: ignore[call-arg]
    with TestClient(app):
        pass
    assert app.state.dangling_ids == []
