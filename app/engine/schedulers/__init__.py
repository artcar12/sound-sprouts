"""Progression schedulers (SPEC.md section 11). Importing this package registers every one."""

from app.engine.schedulers import accuracy, time_based
from app.engine.schedulers.accuracy import AccuracyConfig, AccuracyScheduler
from app.engine.schedulers.registry import (
    LEVELS,
    ChildPracticeState,
    Evaluation,
    PlanResult,
    Scheduler,
    SuggestionDraft,
    TargetProgress,
    TargetState,
    get_scheduler,
    register_scheduler,
    scheduler_ids,
)
from app.engine.schedulers.time_based import CyclesState, TimeBasedConfig, TimeBasedScheduler

__all__ = [
    "LEVELS",
    "AccuracyConfig",
    "AccuracyScheduler",
    "ChildPracticeState",
    "CyclesState",
    "Evaluation",
    "PlanResult",
    "Scheduler",
    "SuggestionDraft",
    "TargetProgress",
    "TargetState",
    "TimeBasedConfig",
    "TimeBasedScheduler",
    "accuracy",
    "get_scheduler",
    "register_scheduler",
    "scheduler_ids",
    "time_based",
]
