"""Time-based scheduler (SPEC.md 11): Cycles.

The active targets the approach takes are practised one at a time, in turns of
`rotate_every_sessions` sessions, whatever the accuracy. After the last target a new cycle
starts with the first. Rotation is automatic (it is the method), so it is never a suggestion.

`Child.scheduler_state` holds the rotation (`CyclesState`): the order (target ids, oldest
first; new targets join at the end, targets no longer active drop out), whose turn it is, how
many sessions of the turn are done, the cycle number, a running turn number, and the id of the
session that ended the previous turn (attempts in later sessions belong to this turn).

- **Plan.** Only the turn's target is planned (the shared planner places its listening and
  say-it). A target that can't run (isolation with no recorded model, say) passes its turn to
  the next one that can, so the rotation never sticks; the skip still says why. If none can run,
  the plan is empty with every reason and the rotation stays put.
- **Counting.** A session counts toward the turn when it has a scored attempt on the turn's
  target. A session with none (opened and closed, or only listening) doesn't use up the turn.
- **Probe.** The first `probe_attempts` scored say-it attempts on the target in its turn,
  exposures ignored. It is judged once per turn, when it fills, and stored on the target. From
  the target's second turn on (its turn in a new cycle, after a cycle of practice) a probe at
  or above `resolved_threshold` suggests "looks resolved". The first turn's probe is a baseline.
"""

from collections.abc import Sequence
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field

from app.engine.inputs import RecentAttempt
from app.engine.planner import SessionPlan, plan_session
from app.engine.schedulers.registry import (
    ChildPracticeState,
    Evaluation,
    PlanResult,
    Scheduler,
    SuggestionDraft,
    TargetProgress,
    register_scheduler,
)
from app.engine.scoring import weighted_accuracy

Fraction = Annotated[float, Field(ge=0.0, le=1.0)]
PROBE_ACTIVITY = "say_it"


class TimeBasedConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    rotate_every_sessions: Annotated[int, Field(gt=0)] = 3
    probe_attempts: Annotated[int, Field(gt=0)] = 5
    resolved_threshold: Annotated[float, Field(gt=0.0, le=1.0)] = 0.8
    close_weight: Fraction = 0.5  # weight of a "close" result in the probe (SPEC 10)


class CyclesState(BaseModel):
    """`Child.scheduler_state` under Cycles. `{}` (a new child, or after an approach change)
    starts a fresh rotation at cycle 1."""

    model_config = ConfigDict(extra="ignore")

    cycle: int = 1
    order: list[str] = []
    turn: str | None = None
    sessions_in_turn: int = 0
    turn_number: int = 0  # increases with every turn, across cycles
    turn_after_session_id: int = 0  # the session that ended the previous turn

    def advance(self) -> None:
        """The next target's turn; a new cycle after the last."""
        if not self.order:
            self.turn = None
            return
        i = self.order.index(self.turn) if self.turn in self.order else len(self.order) - 1
        if i + 1 < len(self.order):
            self.turn = self.order[i + 1]
        else:
            self.cycle += 1
            self.turn = self.order[0]
        self.sessions_in_turn = 0
        self.turn_number += 1


class Probe(BaseModel):
    turn_number: int
    cycle: int
    accuracy: float


class CyclesTargetState(BaseModel):
    """`Target.scheduler_state` under Cycles."""

    model_config = ConfigDict(extra="ignore")

    turns_done: int = 0
    probe: Probe | None = None  # the newest probe


def rotation(state: ChildPracticeState) -> CyclesState:
    """The stored rotation brought up to date with the active targets."""
    old = CyclesState.model_validate(dict(state.child_state))
    ids = [t.spec.id for t in state.targets if t.spec.kind in state.approach.target_kinds]
    order = [i for i in old.order if i in ids] + [i for i in ids if i not in old.order]
    st = old.model_copy(update={"order": order})
    if not order:
        st.turn = None
    elif st.turn is None:
        st.turn = order[0]
        st.sessions_in_turn = 0
        st.turn_number = max(st.turn_number, 1)
    elif st.turn not in order:
        # The turn's target was archived, mastered or removed: the next one still active takes
        # over, or a new cycle starts. "Next" is read from the merged order (the old order with
        # newcomers at the end), so a target that joined in the same gap is not skipped.
        merged = old.order + [i for i in order if i not in old.order]
        later = merged[merged.index(st.turn) + 1 :] if st.turn in merged else []
        nxt = next((i for i in later if i in order), None)
        if nxt is None:
            st.cycle += 1
            nxt = order[0]
        st.turn = nxt
        st.sessions_in_turn = 0
        st.turn_number += 1
    return st


@register_scheduler
class TimeBasedScheduler(Scheduler):
    id = "time_based"
    Config = TimeBasedConfig

    def _plan_one(self, state: ChildPracticeState, target_id: str | None) -> SessionPlan:
        specs = [t.spec for t in state.targets if t.spec.id == target_id]
        return plan_session(
            state.child, state.approach, specs, state.word_bank, state.recorded_models
        )

    def plan_session(self, state: ChildPracticeState, cfg: TimeBasedConfig) -> PlanResult:
        st = rotation(state)
        # Targets of a kind the approach doesn't take are not in the rotation; say so once.
        others = [t.spec for t in state.targets if t.spec.kind not in state.approach.target_kinds]
        other_skips = (
            plan_session(state.child, state.approach, others, state.word_bank).skipped
            if others
            else ()
        )
        if not st.order:
            plan = plan_session(state.child, state.approach, [], state.word_bank)
            if others:
                plan = plan.model_copy(update={"skipped": other_skips})
            return PlanResult(plan=plan, child_state=st.model_dump())
        start = st.order.index(st.turn) if st.turn in st.order else 0
        skipped = list(other_skips)
        for k in range(len(st.order)):
            target_id = st.order[(start + k) % len(st.order)]
            plan = self._plan_one(state, target_id)
            if plan.activities:
                for _ in range(k):  # earlier targets couldn't run: they pass their turn
                    st.advance()
                return PlanResult(
                    plan=plan.model_copy(update={"skipped": (*skipped, *plan.skipped)}),
                    child_state=st.model_dump(),
                )
            skipped.extend(plan.skipped)
        empty = self._plan_one(state, None).model_copy(update={"skipped": tuple(skipped)})
        return PlanResult(plan=empty, child_state=st.model_dump())

    def evaluate(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: TimeBasedConfig
    ) -> Evaluation:
        st = rotation(state)
        turn = st.turn
        target = state.target(turn) if turn else None
        if target is None:
            return Evaluation(child_state=st.model_dump())
        ts = CyclesTargetState.model_validate(dict(target.state))
        target_states: dict[str, dict[str, Any]] = {}
        suggestions: list[SuggestionDraft] = []

        probe = [
            a.result
            for a in reversed(recent)  # oldest first
            if a.target_id == turn
            and a.activity_id == PROBE_ACTIVITY
            and a.result is not None
            and (a.session_id or 0) > st.turn_after_session_id
        ][: cfg.probe_attempts]
        fresh = ts.probe is None or ts.probe.turn_number != st.turn_number
        if fresh and len(probe) == cfg.probe_attempts:
            accuracy = weighted_accuracy(probe, cfg.close_weight)
            assert accuracy is not None
            ts.probe = Probe(
                turn_number=st.turn_number, cycle=st.cycle, accuracy=round(accuracy, 4)
            )
            target_states[turn] = ts.model_dump()
            if ts.turns_done >= 1 and accuracy >= cfg.resolved_threshold:
                suggestions.append(
                    SuggestionDraft(
                        kind="resolved",
                        target_id=turn,
                        detail={
                            "from_level": target.spec.level,
                            "to_level": None,
                            "to_status": "mastered",
                            "accuracy": round(accuracy, 4),
                            "attempts": len(probe),
                            "cycle": st.cycle,
                        },
                    )
                )

        if state.session_scored is not None:
            counted = turn in state.session_scored
        else:
            counted = any(
                a.target_id == turn
                and a.result is not None
                and (state.session_id is None or a.session_id == state.session_id)
                for a in recent
            )
        if counted:
            st.sessions_in_turn += 1
            if st.sessions_in_turn >= cfg.rotate_every_sessions:
                ts.turns_done += 1
                target_states[turn] = ts.model_dump()
                if state.session_id is not None:
                    st.turn_after_session_id = state.session_id
                st.advance()
        return Evaluation(
            suggestions=suggestions, child_state=st.model_dump(), target_states=target_states
        )

    def progress(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: TimeBasedConfig
    ) -> dict[str, TargetProgress]:
        st = rotation(state)
        return {
            t.spec.id: TargetProgress(in_turn=t.spec.id == st.turn, cycle=st.cycle)
            for t in state.targets
            if t.spec.id in st.order
        }
