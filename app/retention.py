"""Recording retention (SPEC 17, 18; TASK-22).

Each household picks how long recordings of the child's voice are kept: `keep` (until the
parent deletes them, the default), `30_days`, `90_days` or `1_year`. The setting lives in
`Household.settings["recording_retention"]` (the JSON column every household already has, so no
migration: a missing or unknown value reads as `keep`).

What it covers: the child's voice, media kinds `attempt_recording`, `confusion_audio` and
`probe`. A parent's own word recordings and uploaded pictures are not child data and stay until
the parent deletes them. A recording is older than the window by its `MediaFile.created_at`.
An intelligibility check recording stays while its listening link is live, so a listener with
the page open can still play it; it goes on the first run after the link ends.

What it does: deletes the `MediaFile` row and clears the key on the row that named it
(`Attempt.recording_key`, `ConfusionEntry.audio_key`, `IntelligibilityProbe.recording_key`);
the file goes only once that commit succeeds (SPEC 18).
The attempt, its score and its auto suggestion, the confusion entry and the check with its
ratings all stay. It logs counts only, never keys, words or names.

When: on app startup, daily from `sound-sprouts-retention.timer` (`python -m app.retention`),
and for one household at once when its setting changes (the route answers how many went).
"""

import logging
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal, get_args

from sqlalchemy import Engine, make_url
from sqlmodel import Session, col, select

from app.config import get_settings
from app.db import make_engine, utcnow
from app.media import remove_file_after_commit
from app.models import Attempt, ConfusionEntry, Household, IntelligibilityProbe, MediaFile

log = logging.getLogger(__name__)

Retention = Literal["keep", "30_days", "90_days", "1_year"]
RETENTION_DAYS: dict[str, int] = {"30_days": 30, "90_days": 90, "1_year": 365}
DEFAULT_RETENTION: Retention = "keep"
SETTING_KEY = "recording_retention"
# The child's voice. Parent word recordings and pictures are not here, on purpose.
CHILD_VOICE_KINDS: tuple[str, ...] = ("attempt_recording", "confusion_audio", "probe")


def read_retention(household: Household) -> Retention:
    value = (household.settings or {}).get(SETTING_KEY)
    return value if value in get_args(Retention) else DEFAULT_RETENTION


def write_retention(household: Household, value: Retention) -> None:
    household.settings = {**(household.settings or {}), SETTING_KEY: value}


@dataclass
class RetentionCounts:
    by_kind: dict[str, int] = field(default_factory=lambda: dict.fromkeys(CHILD_VOICE_KINDS, 0))

    @property
    def total(self) -> int:
        return sum(self.by_kind.values())

    def add(self, other: "RetentionCounts") -> None:
        for kind, n in other.by_kind.items():
            self.by_kind[kind] += n

    def as_dict(self) -> dict[str, int]:
        return {**self.by_kind, "total": self.total}


def _clear_references(db: Session, media: MediaFile) -> None:
    key = media.key
    if media.kind == "attempt_recording":
        for attempt in db.exec(select(Attempt).where(Attempt.recording_key == key)):
            attempt.recording_key = None
            db.add(attempt)
    elif media.kind == "confusion_audio":
        for entry in db.exec(select(ConfusionEntry).where(ConfusionEntry.audio_key == key)):
            entry.audio_key = None
            db.add(entry)
    elif media.kind == "probe":
        for probe in db.exec(
            select(IntelligibilityProbe).where(IntelligibilityProbe.recording_key == key)
        ):
            probe.recording_key = None
            db.add(probe)


def _on_live_link(db: Session, media: MediaFile, now: datetime) -> bool:
    if media.kind != "probe":
        return False
    probes = db.exec(
        select(IntelligibilityProbe).where(IntelligibilityProbe.recording_key == media.key)
    )
    return any(
        p.rater_token is not None
        and p.rater_token_expires is not None
        and p.rater_token_expires > now
        for p in probes
    )


def apply_retention(
    db: Session, media_dir: Path, household: Household, now: datetime
) -> RetentionCounts:
    """Delete this household's child voice recordings older than its window; commits."""
    counts = RetentionCounts()
    days = RETENTION_DAYS.get(read_retention(household))
    if days is None:
        return counts
    cutoff = now - timedelta(days=days)
    old = db.exec(
        select(MediaFile).where(
            MediaFile.household_id == household.id,
            col(MediaFile.kind).in_(CHILD_VOICE_KINDS),
            MediaFile.created_at < cutoff,
        )
    ).all()
    for media in old:
        if _on_live_link(db, media, now):
            continue
        _clear_references(db, media)
        db.delete(media)
        db.flush()
        remove_file_after_commit(db, media_dir, media)
        counts.by_kind[media.kind] += 1
    db.commit()
    return counts


def run_retention(engine: Engine, media_dir: Path, now: datetime) -> RetentionCounts:
    """The job: every household with a window. Logs counts only."""
    total = RetentionCounts()
    households = 0
    with Session(engine) as db:
        for household in db.exec(select(Household).order_by(col(Household.id))).all():
            if read_retention(household) == "keep":
                continue
            counts = apply_retention(db, media_dir, household, now)
            if counts.total:
                households += 1
            total.add(counts)
    parts = ", ".join(f"{kind} {n}" for kind, n in total.by_kind.items())
    log.info(
        "retention: removed %d recordings (%s) in %d households", total.total, parts, households
    )
    return total


def run_at_startup(engine: Engine, media_dir: Path) -> None:
    """Called from the app's lifespan. A failure is logged by class name and never stops the
    app: the timer runs the job again within a day."""
    try:
        run_retention(engine, media_dir, utcnow())
    except Exception as exc:
        log.warning("retention: startup run failed (%s)", type(exc).__name__)


def main(argv: Sequence[str] | None = None) -> int:
    """`python -m app.retention`: run the job once against DATABASE_URL and MEDIA_DIR."""
    del argv
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(message)s")
    settings = get_settings()
    url = make_url(settings.database_url)
    if url.get_backend_name() == "sqlite" and url.database and not Path(url.database).exists():
        # Never create an empty database (a fresh VM before its restore, SPEC 19).
        log.info("retention: no database at the configured path, nothing to do")
        return 0
    engine = make_engine(settings.database_url)
    try:
        run_retention(engine, settings.media_dir, utcnow())
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
