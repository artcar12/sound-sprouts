"""Confusion log quick-add (SPEC 12, TASK-9): real-life misunderstandings, logged from a phone.

An entry is what the child meant ("cookie"), what it sounded like ("tootie"), an optional
recording of the child saying it, and an automatic timestamp. Adding one is a single multipart
request so the quick-add screen saves with one tap. The recording is household media of kind
`confusion_audio`, served only through `GET /api/media/{key}` to members of the household
(SPEC 18). The analysis of these entries (SPEC 12 steps 1 to 4) is TASK-10.
"""

from datetime import datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, Form, Query, UploadFile
from pydantic import BaseModel, StringConstraints
from sqlmodel import Session, col, select

from app.api.deps import ChildDep, SettingsDep, UserDep, load_child
from app.db import ClockDep, DbDep
from app.media import remove_file, store_upload
from app.messages import Problem
from app.models import ConfusionEntry, MediaFile

router = APIRouter(tags=["confusion"])

# What was meant and what was heard: a word or a short phrase, trimmed (SPEC 12).
MAX_TEXT = 80
EntryText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)
]
DEFAULT_LIMIT = 100
MAX_LIMIT = 500


class ConfusionEntryOut(BaseModel):
    id: int
    child_id: int
    meant: str
    heard: str
    audio_key: str | None  # a media key: play it through GET /api/media/{key}
    created_at: datetime


def entry_out(e: ConfusionEntry) -> ConfusionEntryOut:
    assert e.id is not None
    return ConfusionEntryOut(
        id=e.id,
        child_id=e.child_id,
        meant=e.meant,
        heard=e.heard,
        audio_key=e.audio_key,
        created_at=e.created_at,
    )


def child_entries(db: Session, child_id: int, limit: int | None = None) -> list[ConfusionEntry]:
    """The child's entries, newest first."""
    query = (
        select(ConfusionEntry)
        .where(ConfusionEntry.child_id == child_id)
        .order_by(col(ConfusionEntry.created_at).desc(), col(ConfusionEntry.id).desc())
    )
    if limit is not None:
        query = query.limit(limit)
    return list(db.exec(query))


def delete_entry_audio(db: Session, media_dir: Path, household_id: int, key: str | None) -> None:
    """Remove an entry's recording (row and file), if it belongs to this household."""
    if key is None:
        return
    media = db.get(MediaFile, key)
    if media is not None and media.household_id == household_id:
        db.delete(media)
        remove_file(media_dir, media)


@router.get("/children/{child_id}/confusion", operation_id="listConfusionEntries")
def list_entries(
    child: ChildDep,
    db: DbDep,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
) -> list[ConfusionEntryOut]:
    """The child's confusion log, newest first (at most `limit` entries)."""
    assert child.id is not None
    return [entry_out(e) for e in child_entries(db, child.id, limit)]


@router.post(
    "/children/{child_id}/confusion",
    operation_id="addConfusionEntry",
    status_code=201,
    responses={415: {"description": "Not an audio recording"}},
)
async def add_entry(
    child: ChildDep,
    meant: Annotated[EntryText, Form()],
    heard: Annotated[EntryText, Form()],
    db: DbDep,
    clock: ClockDep,
    settings: SettingsDep,
    file: Annotated[UploadFile | None, File()] = None,
) -> ConfusionEntryOut:
    """Log what the child meant and what it sounded like, with an optional recording."""
    assert child.id is not None
    now = clock.now()
    audio_key = None
    if file is not None:
        media = await store_upload(
            db, settings.media_dir, child.household_id, "confusion_audio", file, now
        )
        audio_key = media.key
    row = ConfusionEntry(
        child_id=child.id, meant=meant, heard=heard, audio_key=audio_key, created_at=now
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return entry_out(row)


@router.delete("/confusion/{entry_id}", operation_id="deleteConfusionEntry", status_code=204)
def delete_entry(entry_id: int, db: DbDep, user: UserDep, settings: SettingsDep) -> None:
    """Delete an entry and its recording."""
    row = db.get(ConfusionEntry, entry_id)
    if row is None:
        raise Problem(404, "not_found", "Not Found")
    child = load_child(db, user, row.child_id)
    key = row.audio_key
    db.delete(row)
    db.flush()
    delete_entry_audio(db, settings.media_dir, child.household_id, key)
    db.commit()
