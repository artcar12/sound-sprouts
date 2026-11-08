"""Running the child's scheduler against the database (SPEC.md sections 10 and 11).

The engine's schedulers never touch the database; this module maps rows onto their inputs and
writes their results back:

- `plan_for_child` plans a session start through the approach's scheduler and stores the new
  `Child.scheduler_state` (Cycles' rotation) on the child, uncommitted.
- `evaluate_session` runs the scheduler's `evaluate` for a session that just closed (both end
  paths, SPEC 10) and stores its suggestions as `Suggestion` rows, never applying them.
- `target_progress` gives each active target's card its line ("needs N more tries", whose
  turn it is).

Attempt history: for each active target, its scored attempts made since its last `LevelChange`
(a level or status override, an approach change), newest first, at most `HISTORY` of them.
So a window or a probe starts again after a level change, even back to a level held before.

Suggestions are deduplicated: an open suggestion of the same kind for the same target, from the
same level to the same place, is not stored again. Each stored suggestion carries the id of the
session whose end raised it (`detail.session_id`), so a session's summary lists the suggestions
its end raised, the same on every call.
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import func
from sqlmodel import Session, select

from app.children import child_profile, child_targets, runnable_levels, target_spec, target_words
from app.engine.inputs import RecentAttempt
from app.engine.planner import SessionPlan
from app.engine.schedulers import (
    ChildPracticeState,
    Evaluation,
    Scheduler,
    TargetProgress,
    TargetState,
    get_scheduler,
)
from app.household_data import build_bank, recorded_models
from app.models import Attempt, Child, LevelChange, PracticeSession, Suggestion, Target
from app.reference import Reference
from app.reference.models import Approach

HISTORY = 500  # scored attempts per target a scheduler sees (a window or probe is far smaller)


def scheduler_for(approach: Approach) -> tuple[Scheduler, Any]:
    scheduler = get_scheduler(approach.scheduler.id)
    if scheduler is None:  # the reference loader refuses unknown ids, so only a code bug lands here
        raise LookupError(f"no scheduler {approach.scheduler.id!r}")
    return scheduler, scheduler.config(approach)


def practice_state(
    db: Session,
    ref: Reference,
    child: Child,
    approach: Approach,
    today: date,
    *,
    rows: Sequence[Target] | None = None,
    with_bank: bool = False,
    session_id: int | None = None,
) -> ChildPracticeState:
    assert child.id is not None
    if rows is None:
        rows = child_targets(db, child.id, status="active")
    words = target_words(db, [t.id for t in rows if t.id is not None])
    models = recorded_models(db, child.household_id)
    targets = []
    for t in rows:
        spec = target_spec(t, words[t.id or 0])
        targets.append(
            TargetState(
                spec=spec,
                state=dict(t.scheduler_state or {}),
                runnable=runnable_levels(ref, approach, spec, models),
            )
        )
    return ChildPracticeState(
        child=child_profile(child, today),
        approach=approach,
        targets=tuple(targets),
        child_state=dict(child.scheduler_state or {}),
        bank=build_bank(db, ref, child.household_id) if with_bank else None,
        recorded_models=tuple(models),
        session_id=session_id,
    )


def attempt_history(db: Session, targets: Sequence[Target]) -> list[RecentAttempt]:
    """Each target's scored attempts since its last LevelChange, newest first (by arrival)."""
    out: list[RecentAttempt] = []
    for t in targets:
        since = db.exec(select(func.max(LevelChange.at)).where(LevelChange.target_id == t.id)).one()
        q = select(Attempt).where(
            Attempt.target_id == t.id,
            Attempt.result.is_not(None),  # type: ignore[union-attr]
        )
        if since is not None:
            if isinstance(since, str):  # func.max bypasses the column type on SQLite
                since = datetime.fromisoformat(since)
            if since.tzinfo is None:  # stored as naive UTC
                since = since.replace(tzinfo=UTC)
            q = q.where(Attempt.created_at >= since)  # type: ignore[operator]
        rows = db.exec(q.order_by(Attempt.id.desc()).limit(HISTORY))  # type: ignore[union-attr]
        out.extend(
            RecentAttempt(
                target_id=str(a.target_id),
                word_id=a.word_id,
                activity_id=a.activity_id,
                level=a.level,
                result=a.result,
                session_id=a.session_id,
            )
            for a in rows
        )
    return out


def plan_for_child(
    db: Session, ref: Reference, child: Child, approach: Approach, today: date
) -> tuple[SessionPlan, ChildPracticeState]:
    """Plan through the scheduler; the child's new scheduler state is added, not committed."""
    scheduler, cfg = scheduler_for(approach)
    state = practice_state(db, ref, child, approach, today, with_bank=True)
    result = scheduler.plan_session(state, cfg)
    if result.plan.activities and result.child_state is not None:
        child.scheduler_state = result.child_state
        db.add(child)
    return result.plan, state


def _same(row: Suggestion, kind: str, target_id: int, detail: dict[str, Any]) -> bool:
    keys = ("from_level", "to_level", "to_status")
    return (
        row.kind == kind
        and row.target_id == target_id
        and all(row.detail.get(k) == detail.get(k) for k in keys)
    )


def store_evaluation(
    db: Session,
    child: Child,
    targets: Sequence[Target],
    evaluation: Evaluation,
    session_id: int | None,
    now: datetime,
) -> list[Suggestion]:
    """Write the scheduler's state and new suggestions (uncommitted). Returns the new rows."""
    assert child.id is not None
    if evaluation.child_state is not None:
        child.scheduler_state = evaluation.child_state
        db.add(child)
    by_id = {str(t.id): t for t in targets}
    for tid, st in evaluation.target_states.items():
        if (row := by_id.get(tid)) is not None:
            row.scheduler_state = st
            db.add(row)
    open_rows = list(
        db.exec(
            select(Suggestion).where(Suggestion.child_id == child.id, Suggestion.status == "open")
        )
    )
    added: list[Suggestion] = []
    for s in evaluation.suggestions:
        target_id = int(s.target_id)
        if any(_same(r, s.kind, target_id, s.detail) for r in open_rows):
            continue
        row = Suggestion(
            child_id=child.id,
            target_id=target_id,
            kind=s.kind,  # type: ignore[arg-type]
            detail=s.detail | {"session_id": session_id},
            status="open",
            created_at=now,
        )
        db.add(row)
        open_rows.append(row)
        added.append(row)
    return added


def evaluate_session(db: Session, ref: Reference, session: PracticeSession, now: datetime) -> None:
    """Run the child's scheduler for a session that has just closed (uncommitted)."""
    child = db.get(Child, session.child_id)
    if child is None or child.id is None:
        return
    approach = ref.approaches.get(child.approach_id)
    if approach is None:  # the approach left the reference data: nothing to evaluate with
        return
    scheduler, cfg = scheduler_for(approach)
    rows = child_targets(db, child.id, status="active")
    state = practice_state(db, ref, child, approach, now.date(), rows=rows, session_id=session.id)
    evaluation = scheduler.evaluate(state, attempt_history(db, rows), cfg)
    store_evaluation(db, child, rows, evaluation, session.id, now)


def target_progress(
    db: Session, ref: Reference, child: Child, today: date
) -> dict[int, TargetProgress]:
    """Each active target's progress line, by target id."""
    assert child.id is not None
    approach = ref.approaches.get(child.approach_id)
    if approach is None:
        return {}
    scheduler, cfg = scheduler_for(approach)
    rows = child_targets(db, child.id, status="active")
    state = practice_state(db, ref, child, approach, today, rows=rows)
    progress = scheduler.progress(state, attempt_history(db, rows), cfg)
    return {int(tid): p for tid, p in progress.items()}


def session_suggestions(db: Session, session: PracticeSession) -> list[Suggestion]:
    """The suggestions this session's end raised, oldest first."""
    rows = db.exec(
        select(Suggestion)
        .where(
            Suggestion.child_id == session.child_id,
            func.json_extract(Suggestion.detail, "$.session_id") == session.id,
        )
        .order_by(Suggestion.id)  # type: ignore[arg-type]
    )
    return list(rows)
