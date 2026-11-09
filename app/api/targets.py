"""Targets: list, read, manual level/status override (SPEC 11), level history."""

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel
from sqlmodel import select

from app.api.deps import ChildDep, ReferenceDep, TargetDep
from app.api.schemas import TargetOut, target_out
from app.children import (
    LEVEL_ORDER,
    child_targets,
    supported_levels,
    target_spec,
    target_words,
    unrunnable_level_reason,
)
from app.db import ClockDep, DbDep
from app.engine.inputs import TargetStatus
from app.household_data import recorded_models
from app.messages import Problem
from app.models import LevelChange
from app.models.types import LevelChangeReason
from app.progress import close_open_suggestions, target_progress
from app.reference.models import Level

router = APIRouter(tags=["targets"])


class TargetPatch(BaseModel):
    level: Level | None = None
    status: TargetStatus | None = None


class LevelChangeOut(BaseModel):
    id: int
    target_id: int
    from_level: Level
    to_level: Level
    from_status: TargetStatus | None
    to_status: TargetStatus | None
    reason: LevelChangeReason
    at: datetime


@router.get("/children/{child_id}/targets", operation_id="listTargets")
def list_targets(
    child: ChildDep,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    status: TargetStatus | None = None,
) -> list[TargetOut]:
    rows = child_targets(db, child.id or 0, status=status)
    words = target_words(db, [t.id for t in rows if t.id is not None])
    approach = ref.approaches.get(child.approach_id)
    models = recorded_models(db, child.household_id)
    progress = target_progress(db, ref, child, clock.now().date())
    return [
        target_out(
            ref,
            t,
            words[t.id or 0],
            approach=approach,
            models=models,
            progress=progress.get(t.id or 0),
        )
        for t in rows
    ]


@router.get("/targets/{target_id}", operation_id="getTarget")
def get_target(ctx: TargetDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> TargetOut:
    tid = ctx.target.id or 0
    return target_out(
        ref,
        ctx.target,
        target_words(db, [tid])[tid],
        approach=ref.approaches.get(ctx.child.approach_id),
        models=recorded_models(db, ctx.child.household_id),
        progress=target_progress(db, ref, ctx.child, clock.now().date()).get(tid),
    )


@router.patch(
    "/targets/{target_id}",
    operation_id="updateTarget",
    responses={
        422: {
            "description": "Level not supported by the child's approach, or it needs a "
            "recorded sound model first"
        }
    },
)
def update_target(
    ctx: TargetDep, body: TargetPatch, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> TargetOut:
    """Manual override: any level an activity in the child's approach supports, any status;
    reactivating needs a kind and level the approach can practise (SPEC 7, 11). Isolation and
    syllable also need a recorded model of the target's sound (SPEC 9.2): refused with what to
    record otherwise. Logged as a LevelChange with reason `manual`, which closes the target's
    open suggestions as stale and resets its scheduler state (SPEC 11)."""
    target, child = ctx.target, ctx.child
    assert target.id is not None
    new_level = body.level or target.level
    new_status = body.status or target.status
    approach = ref.approaches.get(child.approach_id)
    allowed = supported_levels(approach) if approach else frozenset()
    reactivating = new_status == "active" and target.status != "active"
    if reactivating and (approach is None or target.kind not in approach.target_kinds):
        raise Problem(
            422,
            "reactivate_kind",
            f"approach {child.approach_id!r} doesn't practise {target.kind!r} targets, "
            "so this target can't be made active",
            approach=child.approach_id,
            kind=target.kind,
        )
    level_changes = body.level is not None and body.level != target.level
    if (level_changes or reactivating) and new_level not in allowed:
        raise Problem(
            422,
            "level_not_in_approach",
            f"no activity in approach {child.approach_id!r} supports level "
            f"{new_level!r}; supported: {', '.join(sorted(allowed)) or 'none'}",
            approach=child.approach_id,
            level=new_level,
            levels=[lv for lv in LEVEL_ORDER if lv in allowed],
        )
    models = recorded_models(db, child.household_id)
    if (level_changes or reactivating) and approach is not None:
        spec = target_spec(target, []).model_copy(update={"level": new_level})
        if reason := unrunnable_level_reason(ref, approach, spec, new_level, models):
            raise Problem.of(422, reason)
    if new_level != target.level or new_status != target.status:
        db.add(
            LevelChange(
                target_id=target.id,
                from_level=target.level,
                to_level=new_level,
                from_status=target.status if new_status != target.status else None,
                to_status=new_status if new_status != target.status else None,
                reason="manual",
                at=clock.now(),
            )
        )
        target.level = new_level
        target.status = new_status
        # The history starts again here, so the scheduler's own record of the target does too:
        # under Cycles the next turn's probe is a fresh baseline (SPEC 11, TASK-40).
        target.scheduler_state = {}
        db.add(target)
        close_open_suggestions(db, [target.id], clock.now())
        db.commit()
        db.refresh(target)
    return target_out(
        ref,
        target,
        target_words(db, [target.id])[target.id],
        approach=approach,
        models=models,
        progress=target_progress(db, ref, child, clock.now().date()).get(target.id),
    )


@router.get("/targets/{target_id}/level-changes", operation_id="listLevelChanges")
def list_level_changes(ctx: TargetDep, db: DbDep) -> list[LevelChangeOut]:
    rows = db.exec(
        select(LevelChange)
        .where(LevelChange.target_id == ctx.target.id)
        .order_by(LevelChange.at, LevelChange.id)  # type: ignore[arg-type]
    )
    return [LevelChangeOut.model_validate(r, from_attributes=True) for r in rows]
