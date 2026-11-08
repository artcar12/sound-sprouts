"""Progress views (SPEC 14, TASK-17): one route with every series the progress screen charts.

`GET /api/children/{child_id}/progress?start&end&group&tz` answers `ChildProgress`
(app.reports.progress), which the SLP summary PDF (TASK-18) also builds from, server side.
Household-scoped through `ChildDep` like every child route.
"""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import ChildDep, ReferenceDep
from app.db import ClockDep, DbDep
from app.engine.trends import Group
from app.messages import Problem
from app.reports.progress import (
    MAX_DAYS,
    ChildProgress,
    ProgressRange,
    RangeError,
    UnknownTimeZone,
    child_progress,
    resolve_range,
)

router = APIRouter(tags=["progress"])


@router.get(
    "/children/{child_id}/progress",
    operation_id="getChildProgress",
    responses={422: {"description": "Start after end, a range too long, or an unknown time zone"}},
)
def get_child_progress(
    child: ChildDep,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    start: date | None = None,
    end: date | None = None,
    group: Group = "week",
    tz: Annotated[str, Query(max_length=64)] = "UTC",
) -> ChildProgress:
    """Accuracy per target and level, error types, practice volume and the intelligibility
    trend over whole days `start` to `end` in time zone `tz` (default: the 12 weeks up to
    today, weekly, UTC), worked out from the attempts and ratings on every read."""
    rng = range_or_problem(clock.now(), start=start, end=end, group=group, tz=tz)
    return child_progress(db, ref, child, rng)


def range_or_problem(
    now: datetime, *, start: date | None, end: date | None, group: Group, tz: str
) -> ProgressRange:
    """`resolve_range`, with its errors as the 422s the progress and SLP summary routes share."""
    try:
        return resolve_range(now, start=start, end=end, group=group, tz=tz)
    except UnknownTimeZone:
        raise Problem(422, "unknown_timezone", f"unknown time zone {tz!r}", tz=tz) from None
    except RangeError:
        raise Problem(
            422,
            "progress_range_invalid",
            f"the start must not be after the end, and the range at most {MAX_DAYS} days",
            max_days=MAX_DAYS,
        ) from None
