"""Data export and delete per household and per child (SPEC 18, TASK-22).

Export: a zip holding `data.json` (every row of the child or household, table by table, as
stored), the media files under `media/` and a `README.txt` describing the layout. What is left
out: password hashes, login sessions (`auth_session`) and rater tokens (a token is a live
credential to a recording; its expiry is kept). Every table of the schema is named in
`EXPORT_TABLES` or `NOT_EXPORTED`, and a test fails when a new table is in neither.

Household delete: every row the household owns (children and everything under them through
the database cascade, household words, recordings, pictures, the redaction list, media rows),
every file under the household's media folder, its memberships, users who then belong to no
household (their logins cascade), and the household row.
"""

import json
import zipfile
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from tempfile import SpooledTemporaryFile
from typing import Any

from sqlmodel import Session, SQLModel, col, or_, select

from app.audit import forget_household, record
from app.display_settings import read_display_settings
from app.media import (
    file_path,
    household_dir,
    remove_dir_after_commit,
    remove_file_after_commit,
)
from app.models import (
    Attempt,
    AuditEvent,
    Child,
    ConfusionAnalysis,
    ConfusionEntry,
    Goal,
    Household,
    HouseholdWord,
    IntelligibilityProbe,
    LevelChange,
    MediaFile,
    Membership,
    PictureUpload,
    PracticeSession,
    ProbeRating,
    RedactionTerm,
    Suggestion,
    Target,
    TargetWord,
    User,
    WordRecording,
)
from app.retention import read_retention

FORMAT = "sound-sprouts-export"
FORMAT_VERSION = 1

# Table name -> model, in the order data.json lists them.
EXPORT_TABLES: dict[str, type[SQLModel]] = {
    "child": Child,
    "goal": Goal,
    "target": Target,
    "target_word": TargetWord,
    "level_change": LevelChange,
    "session": PracticeSession,
    "attempt": Attempt,
    "suggestion": Suggestion,
    "confusion_entry": ConfusionEntry,
    "confusion_analysis": ConfusionAnalysis,
    "intelligibility_probe": IntelligibilityProbe,
    "probe_rating": ProbeRating,
    "household_word": HouseholdWord,
    "redaction_term": RedactionTerm,
    "word_recording": WordRecording,
    "picture_upload": PictureUpload,
    "media_file": MediaFile,
    "audit_event": AuditEvent,
}
# Tables whose rows are not exported as rows, and why.
NOT_EXPORTED: dict[str, str] = {
    "household": "exported as the `household` object (name, settings, display settings)",
    "membership": "exported as `household.members` (email and role)",
    "user": "password hashes stay; the email shows in `household.members`",
    "auth_session": "logins are not data about the household",
}
# Columns never exported.
OMIT: dict[str, frozenset[str]] = {
    "intelligibility_probe": frozenset({"rater_token"}),
}

EXTENSIONS = {
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/mpeg": ".mp3",
    "audio/aac": ".aac",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}

README = """Sound Sprouts data export
=========================

This archive holds {what}, as stored on {date} (UTC).

data.json
  format, version   "sound-sprouts-export", 1
  scope             "household" or "child"
  exported_at       when the archive was made (UTC, ISO 8601)
  household         for a household export: id, name, settings, display_settings,
                    recording_retention and members (email and role); null for a child
  tables            one list per database table, each row with its stored columns.
                    Ids link rows to each other (a target's child_id, an attempt's
                    session_id). Reference ids (word, phoneme, process, approach) point into
                    the app's built-in word bank and clinical reference data.
                    Each media_file row has "file": the path of its file in this archive,
                    or null when the file was missing on the server. audit_event lists
                    who exported or deleted what and when (ids and times only; household
                    exports only).

media/
  The recordings and pictures, named <key>.<extension>. Attempt recordings, confusion
  log audio and intelligibility check recordings are recordings of the child; word
  recordings are the parent's own models; pictures are the parent's uploads.

Left out on purpose: passwords (stored only as hashes), login sessions, and the tokens of
listening links (a token would still open the recording while the link is live).
"""


def _row(table: str, row: SQLModel) -> dict[str, Any]:
    data = row.model_dump(mode="json")
    for name in OMIT.get(table, ()):
        data.pop(name, None)
    return data


def _child_rows(db: Session, child_ids: list[int]) -> dict[str, list[SQLModel]]:
    def by_child(model: Any) -> list[SQLModel]:
        return list(
            db.exec(select(model).where(col(model.child_id).in_(child_ids)).order_by(model.id))
        )

    targets = by_child(Target)
    target_ids = [t.id for t in targets]  # type: ignore[attr-defined]
    sessions = by_child(PracticeSession)
    session_ids = [s.id for s in sessions]  # type: ignore[attr-defined]
    probes = by_child(IntelligibilityProbe)
    probe_ids = [p.id for p in probes]  # type: ignore[attr-defined]
    return {
        "child": list(
            db.exec(select(Child).where(col(Child.id).in_(child_ids)).order_by(col(Child.id)))
        ),
        "goal": by_child(Goal),
        "target": targets,
        "target_word": list(
            db.exec(
                select(TargetWord)
                .where(col(TargetWord.target_id).in_(target_ids))
                .order_by(col(TargetWord.id))
            )
        ),
        "level_change": list(
            db.exec(
                select(LevelChange)
                .where(col(LevelChange.target_id).in_(target_ids))
                .order_by(col(LevelChange.id))
            )
        ),
        "session": sessions,
        "attempt": list(
            db.exec(
                select(Attempt)
                .where(col(Attempt.session_id).in_(session_ids))
                .order_by(col(Attempt.id))
            )
        ),
        "suggestion": by_child(Suggestion),
        "confusion_entry": by_child(ConfusionEntry),
        "confusion_analysis": by_child(ConfusionAnalysis),
        "intelligibility_probe": probes,
        "probe_rating": list(
            db.exec(
                select(ProbeRating)
                .where(col(ProbeRating.probe_id).in_(probe_ids))
                .order_by(col(ProbeRating.id))
            )
        ),
    }


def child_media(db: Session, child: Child) -> list[MediaFile]:
    """Every recording of the child: attempt recordings naming the child or named by the
    child's attempts, confusion audio and check recordings; only the child's household's."""
    rows = _child_rows(db, [child.id or 0])
    keys: set[str] = set(db.exec(select(MediaFile.key).where(MediaFile.child_id == child.id)).all())
    # Only attempt recordings of this child or no child: an attempt from before TASK-39 may
    # name a parent's model or a sibling's try.
    named = {a.recording_key for a in rows["attempt"] if a.recording_key}  # type: ignore[attr-defined]
    keys |= set(
        db.exec(
            select(MediaFile.key).where(
                col(MediaFile.key).in_(named),
                MediaFile.kind == "attempt_recording",
                or_(col(MediaFile.child_id) == child.id, col(MediaFile.child_id).is_(None)),
            )
        ).all()
    )
    keys |= {e.audio_key for e in rows["confusion_entry"] if e.audio_key}  # type: ignore[attr-defined]
    keys |= {p.recording_key for p in rows["intelligibility_probe"] if p.recording_key}  # type: ignore[attr-defined]
    return list(
        db.exec(
            select(MediaFile)
            .where(col(MediaFile.key).in_(keys), MediaFile.household_id == child.household_id)
            .order_by(col(MediaFile.created_at), col(MediaFile.key))
        )
    )


def _household_tables(db: Session, household_id: int) -> dict[str, list[SQLModel]]:
    def by_household(model: Any, *order: Any) -> list[SQLModel]:
        return list(
            db.exec(select(model).where(model.household_id == household_id).order_by(*order))
        )

    child_ids = list(db.exec(select(Child.id).where(Child.household_id == household_id)).all())
    tables = _child_rows(db, [i for i in child_ids if i is not None])
    tables["household_word"] = by_household(HouseholdWord, col(HouseholdWord.id))
    tables["redaction_term"] = by_household(RedactionTerm, col(RedactionTerm.id))
    tables["word_recording"] = by_household(WordRecording, col(WordRecording.id))
    tables["picture_upload"] = by_household(PictureUpload, col(PictureUpload.id))
    tables["media_file"] = by_household(MediaFile, col(MediaFile.created_at), col(MediaFile.key))
    tables["audit_event"] = by_household(AuditEvent, col(AuditEvent.id))
    return tables


def _household_object(db: Session, household: Household) -> dict[str, Any]:
    members = db.exec(
        select(User.email, Membership.role)
        .join(Membership, col(Membership.user_id) == col(User.id))
        .where(Membership.household_id == household.id)
        .order_by(col(User.id))
    ).all()
    return {
        "id": household.id,
        "name": household.name,
        "settings": household.settings,
        "display_settings": read_display_settings(household).model_dump(mode="json"),
        "recording_retention": read_retention(household),
        "members": [{"email": email, "role": role} for email, role in members],
    }


def _media_name(row: MediaFile) -> str:
    return f"media/{row.key}{EXTENSIONS.get(row.content_type, '')}"


def build_export(
    db: Session,
    media_dir: Path,
    now: datetime,
    *,
    household: Household | None = None,
    child: Child | None = None,
) -> SpooledTemporaryFile:  # type: ignore[type-arg]
    """The zip, in a spooled temporary file positioned at its start (the caller closes it)."""
    if household is not None:
        assert household.id is not None
        tables = _household_tables(db, household.id)
        what = "everything stored for one household"
        head: dict[str, Any] | None = _household_object(db, household)
        scope = "household"
    else:
        assert child is not None and child.id is not None
        tables = _child_rows(db, [child.id])
        for name in (
            "household_word",
            "redaction_term",
            "word_recording",
            "picture_upload",
            "audit_event",
        ):
            tables[name] = []
        tables["media_file"] = list(child_media(db, child))
        what = "everything stored for one child"
        head = None
        scope = "child"

    out: dict[str, list[dict[str, Any]]] = {}
    files: list[tuple[str, Path]] = []
    for name in EXPORT_TABLES:
        out[name] = [_row(name, r) for r in tables[name]]
    for row, data in zip(tables["media_file"], out["media_file"], strict=True):
        assert isinstance(row, MediaFile)
        try:
            path = file_path(media_dir, row)
        except ValueError:
            path = None
        if path is not None and path.is_file():
            data["file"] = _media_name(row)
            files.append((data["file"], path))
        else:
            data["file"] = None

    document = {
        "format": FORMAT,
        "version": FORMAT_VERSION,
        "scope": scope,
        "exported_at": now.isoformat(),
        "household": head,
        "tables": out,
    }
    spool = SpooledTemporaryFile(max_size=16 * 1024 * 1024)  # noqa: SIM115 - returned open
    with zipfile.ZipFile(spool, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("data.json", json.dumps(document, indent=2, ensure_ascii=False))
        zf.writestr("README.txt", README.format(what=what, date=now.date().isoformat()))
        for name, path in files:
            # Recordings and pictures are already compressed.
            zf.write(path, name, compress_type=zipfile.ZIP_STORED)
    spool.seek(0)
    return spool


def iter_file(spool: SpooledTemporaryFile, chunk: int = 64 * 1024) -> Iterator[bytes]:  # type: ignore[type-arg]
    try:
        while data := spool.read(chunk):
            yield data
    finally:
        spool.close()


def delete_household(
    db: Session, media_dir: Path, household: Household, *, user_id: int, now: datetime
) -> None:
    """Delete everything the household owns, its files, and users left with no household.

    The database delete is committed first; the files and the household's media folder go
    only after the commit succeeds, so a failed commit leaves the household whole (SPEC 18)."""
    assert household.id is not None
    hid = household.id
    member_ids = list(
        db.exec(select(Membership.user_id).where(Membership.household_id == hid)).all()
    )
    for media in db.exec(select(MediaFile).where(MediaFile.household_id == hid)).all():
        remove_file_after_commit(db, media_dir, media)
    # Files with no row (an upload interrupted between the file and the commit) go too.
    remove_dir_after_commit(db, household_dir(media_dir, hid))
    for membership in db.exec(select(Membership).where(Membership.household_id == hid)).all():
        db.delete(membership)
    db.flush()
    # The database cascades from the household row to every household- and child-scoped
    # table (children, goals, targets, sessions, attempts, probes, words, media rows, ...).
    db.delete(household)
    db.flush()
    for member_id in member_ids:
        if db.exec(select(Membership).where(Membership.user_id == member_id)).first() is None:
            user = db.get(User, member_id)
            if user is not None:
                db.delete(user)  # its logins cascade
    # The household's audit events go; the delete itself is recorded (ids and a time only).
    forget_household(db, hid)
    record(db, household_id=hid, user_id=user_id, action="delete_household", target_id=hid, now=now)
    db.commit()
