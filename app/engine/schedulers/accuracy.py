"""Accuracy-based scheduler (SPEC.md 11): traditional articulation and minimal pairs.

Every active target is planned each session (the shared planner places them). When a session
ends, each target practised in it is judged on its window: the newest `window_attempts` scored
attempts at its current level, across sessions (a window per target, not per session, because a
young child's attempts are shared by every target). Listening exposures never count
(`app.engine.scoring`).

- Window not full: no suggestion; the target card shows "needs N more tries".
- Weighted accuracy (close = `close_weight`) at or above `threshold`: level up to the next level
  the target can run (passing over one it can't), or "mastered" (a status) when none is above.
- Below `step_back_threshold`: step back to the level just below, only if the target can run it;
  otherwise nothing (a step back from word with no recorded model is skipped).
"""

from collections.abc import Sequence
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine.inputs import RecentAttempt
from app.engine.planner import plan_session
from app.engine.schedulers.registry import (
    ChildPracticeState,
    Evaluation,
    PlanResult,
    Scheduler,
    SuggestionDraft,
    TargetProgress,
    TargetState,
    level_above,
    level_below,
    register_scheduler,
)
from app.engine.scoring import weighted_accuracy, window

Fraction = Annotated[float, Field(ge=0.0, le=1.0)]


class AccuracyConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    threshold: Annotated[float, Field(gt=0.0, le=1.0)] = 0.8
    window_attempts: Annotated[int, Field(gt=0)] = 20
    step_back_threshold: Fraction = 0.3
    close_weight: Fraction = 0.5  # weight of a "close" result in weighted accuracy

    @model_validator(mode="after")
    def _step_back_below_threshold(self) -> "AccuracyConfig":
        if self.step_back_threshold >= self.threshold:
            raise ValueError("step_back_threshold must be below threshold")
        return self


def _window(
    t: TargetState, recent: Sequence[RecentAttempt], cfg: AccuracyConfig
) -> tuple[int, float | None]:
    win = window(recent, cfg.window_attempts, target_id=t.spec.id, level=t.spec.level)
    return len(win), weighted_accuracy([a.result for a in win], cfg.close_weight)


def decide(
    t: TargetState, recent: Sequence[RecentAttempt], cfg: AccuracyConfig
) -> SuggestionDraft | None:
    count, accuracy = _window(t, recent, cfg)
    if count < cfg.window_attempts or accuracy is None:
        return None
    level = t.spec.level
    detail = {"from_level": level, "accuracy": round(accuracy, 4), "attempts": count}
    if accuracy >= cfg.threshold:
        up = level_above(level, t.runnable)
        if up is None:
            detail |= {"to_level": None, "to_status": "mastered"}
        else:
            detail |= {"to_level": up}
        return SuggestionDraft(kind="level_up", target_id=t.spec.id, detail=detail)
    if accuracy < cfg.step_back_threshold:
        down = level_below(level, t.runnable)
        if down is None:
            return None
        return SuggestionDraft(
            kind="step_back", target_id=t.spec.id, detail=detail | {"to_level": down}
        )
    return None


@register_scheduler
class AccuracyScheduler(Scheduler):
    id = "accuracy"
    Config = AccuracyConfig

    def plan_session(self, state: ChildPracticeState, cfg: AccuracyConfig) -> PlanResult:
        plan = plan_session(
            state.child,
            state.approach,
            [t.spec for t in state.targets],
            state.word_bank,
            state.recorded_models,
        )
        return PlanResult(plan=plan)

    def evaluate(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: AccuracyConfig
    ) -> Evaluation:
        # Only targets practised in the session that ended: nothing new is known about others.
        practised = {
            a.target_id
            for a in recent
            if a.result is not None
            and (state.session_id is None or a.session_id == state.session_id)
        }
        suggestions = [
            s
            for t in state.targets
            if t.spec.id in practised
            and t.spec.kind in state.approach.target_kinds
            and (s := decide(t, recent, cfg)) is not None
        ]
        return Evaluation(suggestions=suggestions)

    def progress(
        self, state: ChildPracticeState, recent: Sequence[RecentAttempt], cfg: AccuracyConfig
    ) -> dict[str, TargetProgress]:
        out: dict[str, TargetProgress] = {}
        for t in state.targets:
            count, accuracy = _window(t, recent, cfg)
            out[t.spec.id] = TargetProgress(
                needs_more=max(cfg.window_attempts - count, 0),
                window_attempts=cfg.window_attempts,
                accuracy=None if accuracy is None else round(accuracy, 4),
            )
        return out
