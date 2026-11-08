"""Progress series (SPEC 14, TASK-17): what the progress screen charts and the SLP summary
PDF (TASK-18) prints, worked out from plain facts with no database.

- **Periods** are calendar days or weeks (Monday to Sunday) in a given time zone, so an
  evening session counts on the day the family practised it, not the UTC day. A period is
  named by its first day.
- **Accuracy** is per target, per period and per level, the weighted accuracy of the scored
  attempts in it (`scoring.weighted_accuracy`, close = `close_weight`). Listening exposures
  (no result) and attempts whose target was deleted are left out. A target that changed level
  inside a period has one point per level there.
- **Level marks** are the target's `LevelChange` rows, each in its period.
- **Error types** are the error the parent picked after Close or Not yet (a process id,
  `distortion` or `other`), counted per period; `missed` is every Close or Not yet in the
  period and `untagged` those with no error picked.
- **Volume** per period: sessions with at least one attempt logged (by when they started),
  scored attempts and listening exposures (by when they happened).
- **Intelligibility** is one point per probe that has a rating with verdicts, pooled over its
  ratings and counted from the stored verdicts (`probes.understood_counts`), oldest first.
  Points carry counts and the raters' relations, never the probe's words or what a rater heard.
"""

from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.engine.inputs import AttemptResult, TargetStatus
from app.engine.probes import percent, understood_counts
from app.engine.scoring import weighted_accuracy
from app.reference.models import Level

Group = Literal["day", "week"]
# The same values as app.models.types (the engine never imports the database layer).
LevelChangeReason = Literal["manual", "approach_change", "scheduler"]
ProbeKind = Literal["naming", "free_speech"]


# --- facts (what the loader reads from the database) -------------------------------------------


@dataclass(frozen=True)
class AttemptFact:
    at: datetime  # when it happened (aware)
    session_id: int
    target_id: int | None  # null once its target was deleted
    level: Level | None
    result: AttemptResult | None  # null for a listening exposure
    error_id: str | None  # a process id, "distortion" or "other"


@dataclass(frozen=True)
class SessionFact:
    id: int
    started_at: datetime
    attempts: int  # attempts logged in it, scored or not


@dataclass(frozen=True)
class LevelChangeFact:
    target_id: int
    at: datetime
    from_level: Level
    to_level: Level
    from_status: TargetStatus | None
    to_status: TargetStatus | None
    reason: LevelChangeReason


@dataclass(frozen=True)
class RatingFact:
    rater_relation: str
    rated_at: datetime
    items: Sequence[object]  # the stored per-item verdicts


@dataclass(frozen=True)
class ProbeFact:
    probe_id: int
    recorded_at: datetime
    kind: ProbeKind
    ratings: tuple[RatingFact, ...]


# --- series (what the API returns) -------------------------------------------------------------


class AccuracyPoint(BaseModel):
    period: date  # first day of the period
    level: Level  # the level the attempts were made at
    attempts: int  # scored attempts
    correct: int
    close: int
    not_yet: int
    accuracy: float  # weighted, 0 to 1


class LevelMark(BaseModel):
    at: datetime
    period: date
    from_level: Level
    to_level: Level
    from_status: TargetStatus | None  # set when the status changed (learned, archived)
    to_status: TargetStatus | None
    reason: LevelChangeReason


class ErrorPeriod(BaseModel):
    period: date
    missed: int  # Close and Not yet results
    untagged: int  # of those, the ones with no error type picked
    counts: dict[str, int]  # error type id -> attempts; types with none are left out


class ErrorTrend(BaseModel):
    error_types: list[str]  # every type in range, most frequent first, then by id
    periods: list[ErrorPeriod]  # every period in range


class VolumePeriod(BaseModel):
    period: date
    sessions: int  # sessions started in the period with at least one attempt logged
    scored_attempts: int
    exposures: int  # listening exposures (unscored)


class RatingPoint(BaseModel):
    rater_relation: str  # free text ("grandparent"); never a name by design
    rated_at: datetime
    words_understood: int
    words_total: int
    percent: float | None


class IntelligibilityPoint(BaseModel):
    probe_id: int
    recorded_at: datetime
    kind: ProbeKind
    words_understood: int  # every rating pooled
    words_total: int
    percent_understood: float
    ratings: list[RatingPoint]  # oldest first


# --- periods -----------------------------------------------------------------------------------


def _start(d: date, group: Group) -> date:
    return d - timedelta(days=d.weekday()) if group == "week" else d


def period_of(moment: datetime, tz: ZoneInfo, group: Group) -> date:
    """The first day of the period `moment` falls in, on the calendar of `tz` (a naive
    moment is UTC, as the database stores it)."""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return _start(moment.astimezone(tz).date(), group)


def periods(start: date, end: date, group: Group) -> list[date]:
    """Every period from the one holding `start` to the one holding `end`, by first day."""
    step = timedelta(days=7 if group == "week" else 1)
    out, current = [], _start(start, group)
    while current <= end:
        out.append(current)
        current += step
    return out


# --- series ------------------------------------------------------------------------------------


def accuracy_series(
    attempts: Iterable[AttemptFact], tz: ZoneInfo, group: Group, *, close_weight: float
) -> dict[int, list[AccuracyPoint]]:
    """Points per target id, by period then level order of first appearance in the period."""
    buckets: dict[int, dict[tuple[date, Level], list[AttemptResult]]] = defaultdict(dict)
    ordered = sorted(
        (a for a in attempts if a.result is not None and a.target_id is not None and a.level),
        key=lambda a: a.at,
    )
    for a in ordered:
        assert a.target_id is not None and a.level is not None and a.result is not None
        key = (period_of(a.at, tz, group), a.level)
        buckets[a.target_id].setdefault(key, []).append(a.result)
    out: dict[int, list[AccuracyPoint]] = {}
    for target_id, by_key in buckets.items():
        points = []
        for (period, level), results in by_key.items():
            accuracy = weighted_accuracy(results, close_weight)
            assert accuracy is not None
            counts = Counter(results)
            points.append(
                AccuracyPoint(
                    period=period,
                    level=level,
                    attempts=len(results),
                    correct=counts["correct"],
                    close=counts["close"],
                    not_yet=counts["not_yet"],
                    accuracy=accuracy,
                )
            )
        points.sort(key=lambda p: p.period)  # stable: level order inside a period is kept
        out[target_id] = points
    return out


def level_marks(
    changes: Iterable[LevelChangeFact], tz: ZoneInfo, group: Group
) -> dict[int, list[LevelMark]]:
    out: dict[int, list[LevelMark]] = defaultdict(list)
    for c in sorted(changes, key=lambda c: c.at):
        out[c.target_id].append(
            LevelMark(
                at=c.at,
                period=period_of(c.at, tz, group),
                from_level=c.from_level,
                to_level=c.to_level,
                from_status=c.from_status,
                to_status=c.to_status,
                reason=c.reason,
            )
        )
    return dict(out)


def error_trend(
    attempts: Iterable[AttemptFact], period_list: Sequence[date], tz: ZoneInfo, group: Group
) -> ErrorTrend:
    wanted = set(period_list)
    missed: Counter[date] = Counter()
    untagged: Counter[date] = Counter()
    counts: dict[date, Counter[str]] = defaultdict(Counter)
    totals: Counter[str] = Counter()
    for a in attempts:
        if a.result not in ("close", "not_yet"):
            continue
        period = period_of(a.at, tz, group)
        if period not in wanted:
            continue
        missed[period] += 1
        if a.error_id is None:
            untagged[period] += 1
        else:
            counts[period][a.error_id] += 1
            totals[a.error_id] += 1
    return ErrorTrend(
        error_types=sorted(totals, key=lambda e: (-totals[e], e)),
        periods=[
            ErrorPeriod(
                period=p, missed=missed[p], untagged=untagged[p], counts=dict(counts.get(p, {}))
            )
            for p in period_list
        ],
    )


def practice_volume(
    attempts: Iterable[AttemptFact],
    sessions: Iterable[SessionFact],
    period_list: Sequence[date],
    tz: ZoneInfo,
    group: Group,
) -> list[VolumePeriod]:
    wanted = set(period_list)
    n_sessions: Counter[date] = Counter()
    n_scored: Counter[date] = Counter()
    n_exposures: Counter[date] = Counter()
    for s in sessions:
        period = period_of(s.started_at, tz, group)
        if s.attempts > 0 and period in wanted:
            n_sessions[period] += 1
    for a in attempts:
        period = period_of(a.at, tz, group)
        if period not in wanted:
            continue
        if a.result is None:
            n_exposures[period] += 1
        else:
            n_scored[period] += 1
    return [
        VolumePeriod(
            period=p, sessions=n_sessions[p], scored_attempts=n_scored[p], exposures=n_exposures[p]
        )
        for p in period_list
    ]


def intelligibility_points(probes: Iterable[ProbeFact]) -> list[IntelligibilityPoint]:
    out = []
    for probe in sorted(probes, key=lambda p: (p.recorded_at, p.probe_id)):
        ratings = []
        for r in sorted(probe.ratings, key=lambda r: r.rated_at):
            understood, total = understood_counts(r.items)
            ratings.append(
                RatingPoint(
                    rater_relation=r.rater_relation,
                    rated_at=r.rated_at,
                    words_understood=understood,
                    words_total=total,
                    percent=percent(understood, total),
                )
            )
        understood = sum(r.words_understood for r in ratings)
        total = sum(r.words_total for r in ratings)
        pooled = percent(understood, total)
        if pooled is None:  # unrated: left out of the trend line
            continue
        out.append(
            IntelligibilityPoint(
                probe_id=probe.probe_id,
                recorded_at=probe.recorded_at,
                kind=probe.kind,
                words_understood=understood,
                words_total=total,
                percent_understood=pooled,
                ratings=ratings,
            )
        )
    return out
