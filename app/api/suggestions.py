"""Suggestions: list, approve, dismiss (SPEC 11, 14; TASK-13).

Nothing a scheduler or the confusion analysis suggests is applied until the parent approves it.
Approving re-checks that the suggestion still applies (open; the target still active at
`from_level`; `to_level` runnable under the child's current approach), applies the move and
logs `LevelChange(reason = scheduler)`, which starts the target's history window again and
closes its other open suggestions as stale. A `mention_to_slp` has nothing to apply: approving
it records that the parent noted it. Dismissing records `resolved_at`. A suggestion that is no
longer open answers 409 to both, so a double tap or a second device can't apply it twice: the
status change is claimed with a conditional UPDATE (`status = 'open'`), so of two requests
racing past the open check only one changes the row and applies the move; the other answers
409 `suggestion_resolved` and writes nothing (TASK-40).
"""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter
from sqlalchemy import update
from sqlalchemy.orm.attributes import set_committed_value
from sqlmodel import Session, col, select

from app.api.deps import ChildDep, ReferenceDep, SuggestionDep
from app.api.schemas import SuggestionOut
from app.children import target_spec, unrunnable_level_reason
from app.db import ClockDep, DbDep
from app.household_data import recorded_models
from app.messages import Problem
from app.models import LevelChange, Suggestion, Target
from app.progress import close_open_suggestions

router = APIRouter(tags=["suggestions"])

RESOLVED_LIMIT = 200  # rows listed with include_resolved

CONFLICTS = {
    409: {
        "description": "Already resolved (suggestion_resolved), no longer applies "
        "(suggestion_stale), or its level can't run yet (needs_recording, "
        "level_not_in_approach, approach_gone)"
    }
}


def _out(row: Suggestion) -> SuggestionOut:
    return SuggestionOut.model_validate(row, from_attributes=True)


@router.get("/children/{child_id}/suggestions", operation_id="listSuggestions")
def list_suggestions(
    child: ChildDep, db: DbDep, include_resolved: bool = False
) -> list[SuggestionOut]:
    """The child's open suggestions, newest first; `include_resolved` adds the approved,
    dismissed and stale ones (the newest 200 in all)."""
    q = select(Suggestion).where(Suggestion.child_id == child.id)
    if not include_resolved:
        q = q.where(Suggestion.status == "open")
    q = q.order_by(col(Suggestion.created_at).desc(), col(Suggestion.id).desc())
    if include_resolved:
        q = q.limit(RESOLVED_LIMIT)
    return [_out(r) for r in db.exec(q)]


def _resolved(row: Suggestion) -> Problem:
    return Problem(
        409,
        "suggestion_resolved",
        f"this suggestion is already {row.status}",
        status=row.status,
    )


def _require_open(row: Suggestion) -> None:
    if row.status != "open":
        raise _resolved(row)


def _claim(db: Session, row: Suggestion, status: str, now: datetime) -> None:
    """Move the suggestion from open to `status` (uncommitted) only if it is still open in the
    database. When another request got there first, roll back and answer 409
    `suggestion_resolved` with the status it left."""
    claimed = db.exec(
        update(Suggestion)
        .where(
            Suggestion.id == row.id,  # type: ignore[arg-type]
            Suggestion.status == "open",  # type: ignore[arg-type]
        )
        .values(status=status, resolved_at=now)
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:
        db.rollback()
        db.refresh(row)
        raise _resolved(row)
    set_committed_value(row, "status", status)
    set_committed_value(row, "resolved_at", now)


@router.post(
    "/suggestions/{suggestion_id}/approve", operation_id="approveSuggestion", responses=CONFLICTS
)
def approve_suggestion(
    ctx: SuggestionDep, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> SuggestionOut:
    row, child = ctx.suggestion, ctx.child
    _require_open(row)
    now = clock.now()
    if row.kind != "mention_to_slp":
        target = db.get(Target, row.target_id) if row.target_id is not None else None
        if (
            target is None
            or target.status != "active"
            or target.level != row.detail.get("from_level")
        ):
            _claim(db, row, "stale", now)
            db.commit()
            raise Problem(
                409,
                "suggestion_stale",
                "this suggestion no longer applies: the target changed since it was made",
            )
        to_level = row.detail.get("to_level")
        to_status: Literal["mastered"] | None = (
            "mastered" if row.detail.get("to_status") == "mastered" else None
        )
        if to_level is None and to_status is None:  # pragma: no cover - schedulers never do this
            raise Problem(409, "suggestion_stale", "this suggestion has nothing to apply")
        if to_level is not None:
            approach = ref.approaches.get(child.approach_id)
            if approach is None:
                raise Problem(
                    409,
                    "approach_gone",
                    f"approach {child.approach_id!r} is no longer in the reference data",
                    approach=child.approach_id,
                )
            spec = target_spec(target, [])
            models = recorded_models(db, child.household_id)
            if reason := unrunnable_level_reason(ref, approach, spec, to_level, models):
                raise Problem.of(409, reason)
        assert target.id is not None
        _claim(db, row, "approved", now)
        new_level = to_level or target.level
        db.add(
            LevelChange(
                target_id=target.id,
                from_level=target.level,
                to_level=new_level,
                from_status=target.status if to_status else None,
                to_status=to_status,
                reason="scheduler",
                at=now,
            )
        )
        target.level = new_level
        if to_status:
            target.status = to_status
        target.scheduler_state = {}  # its history starts again (SPEC 11)
        db.add(target)
        close_open_suggestions(db, [target.id], now, keep=row.id)
    else:
        _claim(db, row, "approved", now)
    db.commit()
    db.refresh(row)
    return _out(row)


@router.post(
    "/suggestions/{suggestion_id}/dismiss", operation_id="dismissSuggestion", responses=CONFLICTS
)
def dismiss_suggestion(ctx: SuggestionDep, db: DbDep, clock: ClockDep) -> SuggestionOut:
    row = ctx.suggestion
    _require_open(row)
    _claim(db, row, "dismissed", clock.now())
    db.commit()
    db.refresh(row)
    return _out(row)
