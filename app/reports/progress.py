"""A child's progress series over a date range (SPEC 14, TASK-17), read from the database.

`child_progress` is what `GET /api/children/{child_id}/progress` returns and what the SLP
summary PDF (TASK-18) builds its charts from, server side: one call, one `ChildProgress`.
The aggregation itself lives in `app.engine.trends`; this module only reads the rows (the
child's attempts, sessions, level changes and probe ratings in the range) and resolves the
range. Nothing here is stored: accuracy is worked out from attempts on every read.

The range is whole days `start` to `end` on the calendar of `tz` (an IANA zone name, the
browser's own zone from the screen). Left out, `end` is today there and `start` the Monday 11
weeks before `end`'s week, so the default shows 12 whole weeks with the current one last. At
most `MAX_DAYS` days.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel
from sqlmodel import Session, col, func, select

from app.children import child_targets
from app.engine.inputs import TargetStatus
from app.engine.trends import (
    AccuracyPoint,
    AttemptFact,
    ErrorTrend,
    Group,
    IntelligibilityPoint,
    LevelChangeFact,
    LevelMark,
    ProbeFact,
    RatingFact,
    SessionFact,
    VolumePeriod,
    accuracy_series,
    error_trend,
    intelligibility_points,
    level_marks,
    periods,
    practice_volume,
)
from app.models import (
    Attempt,
    Child,
    IntelligibilityProbe,
    LevelChange,
    PracticeSession,
    ProbeRating,
    Target,
)
from app.progress import scheduler_for
from app.reference import Reference
from app.reference.models import Level, Position, TargetKind

DEFAULT_WEEKS = 12
MAX_DAYS = 731  # two years
DEFAULT_CLOSE_WEIGHT = 0.5  # SPEC 10, when the approach's scheduler sets none


class RangeError(ValueError):
    """`start` after `end`, or a range longer than MAX_DAYS."""


class UnknownTimeZone(ValueError):
    pass


@dataclass(frozen=True)
class ProgressRange:
    start: date
    end: date
    group: Group
    tz: ZoneInfo

    @property
    def utc_bounds(self) -> tuple[datetime, datetime]:
        """[start 00:00, the day after end 00:00) in `tz`, as UTC."""
        lo = datetime.combine(self.start, time(), self.tz).astimezone(UTC)
        hi = datetime.combine(self.end + timedelta(days=1), time(), self.tz).astimezone(UTC)
        return lo, hi


def time_zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as e:  # ValueError: a path-like or malformed key
        raise UnknownTimeZone(name) from e


def resolve_range(
    now: datetime,
    *,
    start: date | None = None,
    end: date | None = None,
    group: Group = "week",
    tz: str = "UTC",
) -> ProgressRange:
    zone = time_zone(tz)
    end = end or now.astimezone(zone).date()
    if start is None:
        start = end - timedelta(days=end.weekday(), weeks=DEFAULT_WEEKS - 1)
    if start > end or (end - start).days + 1 > MAX_DAYS:
        raise RangeError(f"start {start} to end {end}")
    return ProgressRange(start=start, end=end, group=group, tz=zone)


class TargetSeries(BaseModel):
    target_id: int
    # Enough to name the target in either term set (the screen's targetTitle, the PDF's names).
    kind: TargetKind
    process_id: str | None
    phoneme_id: str | None
    position: Position | None
    in_cluster: bool | None
    level: Level  # now
    status: TargetStatus  # now
    points: list[AccuracyPoint]  # oldest first
    level_changes: list[LevelMark]  # in the range, oldest first


class ChildProgress(BaseModel):
    child_id: int
    start: date
    end: date
    group: Group
    tz: str
    # The day of the child's first logged try ever (scored or listening), in `tz`; None before
    # any. The screen opens on 4 weeks by day when this is recent (SPEC 14, TASK-61).
    first_practice: date | None
    periods: list[date]  # every period in the range, by first day (volume and errors use them all)
    close_weight: float  # how a Close counts in `accuracy` (the child's approach)
    # Active targets, plus any other target with a point or a level change in the range.
    targets: list[TargetSeries]
    errors: ErrorTrend
    volume: list[VolumePeriod]
    intelligibility: list[IntelligibilityPoint]  # rated probes recorded in the range, oldest first


def close_weight_for(ref: Reference, child: Child) -> float:
    approach = ref.approaches.get(child.approach_id)
    if approach is None:
        return DEFAULT_CLOSE_WEIGHT
    _scheduler, cfg = scheduler_for(approach)
    return float(getattr(cfg, "close_weight", DEFAULT_CLOSE_WEIGHT))


def _attempts(db: Session, child_id: int, lo: datetime, hi: datetime) -> list[AttemptFact]:
    rows = db.exec(
        select(Attempt)
        .join(PracticeSession, col(PracticeSession.id) == col(Attempt.session_id))
        .where(
            PracticeSession.child_id == child_id,
            col(Attempt.created_at) >= lo,
            col(Attempt.created_at) < hi,
        )
    )
    return [
        AttemptFact(
            at=a.created_at,
            session_id=a.session_id,
            target_id=a.target_id,
            level=a.level,
            result=a.result,
            error_id=a.error_process_id,
        )
        for a in rows
    ]


def _sessions(db: Session, child_id: int, lo: datetime, hi: datetime) -> list[SessionFact]:
    rows = db.exec(
        select(PracticeSession.id, PracticeSession.started_at, func.count(col(Attempt.id)))
        .outerjoin(Attempt, col(Attempt.session_id) == col(PracticeSession.id))
        .where(
            PracticeSession.child_id == child_id,
            col(PracticeSession.started_at) >= lo,
            col(PracticeSession.started_at) < hi,
        )
        .group_by(col(PracticeSession.id))
    )
    return [SessionFact(id=sid or 0, started_at=at, attempts=n) for sid, at, n in rows]


def _level_changes(
    db: Session, target_ids: Sequence[int], lo: datetime, hi: datetime
) -> list[LevelChangeFact]:
    if not target_ids:
        return []
    rows = db.exec(
        select(LevelChange).where(
            col(LevelChange.target_id).in_(list(target_ids)),
            col(LevelChange.at) >= lo,
            col(LevelChange.at) < hi,
        )
    )
    return [
        LevelChangeFact(
            target_id=c.target_id,
            at=c.at,
            from_level=c.from_level,
            to_level=c.to_level,
            from_status=c.from_status,
            to_status=c.to_status,
            reason=c.reason,
        )
        for c in rows
    ]


def _probes(db: Session, child_id: int, lo: datetime, hi: datetime) -> list[ProbeFact]:
    probes = list(
        db.exec(
            select(IntelligibilityProbe).where(
                IntelligibilityProbe.child_id == child_id,
                col(IntelligibilityProbe.recorded_at) >= lo,
                col(IntelligibilityProbe.recorded_at) < hi,
            )
        )
    )
    ratings: dict[int, list[RatingFact]] = {}
    if probes:
        for r in db.exec(
            select(ProbeRating).where(
                col(ProbeRating.probe_id).in_([p.id for p in probes if p.id is not None])
            )
        ):
            ratings.setdefault(r.probe_id, []).append(
                RatingFact(rater_relation=r.rater_relation, rated_at=r.rated_at, items=r.items)
            )
    return [
        ProbeFact(
            probe_id=p.id or 0,
            recorded_at=p.recorded_at,
            kind=p.kind,
            ratings=tuple(ratings.get(p.id or 0, [])),
        )
        for p in probes
    ]


def _first_practice(db: Session, child_id: int, tz: ZoneInfo) -> date | None:
    first = db.exec(
        select(func.min(col(Attempt.created_at)))
        .join(PracticeSession, col(PracticeSession.id) == col(Attempt.session_id))
        .where(PracticeSession.child_id == child_id)
    ).one()
    if first is None:
        return None
    if first.tzinfo is None:  # SQLite hands an aggregate back without the column's zone
        first = first.replace(tzinfo=UTC)
    return first.astimezone(tz).date()


def child_progress(db: Session, ref: Reference, child: Child, rng: ProgressRange) -> ChildProgress:
    """Every progress series for one child over `rng` (household access is the caller's check)."""
    assert child.id is not None
    lo, hi = rng.utc_bounds
    period_list = periods(rng.start, rng.end, rng.group)
    attempts = _attempts(db, child.id, lo, hi)
    close_weight = close_weight_for(ref, child)
    points = accuracy_series(attempts, rng.tz, rng.group, close_weight=close_weight)
    all_targets: list[Target] = child_targets(db, child.id)
    marks = level_marks(
        _level_changes(db, [t.id for t in all_targets if t.id is not None], lo, hi),
        rng.tz,
        rng.group,
    )
    targets = [
        TargetSeries(
            target_id=t.id,
            kind=t.kind,
            process_id=t.process_id,
            phoneme_id=t.phoneme_id,
            position=t.position,
            in_cluster=t.in_cluster,
            level=t.level,
            status=t.status,
            points=points.get(t.id, []),
            level_changes=marks.get(t.id, []),
        )
        for t in sorted(all_targets, key=lambda t: t.id or 0)
        if t.id is not None and (t.status == "active" or t.id in points or t.id in marks)
    ]
    return ChildProgress(
        child_id=child.id,
        start=rng.start,
        end=rng.end,
        group=rng.group,
        tz=rng.tz.key,
        first_practice=_first_practice(db, child.id, rng.tz),
        periods=period_list,
        close_weight=close_weight,
        targets=targets,
        errors=error_trend(attempts, period_list, rng.tz, rng.group),
        volume=practice_volume(
            attempts, _sessions(db, child.id, lo, hi), period_list, rng.tz, rng.group
        ),
        intelligibility=intelligibility_points(_probes(db, child.id, lo, hi)),
    )
