"""Weighted accuracy (SPEC.md 10 Scoring and 11), the one place it is computed.

Only scored attempts count. Listening exposures (`result = None`, SPEC 9.3) are left out before
anything else: they don't fill an accuracy window, they don't count as "tries" for the
"needs N more" line, and they never change a percentage. The schedulers (TASK-12) take their
windows and probes through `scored_attempts` and `weighted_accuracy`.
"""

from collections.abc import Iterable, Sequence

from app.engine.inputs import AttemptResult, RecentAttempt
from app.reference.models import Level

RESULT_WEIGHT: dict[AttemptResult, float] = {"correct": 1.0, "close": 0.0, "not_yet": 0.0}


def scored_attempts(
    attempts: Iterable[RecentAttempt],
    *,
    target_id: str | None = None,
    level: Level | None = None,
) -> list[RecentAttempt]:
    """The attempts that carry a result, in the order given (optionally one target, one level).
    Exposures (result None) are never included."""
    return [
        a
        for a in attempts
        if a.result is not None
        and (target_id is None or a.target_id == target_id)
        and (level is None or a.level == level)
    ]


def window(
    attempts: Iterable[RecentAttempt],
    size: int,
    *,
    target_id: str | None = None,
    level: Level | None = None,
) -> list[RecentAttempt]:
    """The newest `size` scored attempts (attempts newest first), exposures skipped, so a
    session of listening never pushes scored attempts out of the window."""
    return scored_attempts(attempts, target_id=target_id, level=level)[:size]


def weighted_accuracy(results: Sequence[AttemptResult | None], close_weight: float) -> float | None:
    """correct = 1, close = `close_weight`, not yet = 0, averaged over scored results only.
    None when nothing was scored (an all-exposure list included)."""
    scored = [r for r in results if r is not None]
    if not scored:
        return None
    total = sum(close_weight if r == "close" else RESULT_WEIGHT[r] for r in scored)
    return total / len(scored)
