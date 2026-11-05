"""Config models for the progression schedulers (SPEC.md sections 5.3 and 11).

Defined here so approach scheduler configs validate at startup now. The scheduler classes and
their decision logic are Stage 2 (TASK-12), which sets `Config = AccuracyConfig` and so on, and
TASK-3's scheduler registry replaces the fixed id list below.
"""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

Fraction = Annotated[float, Field(ge=0.0, le=1.0)]


class _Config(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class AccuracyConfig(_Config):
    """Accuracy-based scheduler (traditional articulation, minimal pairs)."""

    threshold: Annotated[float, Field(gt=0.0, le=1.0)] = 0.8
    window_attempts: Annotated[int, Field(gt=0)] = 20
    step_back_threshold: Fraction = 0.3
    close_weight: Fraction = 0.5  # weight of a "close" result in weighted accuracy

    @model_validator(mode="after")
    def _step_back_below_threshold(self) -> "AccuracyConfig":
        if self.step_back_threshold >= self.threshold:
            raise ValueError("step_back_threshold must be below threshold")
        return self


class TimeBasedConfig(_Config):
    """Time-based scheduler (Cycles)."""

    rotate_every_sessions: Annotated[int, Field(gt=0)] = 3
    probe_attempts: Annotated[int, Field(gt=0)] = 5
    resolved_threshold: Annotated[float, Field(gt=0.0, le=1.0)] = 0.8


SCHEDULER_CONFIGS: dict[str, type[BaseModel]] = {
    "accuracy": AccuracyConfig,
    "time_based": TimeBasedConfig,
}

# Fixed until TASK-3's activity registry exists (listening is Stage 2, TASK-11).
KNOWN_ACTIVITIES: frozenset[str] = frozenset({"say_it", "minimal_pairs", "listening"})
