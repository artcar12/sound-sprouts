"""Auto-assist agreement (SPEC 15, TASK-20).

`GET /api/children/{child_id}/auto-assist/agreement?start&end&tz` answers how often the stored
auto suggestions agree with the parent's scores for one child: the number of pairs, percent
agreement and Cohen's kappa over correct / close / not yet (null below `MIN_PAIRS`), the 3x3
counts, and the newest suggestions beside the parent's score. Household-scoped through
`ChildDep`; parent mode only, nothing here is part of any kid-mode payload.
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from app.api.deps import ChildDep, ReferenceDep
from app.auto_assist import MIN_PAIRS, RECENT, AgreementPair, stored_pairs, word_text
from app.db import DbDep
from app.engine.agreement import agreement
from app.engine.inputs import AttemptResult
from app.messages import Problem
from app.reports.progress import UnknownTimeZone, time_zone

router = APIRouter(tags=["auto-assist"])


class AutoAssistAgreement(BaseModel):
    child_id: int
    enabled: bool  # the child's opt-in
    provider: str  # AUTO_ASSIST_PROVIDER in use
    ready: bool  # false with the `none` provider: nothing is assessed
    start: date | None
    end: date | None
    tz: str
    min_pairs: int
    n: int  # parent-scored attempts with a stored suggestion in the range
    agreed: int
    percent_agreement: float | None  # 0..1, null below min_pairs
    kappa: float | None  # null below min_pairs, or when it is undefined (one result throughout)
    counts: dict[AttemptResult, dict[AttemptResult, int]]  # counts[parent][suggested]
    recent: list[AgreementPair]  # newest first, at most 20


@router.get(
    "/children/{child_id}/auto-assist/agreement",
    operation_id="getAutoAssistAgreement",
    responses={422: {"description": "Start after end, or an unknown time zone"}},
)
def get_auto_assist_agreement(
    child: ChildDep,
    db: DbDep,
    ref: ReferenceDep,
    request: Request,
    start: date | None = None,
    end: date | None = None,
    tz: Annotated[str, Query(max_length=64)] = "UTC",
) -> AutoAssistAgreement:
    """Agreement over whole days `start` to `end` in `tz`; either bound left out is open."""
    try:
        zone = time_zone(tz)
    except UnknownTimeZone:
        raise Problem(422, "unknown_timezone", f"unknown time zone {tz!r}", tz=tz) from None
    if start is not None and end is not None and start > end:
        raise Problem(422, "agreement_range_invalid", "the start must not be after the end")
    lo = datetime.combine(start, time(), zone).astimezone(UTC) if start else None
    hi = datetime.combine(end + timedelta(days=1), time(), zone).astimezone(UTC) if end else None
    rows = stored_pairs(db, child, lo, hi)
    stats = agreement((a.result, a.auto_suggestion["result"]) for a in rows)  # type: ignore[index, misc]
    enough = stats.n >= MIN_PAIRS
    assessor = request.app.state.assessor
    assert child.id is not None
    return AutoAssistAgreement(
        child_id=child.id,
        enabled=child.auto_assist,
        provider=assessor.name,
        ready=assessor.ready,
        start=start,
        end=end,
        tz=tz,
        min_pairs=MIN_PAIRS,
        n=stats.n,
        agreed=stats.agreed,
        percent_agreement=stats.percent if enough else None,
        kappa=stats.kappa if enough else None,
        counts=stats.counts,
        recent=[
            AgreementPair(
                attempt_id=a.id,  # type: ignore[arg-type]
                session_id=a.session_id,
                created_at=a.created_at,
                word_id=a.word_id,
                word=word_text(db, ref, child.household_id, a.word_id),
                level=a.level,
                parent_result=a.result,  # type: ignore[arg-type]
                suggested_result=a.auto_suggestion["result"],  # type: ignore[index]
                score=a.auto_suggestion["score"],  # type: ignore[index]
            )
            for a in rows[:RECENT]
        ],
    )
