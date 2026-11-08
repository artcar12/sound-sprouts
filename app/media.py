"""Household-owned media files (SPEC.md sections 6, 17 and 18).

Files live at MEDIA_DIR/<household_id>/<key>. Keys are random URL-safe tokens checked against
`KEY_RE` before any path is built, so a key can't name another directory. Every file has a
`MediaFile` row naming its household; `GET /api/media/{key}` serves only those rows, and only
to members of that household. The stored content type comes from sniffing the bytes, never
from the client's header, and only the audio and image types below are accepted (no SVG/HTML).
"""

import contextlib
import os
import re
import secrets
from datetime import datetime
from pathlib import Path

from fastapi import UploadFile
from sqlmodel import Session

from app.messages import Problem
from app.models import MediaFile
from app.models.types import MediaKind

KEY_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_IMAGE_BYTES = 5 * 1024 * 1024
AUDIO_KINDS: frozenset[str] = frozenset(
    {"word_recording", "attempt_recording", "confusion_audio", "probe"}
)


def sniff(data: bytes) -> str | None:
    """The media type of these bytes, if it is one we accept."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "audio/webm"  # MediaRecorder outside Safari
    if data[4:8] == b"ftyp":
        return "audio/mp4"  # MediaRecorder in iOS Safari
    if data.startswith(b"OggS"):
        return "audio/ogg"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data.startswith(b"ID3") or data[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "audio/mpeg"
    if data[:2] in (b"\xff\xf1", b"\xff\xf9"):
        return "audio/aac"
    return None


def household_dir(media_dir: Path, household_id: int) -> Path:
    return media_dir / str(int(household_id))


def file_path(media_dir: Path, row: MediaFile) -> Path:
    if not KEY_RE.match(row.key):
        raise ValueError(f"bad media key {row.key!r}")
    return household_dir(media_dir, row.household_id) / row.key


async def store_upload(
    db: Session,
    media_dir: Path,
    household_id: int,
    kind: MediaKind,
    upload: UploadFile,
    now: datetime,
    child_id: int | None = None,
) -> MediaFile:
    """Validate and save an upload; adds (does not commit) its MediaFile row. `child_id` names
    the child an attempt recording belongs to (SPEC 18: it goes when the child does)."""
    is_audio = kind in AUDIO_KINDS
    limit = MAX_AUDIO_BYTES if is_audio else MAX_IMAGE_BYTES
    data = await upload.read(limit + 1)
    if len(data) > limit:
        mb = limit // (1024 * 1024)
        raise Problem(413, "file_too_large", f"file is larger than {mb} MB", mb=mb)
    if not data:
        raise Problem(422, "file_empty", "file is empty")
    content_type = sniff(data)
    if content_type is None or content_type.startswith("image/") == is_audio:
        if is_audio:
            raise Problem(415, "expected_audio", "expected an audio recording")
        raise Problem(415, "expected_image", "expected a PNG, JPEG, WebP or GIF image")
    key = secrets.token_urlsafe(24)
    folder = household_dir(media_dir, household_id)
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / f".{key}.tmp"
    tmp.write_bytes(data)
    os.replace(tmp, folder / key)
    row = MediaFile(
        key=key,
        household_id=household_id,
        kind=kind,
        content_type=content_type,
        size=len(data),
        created_at=now,
        child_id=child_id,
    )
    db.add(row)
    return row


def remove_file(media_dir: Path, row: MediaFile) -> None:
    """Delete the file on disk (the caller deletes the row)."""
    with contextlib.suppress(ValueError):
        file_path(media_dir, row).unlink(missing_ok=True)
