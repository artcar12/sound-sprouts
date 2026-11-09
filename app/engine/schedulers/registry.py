"""The progression scheduler interface and registry (SPEC.md section 11).

A scheduler is chosen by the child's approach (`Approach.scheduler = {id, config}`, SPEC 5.3) and
does three things, all without touching the database (the app layer, `app/progress.py`, maps
rows onto these shapes and writes the results back):

- `plan_session` plans the next session. Placement (template order, listening slots and their
  word counts, the attempt goal over scored entries, targets that can't run left out with
  reasons) is the shared planner's job (`app.engine.planner.plan_session`); a scheduler only
  decides which targets go in. It may return a new `Child.scheduler_state` (Cycles' rotation).
- `evaluate` runs when a session ends (either end path, SPEC 10) and returns suggestions (level
  up, step back, looks resolved) plus any new child or per-target scheduler state. Suggestions
  are never applied here: the parent approves them (SPEC 11, TASK-13).
- `progress` says, per target, what the parent's target card shows ("needs N more tries",
  whose turn it is).

Configs are validated against the scheduler's `Config` when the reference data loads, so a bad
approach yaml stops startup rather than a session.
"""

from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, ClassVar, get_args

from pydantic import BaseModel, ConfigDict

from app.engine.inputs import ChildProfile, RecentAttempt, RecordedModel, TargetSpec
from app.engine.planner import SessionPlan
from app.engine.wordbank import WordBank
from app.reference.models import Approach, Level

LEVELS: tuple[Level, ...] = get_args(Level)  # isolation, syllable, word, phrase, sentence


@dataclass(frozen=True)
class TargetState:
    """One active target as a scheduler sees it."""

    spec: TargetSpec
    # Target.scheduler_state: the scheduler's own per-target JSON.
    state: Mapping[str, Any] = field(default_factory=dict)
    # Levels this target can run under the approach with the household's recordings (SPEC 9,
    # 9.2): the caller works them out, so no scheduler offers or makes a move to another level.
    runnable: frozenset[Level] = frozenset()


@dataclass(frozen=True)
class ChildPracticeState:
    child: ChildProfile
    approach: Approach
    targets: tuple[TargetState, ...]  # active targets, oldest first
    child_state: Mapping[str, Any]  # Child.scheduler_state
    bank: WordBank | None = None  # needed to plan, not to evaluate
    recorded_models: tuple[RecordedModel, ...] = ()
    session_id: int | None = None  # evaluate: the session that just ended
    # evaluate: targets with a scored attempt in that session, whatever the history cutoff
    # (SPEC 11 Cycles: such a session counts toward the turn). None falls back to `recent`.
    session_scored: frozenset[str] | None = None

    @property
    def word_bank(self) -> WordBank:
        if self.bank is None:
            raise ValueError("planning needs the household's word bank")
        return self.bank

    def target(self, target_id: str) -> TargetState | None:
        return next((t for t in self.targets if t.spec.id == target_id), None)


class SuggestionDraft(BaseModel):
    """A suggestion before it is stored as a `Suggestion` row (SPEC 6)."""

    model_config = ConfigDict(frozen=True)

    kind: str  # SuggestionKind: level_up, step_back, resolved
    target_id: str
    detail: dict[str, Any]


class PlanResult(BaseModel):
    plan: SessionPlan
    child_state: dict[str, Any] | None = None  # new Child.scheduler_state; None = unchanged


class Evaluation(BaseModel):
    suggestions: list[SuggestionDraft] = []
    child_state: dict[str, Any] | None = None  # None = unchanged
    target_states: dict[str, dict[str, Any]] = {}  # target id -> new Target.scheduler_state


class TargetProgress(BaseModel):
    """Where a target stands with its scheduler, for the parent's target card."""

    # Accuracy-based: scored tries at the current level still needed to fill the window (0 once
    # full), the window size and the weighted accuracy over what is in it (None with no tries).
    needs_more: int | None = None
    window_attempts: int | None = None
    accuracy: float | None = None
    # Time-based: whether it is this target's turn, and the rotation's cycle number.
    in_turn: bool | None = None
    cycle: int | None = None


class Scheduler(ABC):
    id: ClassVar[str]
    Config: ClassVar[type[BaseModel]]

    def config(self, approach: Approach) -> BaseModel:
        return self.Config.model_validate(approach.scheduler.config)

    @abstractmethod
    def plan_session(self, state: ChildPracticeState, cfg: Any) -> PlanResult: ...

    @abstractmethod
    def evaluate(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: Any
    ) -> Evaluation:
        """`recent`: scored attempts of the child's active targets, newest first, each with
        its session id (the caller leaves out attempts from before a target's last level
        change, so a window starts again after one)."""

    @abstractmethod
    def progress(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: Any
    ) -> dict[str, TargetProgress]: ...


_SCHEDULERS: dict[str, Scheduler] = {}


def register_scheduler[S: type[Scheduler]](cls: S) -> S:
    if cls.id in _SCHEDULERS:
        raise ValueError(f"scheduler {cls.id!r} registered twice")
    _SCHEDULERS[cls.id] = cls()
    return cls


def get_scheduler(scheduler_id: str) -> Scheduler | None:
    return _SCHEDULERS.get(scheduler_id)


def scheduler_ids() -> tuple[str, ...]:
    return tuple(sorted(_SCHEDULERS))


def level_above(level: Level, runnable: frozenset[Level]) -> Level | None:
    """The next level up this target can run (passing over levels it can't), or None."""
    return next((lv for lv in LEVELS[LEVELS.index(level) + 1 :] if lv in runnable), None)


def level_below(level: Level, runnable: frozenset[Level]) -> Level | None:
    """The level just below, only if the target can run it (SPEC 11: a step back from word
    with no recorded model skips the move rather than landing on syllable)."""
    i = LEVELS.index(level)
    if i == 0:
        return None
    below = LEVELS[i - 1]
    return below if below in runnable else None
