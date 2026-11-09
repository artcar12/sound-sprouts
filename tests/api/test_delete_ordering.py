"""Deletes commit the database change first and remove files after it (SPEC 18, TASK-36 AC #1).

Every route that deletes a media row is run with the database commit forced to fail (the
flush goes through, the commit raises like a database locked past the busy timeout). Every
table count and every file on disk must be exactly as before (an upload stored in the failed
transaction goes too). The same call then succeeds
with the commit working, and the files go. Every household, login and child is obviously fake.
"""

from collections.abc import Callable, Iterator
from datetime import timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session as OrmSession
from sqlmodel import Session

from app.retention import run_retention
from tests.api.conftest import NOW, PNG, WEBM, World, build_world
from tests.api.test_data_rights import fill_household, media_files, table_counts


class CommitSwitch:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.monkeypatch = monkeypatch
        self.original = OrmSession.commit

    def fail(self) -> None:
        def failing_commit(session: OrmSession) -> None:
            session.flush()  # the deletes reach the database, then the commit fails
            raise OperationalError("COMMIT", None, Exception("database is locked"))

        self.monkeypatch.setattr(OrmSession, "commit", failing_commit)

    def work(self) -> None:
        self.monkeypatch.setattr(OrmSession, "commit", self.original)


@pytest.fixture
def commit(monkeypatch: pytest.MonkeyPatch) -> Iterator[CommitSwitch]:
    switch = CommitSwitch(monkeypatch)
    yield switch
    switch.work()


def _status(expected: int) -> Callable[[Any], None]:
    def check(r: Any) -> None:
        assert r.status_code == expected, r.text

    return check


def _word_with_media(w: World) -> str:
    """The world's household word, given an uploaded picture and a recording."""
    c = w.client
    hid = w.household_id
    word_id = next(
        x["word_id"]
        for x in c.get(f"/api/households/{hid}/household-words").json()
        if x["id"] == w.household_word_id
    )
    pic = c.put(
        f"/api/households/{hid}/pictures/{word_id}", files={"file": ("z.png", PNG, "image/png")}
    )
    assert pic.status_code == 200, pic.text
    rec = c.post(
        f"/api/households/{hid}/recordings",
        data={"word_id": word_id},
        files={"file": ("z.webm", WEBM, "audio/webm")},
    )
    assert rec.status_code == 201, rec.text
    return word_id


ROUTES: dict[str, Callable[[World], Callable[[], Any]]] = {
    "delete_household": lambda w: (
        lambda: w.client.request(
            "DELETE",
            f"/api/households/{w.household_id}",
            json={"password": "correct horse battery staple"},
        )
    ),
    "household_word_delete": lambda w: (
        _word_with_media(w),
        lambda: w.client.delete(
            f"/api/households/{w.household_id}/household-words/{w.household_word_id}"
        ),
    )[1],
    "child_delete": lambda w: lambda: w.client.delete(f"/api/children/{w.child_id}"),
    "picture_delete": lambda w: (
        lambda: w.client.delete(f"/api/households/{w.household_id}/pictures/key")
    ),
    "picture_replace": lambda w: (
        lambda: w.client.put(
            f"/api/households/{w.household_id}/pictures/key",
            files={"file": ("k2.png", PNG + b"x", "image/png")},
        )
    ),
    "word_recording_delete": lambda w: (
        lambda: w.client.delete(f"/api/households/{w.household_id}/recordings/{w.recording_id}")
    ),
    "confusion_entry_delete": lambda w: lambda: w.client.delete(f"/api/confusion/{w.entry_id}"),
    "probe_delete": lambda w: lambda: w.client.delete(f"/api/probes/{w.probe_id}"),
}
SUCCESS = {"picture_replace": 200}


@pytest.mark.parametrize("route", sorted(ROUTES))
def test_a_failed_commit_leaves_rows_and_files(
    app: FastAPI, db: Session, settings, commit: CommitSwitch, route: str
) -> None:
    other = build_world(app, db, "bravo")
    world = build_world(app, db, "alpha")
    fill_household(world, db)
    call = ROUTES[route](world)
    rows = table_counts(db)
    files = media_files(settings.media_dir)

    commit.fail()
    with pytest.raises(OperationalError):
        call()
    commit.work()
    assert table_counts(db) == rows
    assert media_files(settings.media_dir) == files

    # The same call with a working commit goes through, and only then do files go.
    _status(SUCCESS.get(route, 204))(call())
    assert not files <= media_files(settings.media_dir), "a file should be gone"
    assert other.client.get(f"/api/media/{other.recording_key}").status_code == 200


def test_a_failed_retention_commit_leaves_rows_and_files(
    app: FastAPI, db: Session, settings, commit: CommitSwitch
) -> None:
    world = build_world(app, db, "alpha")
    fill_household(world, db)
    r = world.client.patch(
        f"/api/households/{world.household_id}/retention",
        json={"recording_retention": "30_days"},
    )
    assert r.status_code == 200 and r.json()["removed"] == 0, r.text
    r = world.client.delete(f"/api/probes/{world.probe_id}/rater-link")
    assert r.status_code in (200, 204), r.text
    rows = table_counts(db)
    files = media_files(settings.media_dir)
    later = NOW + timedelta(days=60)

    commit.fail()
    with pytest.raises(OperationalError):
        run_retention(app.state.engine, settings.media_dir, later)
    commit.work()
    assert table_counts(db) == rows
    assert media_files(settings.media_dir) == files

    counts = run_retention(app.state.engine, settings.media_dir, later)
    assert counts.total > 0
    assert len(media_files(settings.media_dir)) == len(files) - counts.total


def test_releasing_a_savepoint_neither_removes_nor_keeps_files(app: FastAPI, tmp_path) -> None:
    """`after_commit` also fires when a SAVEPOINT is released; only the outer commit may act
    (TASK-36 fix round 1). Nothing in the app uses `begin_nested` today; this pins the guard."""
    from app.media import _PENDING, _WRITTEN, remove_dir_after_commit

    gone, written = tmp_path / "gone", tmp_path / "written.bin"
    for rolled_back in (True, False):
        gone.mkdir()
        written.write_bytes(b"x")
        with Session(app.state.engine) as db:
            db.begin()
            db.info.setdefault(_WRITTEN, []).append(written)
            with db.begin_nested():
                remove_dir_after_commit(db, gone)
            # The savepoint is released: nothing removed, nothing forgotten.
            assert gone.exists() and written.exists()
            assert db.info[_PENDING] == [gone] and db.info[_WRITTEN] == [written]
            if rolled_back:
                db.rollback()
                assert gone.exists() and not written.exists()
                gone.rmdir()
            else:
                db.commit()
                assert not gone.exists() and written.exists()
                written.unlink()
