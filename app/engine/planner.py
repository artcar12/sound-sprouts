"""Stage 1 session planner (SPEC.md section 10). Not a Scheduler: it makes no level decisions.

`plan_session` walks the approach's `session_template`, skips activities that are not built
yet (listening in the minimal_pairs and cycles templates), and gives each active target an
entry per remaining activity at the target's current level. The child's attempt goal is split
evenly over the entries; the session's caps are the top of the child's attempt-goal and
session-minutes ranges (the session ends at whichever comes first, SPEC 10).

A target is left out (with a reason) when the approach doesn't take its kind, or when an
activity can't run at its level (minimal pairs above word level, say-it isolation without a
recorded model). The Stage 2 schedulers (TASK-12) replace this with `Scheduler.plan_session`.

A plan with no activities (no active targets, or every one skipped) is valid: `activities` is
empty and `skipped` says why for each target; with no active targets at all it holds an entry
with `target_id=None` and reason "no active targets". The caller (TASK-4) should refuse to start
such a session and show the reasons.

`build_rounds` turns a plan into rounds for the session endpoint (TASK-4).
"""

import random
from collections.abc import Mapping, Sequence
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.engine.activities import RoundContext, get_activity
from app.engine.activities.registry import NOT_YET_IMPLEMENTED
from app.engine.inputs import ChildProfile, RecentAttempt, RecordedModel, TargetSpec
from app.engine.wordbank import WordBank
from app.messages import Said, say
from app.reference.models import Approach, Level


class PlannedActivity(BaseModel):
    model_config = ConfigDict(frozen=True)

    activity_id: str
    target_id: str
    level: Level
    item_count: int


class SkippedEntry(BaseModel):
    model_config = ConfigDict(frozen=True)

    activity_id: str
    target_id: str | None
    reason: str  # English, for logs and old clients
    code: str  # the dictionary renders `server.<code>` with `params` (SPEC 3.1)
    params: dict[str, Any] = Field(default_factory=dict)


def _skip(activity_id: str, target_id: str | None, said: Said) -> SkippedEntry:
    assert said.code is not None
    return SkippedEntry(
        activity_id=activity_id,
        target_id=target_id,
        reason=said.text,
        code=said.code,
        params=said.params,
    )


class SessionPlan(BaseModel):
    approach_id: str
    attempt_goal: int
    time_limit_minutes: int
    activities: tuple[PlannedActivity, ...]
    skipped: tuple[SkippedEntry, ...] = ()


def _context(
    target: TargetSpec,
    child: ChildProfile,
    bank: WordBank,
    *,
    item_count: int = 1,
    recent: Sequence[RecentAttempt] = (),
    recorded_models: Sequence[RecordedModel] = (),
    rng: random.Random | None = None,
) -> RoundContext:
    words = tuple(w for wid in target.word_ids if (w := bank.get(wid)) is not None)
    pairs = tuple(p for pid in target.pair_set_ids if (p := bank.pair(pid)) is not None)
    return RoundContext(
        target=target,
        level=target.level,
        words=words,
        pair_sets=pairs,
        settings=child.settings,
        interests=child.interests,
        recent_attempts=tuple(recent),
        bank=bank,
        item_count=item_count,
        recorded_models=tuple(recorded_models),
        rng=rng or random.Random(),
    )


def plan_session(
    child: ChildProfile,
    approach: Approach,
    targets: Sequence[TargetSpec],
    bank: WordBank,
    recorded_models: Sequence[RecordedModel] = (),
) -> SessionPlan:
    skipped: list[SkippedEntry] = []
    template: list[str] = []
    for activity_id in approach.session_template:
        if get_activity(activity_id) is None:
            said = (
                say("activity_not_built", "not implemented yet (Stage 2)", activity=activity_id)
                if activity_id in NOT_YET_IMPLEMENTED
                else say("activity_unknown", "not registered", activity=activity_id)
            )
            skipped.append(_skip(activity_id, None, said))
        else:
            template.append(activity_id)

    pairs: list[tuple[str, TargetSpec]] = []
    for target in targets:
        if target.status != "active":
            continue
        if target.kind not in approach.target_kinds:
            said = say(
                "approach_skips_kind",
                f"approach {approach.id!r} doesn't take {target.kind!r} targets",
                approach=approach.id,
                kind=target.kind,
            )
            skipped.append(_skip("*", target.id, said))
            continue
        for activity_id in template:
            builder = get_activity(activity_id)
            assert builder is not None
            ctx = _context(target, child, bank, recorded_models=recorded_models)
            if reason := builder.why_not(ctx):
                skipped.append(_skip(activity_id, target.id, reason))
                continue
            pairs.append((activity_id, target))

    if not any(t.status == "active" for t in targets):
        skipped.append(_skip("*", None, say("no_active_targets", "no active targets")))

    attempt_goal = child.settings.attempt_goal[1]
    planned: list[PlannedActivity] = []
    if pairs:
        base, extra = divmod(attempt_goal, len(pairs))
        for i, (activity_id, target) in enumerate(pairs):
            count = base + (1 if i < extra else 0)
            if not count:
                said = say(
                    "attempt_goal_used",
                    f"attempt goal {attempt_goal} is used up by earlier entries",
                    goal=attempt_goal,
                )
                skipped.append(_skip(activity_id, target.id, said))
            else:
                planned.append(
                    PlannedActivity(
                        activity_id=activity_id,
                        target_id=target.id,
                        level=target.level,
                        item_count=count,
                    )
                )
    return SessionPlan(
        approach_id=approach.id,
        attempt_goal=attempt_goal,
        time_limit_minutes=child.settings.session_minutes[1],
        activities=tuple(planned),
        skipped=tuple(skipped),
    )


def build_rounds(
    plan: SessionPlan,
    child: ChildProfile,
    targets: Mapping[str, TargetSpec],
    bank: WordBank,
    recent: Sequence[RecentAttempt] = (),
    recorded_models: Sequence[RecordedModel] = (),
    rng: random.Random | None = None,
) -> list[BaseModel]:
    """One round per planned activity, in plan order."""
    rng = rng or random.Random()
    rounds: list[BaseModel] = []
    for entry in plan.activities:
        builder = get_activity(entry.activity_id)
        assert builder is not None
        ctx = _context(
            targets[entry.target_id],
            child,
            bank,
            item_count=entry.item_count,
            recent=recent,
            recorded_models=recorded_models,
            rng=rng,
        )
        rounds.append(builder.build(ctx))
    return rounds
