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
"Since" is decided on server facts only: attempts in sessions the server started at or after
the change (`PracticeSession.started_at` against `LevelChange.at`, both server clock), never
`Attempt.created_at`, which is the device's clock (TASK-40). Attempts that reach a session
started before the change, late or during it, belong to the old level.

Storing a scheduler suggestion follows SPEC 11 (TASK-13), per target: one the same as an open
suggestion (kind, from level, to level, to status) is not stored again; one the parent dismissed
since the target's last `LevelChange` (same kind and move, and for `resolved` the same cycle) is
not raised again; otherwise it is stored and closes the target's other open suggestions as
`stale`, so a target has at most one open. Any `LevelChange` closes the target's open
suggestions too (`close_open_suggestions`, called by every place that logs one). Each stored
suggestion carries the id of the session whose end raised it (`detail.session_id`), so a
session's summary lists the suggestions its end raised, the same on every call.

`store_mention` stores a confusion analysis run's `mention_to_slp` as a suggestion with no
target (SPEC 12).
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
from app.messages import Said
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
    session_scored: frozenset[str] | None = None,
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
        session_scored=session_scored,
    )


def last_level_change(db: Session, target_id: int | None) -> datetime | None:
    """When the target's newest LevelChange (any reason) happened, or None."""
    since = db.exec(
        select(func.max(LevelChange.at)).where(LevelChange.target_id == target_id)
    ).one()
    if since is None:
        return None
    if isinstance(since, str):  # func.max bypasses the column type on SQLite
        since = datetime.fromisoformat(since)
    if since.tzinfo is None:  # stored as naive UTC
        since = since.replace(tzinfo=UTC)
    return since


def attempt_history(db: Session, targets: Sequence[Target]) -> list[RecentAttempt]:
    """Each target's scored attempts since its last LevelChange, newest first (by arrival).
    "Since" means in a session started at or after the change: both times are the server's."""
    out: list[RecentAttempt] = []
    for t in targets:
        since = last_level_change(db, t.id)
        q = select(Attempt).where(
            Attempt.target_id == t.id,
            Attempt.result.is_not(None),  # type: ignore[union-attr]
        )
        if since is not None:
            q = q.join(
                PracticeSession,
                PracticeSession.id == Attempt.session_id,  # type: ignore[arg-type]
            ).where(PracticeSession.started_at >= since)  # type: ignore[operator]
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


MOVE_KEYS = ("from_level", "to_level", "to_status")


def _same(row: Suggestion, kind: str, target_id: int, detail: dict[str, Any]) -> bool:
    return (
        row.kind == kind
        and row.target_id == target_id
        and all(row.detail.get(k) == detail.get(k) for k in MOVE_KEYS)
    )


def close_open_suggestions(
    db: Session, target_ids: Sequence[int], now: datetime, *, keep: int | None = None
) -> None:
    """Close these targets' open suggestions as `stale` (uncommitted): their target changed
    (any LevelChange), or a newer suggestion replaced them (SPEC 11). `keep` is left open."""
    if not target_ids:
        return
    rows = db.exec(
        select(Suggestion).where(
            Suggestion.target_id.in_(list(target_ids)),  # type: ignore[union-attr]
            Suggestion.status == "open",
        )
    )
    for row in rows:
        if row.id != keep:
            row.status = "stale"
            row.resolved_at = now
            db.add(row)


def _dismissed_since_change(db: Session, target_id: int, kind: str, detail: dict[str, Any]) -> bool:
    """Did the parent dismiss this same suggestion after the target's last LevelChange?"""
    q = select(Suggestion).where(
        Suggestion.target_id == target_id,
        Suggestion.kind == kind,
        Suggestion.status == "dismissed",
    )
    since = last_level_change(db, target_id)
    if since is not None:
        q = q.where(Suggestion.resolved_at > since)  # type: ignore[operator]
    keys = (*MOVE_KEYS, "cycle") if kind == "resolved" else MOVE_KEYS
    return any(all(r.detail.get(k) == detail.get(k) for k in keys) for r in db.exec(q))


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
        detail = {"from_level": None, "to_level": None} | s.detail | {"session_id": session_id}
        if any(_same(r, s.kind, target_id, detail) for r in open_rows):
            continue
        if _dismissed_since_change(db, target_id, s.kind, detail):
            continue
        # Newest judgement wins: the target's older open suggestions are stale now.
        for old in [r for r in open_rows if r.target_id == target_id]:
            old.status = "stale"
            old.resolved_at = now
            db.add(old)
            open_rows.remove(old)
        row = Suggestion(
            child_id=child.id,
            target_id=target_id,
            kind=s.kind,  # type: ignore[arg-type]
            detail=detail,
            status="open",
            created_at=now,
        )
        db.add(row)
        open_rows.append(row)
        added.append(row)
    return added


def store_mention(
    db: Session,
    child_id: int,
    analysis_id: int,
    said: Said,
    words: Sequence[str],
    now: datetime,
) -> Suggestion | None:
    """Store a confusion analysis run's `mention_to_slp` as a suggestion with no target
    (SPEC 12), uncommitted. Not stored while an open one has the same text, nor when the newest
    resolved one already named every inconsistent word of this run."""
    rows = list(
        db.exec(
            select(Suggestion)
            .where(Suggestion.child_id == child_id, Suggestion.kind == "mention_to_slp")
            .order_by(Suggestion.id.desc())  # type: ignore[union-attr]
        )
    )
    if any(r.status == "open" and r.detail.get("text") == said.text for r in rows):
        return None
    resolved = [r for r in rows if r.status in ("approved", "dismissed")]
    newest = max(resolved, key=lambda r: (r.resolved_at or r.created_at, r.id or 0), default=None)
    if newest is not None and set(words) <= set(newest.detail.get("words") or []):
        return None
    row = Suggestion(
        child_id=child_id,
        target_id=None,
        kind="mention_to_slp",
        detail={
            "from_level": None,
            "to_level": None,
            "analysis_id": analysis_id,
            "code": said.code,
            "params": said.params,
            "text": said.text,
            "words": sorted(set(words)),
        },
        status="open",
        created_at=now,
    )
    db.add(row)
    return row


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
    scored = db.exec(
        select(Attempt.target_id)
        .where(
            Attempt.session_id == session.id,
            Attempt.result.is_not(None),  # type: ignore[union-attr]
        )
        .distinct()
    )
    state = practice_state(
        db,
        ref,
        child,
        approach,
        now.date(),
        rows=rows,
        session_id=session.id,
        session_scored=frozenset(str(t) for t in scored if t is not None),
    )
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
