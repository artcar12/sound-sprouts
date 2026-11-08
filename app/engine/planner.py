"""Session placement (SPEC.md sections 9.3, 10 and 11), shared by every scheduler.

A scheduler (`app.engine.schedulers`) decides which targets a session practises; this module
places them. It makes no level or rotation decisions. The accuracy scheduler passes every
active target; Cycles passes only the target whose turn it is.

`plan_session` walks the approach's `session_template`, skips activities that are not built,
and gives each active target an entry per remaining activity at the target's current level,
target by target (so cycles' [listening, say_it, listening] bombards before and after each
target's practice). The child's attempt goal is split evenly over the scored entries; the
session's caps are the top of the child's attempt-goal and session-minutes ranges (the session
ends at whichever comes first, SPEC 10).

Listening (SPEC 9.3) has its own item count: each listening slot of the template gets the
child's `listening_items` words, shared evenly by the targets in it (the remainder to the first
targets, at least one word each).
Its exposures are not attempts, so it never takes a share of the attempt goal. A target gets
listening only when one of its scored entries is planned, so a session is never only listening.

A target is left out (with a reason) when the approach doesn't take its kind, or when an
activity can't run at its level (minimal pairs above word level, say-it isolation without a
recorded model).

A plan with no activities (no active targets, or every one skipped) is valid: `activities` is
empty and `skipped` says why for each target; with no active targets at all it holds an entry
with `target_id=None` and reason "no active targets". The session endpoint refuses to start
such a session and shows the reasons.

`build_rounds` turns a plan into rounds for the session endpoint.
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


def _scored(activity_id: str) -> bool:
    builder = get_activity(activity_id)
    return builder is not None and builder.scored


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

    pairs: list[tuple[str, TargetSpec]] = []  # (activity, target), target by target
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
    counts: dict[int, int] = {}  # index in `pairs` -> item count
    scored = [i for i, (a, _) in enumerate(pairs) if _scored(a)]
    if scored:
        base, extra = divmod(attempt_goal, len(scored))
        for n, i in enumerate(scored):
            activity_id, target = pairs[i]
            count = base + (1 if n < extra else 0)
            if not count:
                said = say(
                    "attempt_goal_used",
                    f"attempt goal {attempt_goal} is used up by earlier entries",
                    goal=attempt_goal,
                )
                skipped.append(_skip(activity_id, target.id, said))
            else:
                counts[i] = count
    practised = {pairs[i][1].id for i in counts}
    listening = [i for i, (a, t) in enumerate(pairs) if not _scored(a) and t.id in practised]
    # Every slot has the same targets in the same order, so ranking them once shares each slot's
    # words evenly with the remainder to the first targets (as the attempt goal's split does).
    rank = {tid: n for n, tid in enumerate(dict.fromkeys(pairs[i][1].id for i in listening))}
    if rank:
        base, extra = divmod(child.settings.listening_items, len(rank))
        for i in listening:
            counts[i] = max(1, base + (1 if rank[pairs[i][1].id] < extra else 0))
    planned = [
        PlannedActivity(
            activity_id=pairs[i][0],
            target_id=pairs[i][1].id,
            level=pairs[i][1].level,
            item_count=counts[i],
        )
        for i in sorted(counts)
    ]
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
    """One round per planned activity, in plan order.

    Listening exposures are not recent use: hearing a word doesn't push it back in the word
    rotation, so the bombardment and the practice after it can share words."""
    rng = rng or random.Random()
    recent = [a for a in recent if a.result is not None]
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
