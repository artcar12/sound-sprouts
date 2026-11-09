"""Activity registry, RoundBuilder and RoundContext (SPEC.md section 9).

Each activity is a round builder registered under its id with `@register_activity`; the
frontend has a component under the same id (TASK-6/7). Activities in approaches.yaml that are
not built yet are listed in `NOT_YET_IMPLEMENTED`; `check_activity_ids` (run by the app factory
at startup) fails loudly on any approach activity that is neither.
"""

import random
from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import ClassVar

from pydantic import BaseModel

from app.engine.inputs import ChildSettings, RecentAttempt, RecordedModel, TargetSpec
from app.engine.wordbank import WordBank
from app.messages import Said, say
from app.reference import Reference
from app.reference.models import Level, PairSet, Word

# Activities approaches.yaml may name before their builder exists. Empty since listening
# landed (TASK-11); kept so a future activity can ship its approach entry first.
NOT_YET_IMPLEMENTED: frozenset[str] = frozenset()


class ActivityError(Exception):
    """An activity can't build a round from this context. Built from a `Said`, the error
    carries the parent-facing reason (`said`) and its English is the message."""

    def __init__(self, reason: Said | str) -> None:
        self.said: Said | None = reason if isinstance(reason, Said) else None
        super().__init__(reason.text if isinstance(reason, Said) else reason)


class ActivityRegistryError(Exception):
    """approaches.yaml names an activity that is neither registered nor knowingly missing."""


@dataclass(frozen=True)
class RoundContext:
    """Everything a builder sees (SPEC 9): the target, its level, words and pair sets, the
    child's settings and interests, and recent attempts (newest first)."""

    target: TargetSpec
    level: Level
    words: tuple[Word, ...]
    pair_sets: tuple[PairSet, ...]
    settings: ChildSettings
    interests: tuple[str, ...]
    recent_attempts: tuple[RecentAttempt, ...]
    bank: WordBank  # reference data, household words and pictures
    item_count: int
    recorded_models: tuple[RecordedModel, ...] = ()
    rng: random.Random = field(default_factory=random.Random, compare=False)

    @property
    def ref(self) -> Reference:
        return self.bank.ref


class RoundBuilder(ABC):
    id: ClassVar[str]
    levels: ClassVar[frozenset[Level]]
    scored: ClassVar[bool]
    Round: ClassVar[type[BaseModel]]

    def runnable_levels(
        self, ref: Reference, target: TargetSpec, models: Sequence[RecordedModel]
    ) -> frozenset[Level]:
        """Levels this activity can run for this target with these recordings (a subset of
        `levels`). Used outside a round too: goal review, approval, level changes (TASK-30)."""
        return self.levels

    def available_levels(self, ctx: RoundContext) -> frozenset[Level]:
        """Levels this activity can run for this context (a subset of `levels`)."""
        return self.runnable_levels(ctx.ref, ctx.target, ctx.recorded_models)

    def can_build(self, ctx: RoundContext) -> bool:
        return ctx.level in self.available_levels(ctx)

    def why_not(self, ctx: RoundContext) -> Said | None:
        """Why this context can't make a round (the planner reports it), or None if it can."""
        if not self.can_build(ctx):
            return say(
                "activity_level",
                f"this activity doesn't practise the {ctx.level} level",
                level=ctx.level,
            )
        return None

    @abstractmethod
    def build(self, ctx: RoundContext) -> BaseModel: ...


_ACTIVITIES: dict[str, RoundBuilder] = {}


def register_activity[B: type[RoundBuilder]](cls: B) -> B:
    """Class decorator: register one instance of the builder under `cls.id`."""
    if cls.id in _ACTIVITIES:
        raise ValueError(f"activity id {cls.id!r} is already registered")
    if cls.id in NOT_YET_IMPLEMENTED:
        raise ValueError(f"activity id {cls.id!r} is registered: drop it from NOT_YET_IMPLEMENTED")
    _ACTIVITIES[cls.id] = cls()
    return cls


def activities() -> Mapping[str, RoundBuilder]:
    return dict(_ACTIVITIES)


def get_activity(activity_id: str) -> RoundBuilder | None:
    return _ACTIVITIES.get(activity_id)


def check_activity_ids(ref: Reference) -> None:
    """AC8 startup check: every approach activity is registered or knowingly not yet built."""
    problems = [
        f"approaches.yaml: id {a.id!r}: activity {act!r} has no registered round builder "
        f"(registered: {', '.join(sorted(_ACTIVITIES))}; "
        f"not yet implemented: {', '.join(sorted(NOT_YET_IMPLEMENTED))})"
        for a in ref.approaches.values()
        for act in dict.fromkeys((*a.activities, *a.session_template))
        if act not in _ACTIVITIES and act not in NOT_YET_IMPLEMENTED
    ]
    if problems:
        raise ActivityRegistryError(
            "Unknown activity ids:\n" + "\n".join(f"  - {p}" for p in problems)
        )
