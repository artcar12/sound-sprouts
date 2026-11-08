"""Rater links (SPEC 13, 18): the one place a request reaches household media without a login.

`GET /api/rate/{token}`, `GET /api/rate/{token}/recording` and `POST /api/rate/{token}` take a
probe's rater token instead of a session. They expose that probe only: its kind, the words of
its items (no word ids, child, household or media key), its recording, and whether someone has
rated it. A rating is per-item verdicts with optional transcriptions and the rater's relation
("grandparent"); there is no name field, and unknown fields are refused.

The gate: a token must look like one (`secrets.token_urlsafe(32)`, 43 URL-safe characters) and
match a probe's `rater_token` (a unique index lookup, then a constant-time compare) whose
expiry is in the future. Unknown, malformed, expired, revoked and deleted all answer the same
404, so a caller can't tell them apart. Tokens carry 256 random bits, so guessing one is not
practical and there is no rate limit. These routes have no CSRF header check: there is no
cookie to ride on, and the rater's browser may not be our app. The token is never logged: the
uvicorn access log hides it (`app.main.RaterTokenFilter`) and nothing here logs a request.
"""

import re
import secrets
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlmodel import Session, select

from app.api.deps import SettingsDep
from app.api.intelligibility import MAX_RATINGS, link_expired, probe_ratings
from app.db import ClockDep, DbDep
from app.engine.probes import ProbeItem, Verdict
from app.media import file_path
from app.messages import Problem
from app.models import Child, IntelligibilityProbe, MediaFile, ProbeRating
from app.models.types import ProbeKind

router = APIRouter(prefix="/api", tags=["rate"])

TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$")
MAX_RELATION = 40
MAX_HEARD = 80


def _not_found() -> Problem:
    return Problem(404, "not_found", "Not Found")


def probe_for_token(db: Session, token: str, now: datetime) -> IntelligibilityProbe:
    if not TOKEN_RE.match(token):
        raise _not_found()
    probe = db.exec(
        select(IntelligibilityProbe).where(IntelligibilityProbe.rater_token == token)
    ).first()
    if (
        probe is None
        or probe.rater_token is None
        or not secrets.compare_digest(probe.rater_token, token)
        or link_expired(probe.rater_token_expires, now)
    ):
        raise _not_found()
    return probe


class RateWord(BaseModel):
    word: str


class RateProbeOut(BaseModel):
    """What a rater sees: the words to listen for and nothing about the child or household."""

    kind: ProbeKind
    items: list[RateWord]
    has_recording: bool
    already_rated: bool  # someone rated this probe already; another rating is still welcome
    expires_at: datetime


class RatingItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    understood: bool
    heard: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_HEARD)] | None = (
        None  # what the rater heard, when they wrote it
    )


class RatingIn(BaseModel):
    """A rating. Deliberately no name: the relation says who listened ("grandparent")."""

    model_config = ConfigDict(extra="forbid")

    rater_relation: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_RELATION)
    ]
    items: list[RatingItemIn] = Field(max_length=200)  # one per item, in the probe's order


class RatingDone(BaseModel):
    words_understood: int
    words_total: int


@router.get("/rate/{token}", operation_id="getRatingProbe")
def get_rating_probe(token: str, db: DbDep, clock: ClockDep) -> RateProbeOut:
    probe = probe_for_token(db, token, clock.now())
    assert probe.id is not None and probe.rater_token_expires is not None
    return RateProbeOut(
        kind=probe.kind,
        items=[RateWord(word=ProbeItem.model_validate(i).word) for i in probe.items],
        has_recording=probe.recording_key is not None,
        already_rated=bool(probe_ratings(db, probe.id)),
        expires_at=probe.rater_token_expires,
    )


@router.get(
    "/rate/{token}/recording",
    operation_id="getRatingRecording",
    response_class=FileResponse,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
def get_rating_recording(
    token: str, db: DbDep, clock: ClockDep, settings: SettingsDep
) -> FileResponse:
    probe = probe_for_token(db, token, clock.now())
    child_household = _household_of(db, probe)
    row = db.get(MediaFile, probe.recording_key) if probe.recording_key else None
    if row is None or row.household_id != child_household:
        raise _not_found()
    path = file_path(settings.media_dir, row)
    if not path.is_file():
        raise _not_found()
    return FileResponse(
        path,
        media_type=row.content_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Referrer-Policy": "no-referrer",
        },
    )


def _household_of(db: Session, probe: IntelligibilityProbe) -> int:
    child = db.get(Child, probe.child_id)
    if child is None:  # pragma: no cover - the probe cascades with the child
        raise _not_found()
    return child.household_id


@router.post("/rate/{token}", operation_id="rateProbe", status_code=201)
def rate_probe(token: str, body: RatingIn, db: DbDep, clock: ClockDep) -> RatingDone:
    now = clock.now()
    probe = probe_for_token(db, token, now)
    assert probe.id is not None
    words = [ProbeItem.model_validate(i).word for i in probe.items]
    if not words or probe.recording_key is None:  # pragma: no cover - the link needs both
        raise _not_found()
    if len(body.items) != len(words):
        raise Problem(
            422,
            "rating_items_mismatch",
            f"rate each of the {len(words)} words once",
            expected=len(words),
        )
    if len(probe_ratings(db, probe.id)) >= MAX_RATINGS:
        raise Problem(
            409, "rating_limit", f"this probe has {MAX_RATINGS} ratings already", max=MAX_RATINGS
        )
    items = [
        Verdict(word=w, understood=i.understood, heard=i.heard or None)
        for w, i in zip(words, body.items, strict=True)
    ]
    understood = sum(v.understood for v in items)
    db.add(
        ProbeRating(
            probe_id=probe.id,
            rater_relation=body.rater_relation,
            words_total=len(items),
            words_understood=understood,
            items=[v.model_dump() for v in items],
            rated_at=now,
        )
    )
    db.commit()
    return RatingDone(words_understood=understood, words_total=len(items))
