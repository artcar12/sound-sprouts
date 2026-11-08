"""Weighted accuracy ignores listening exposures (SPEC 9.3, 10, 11)."""

from app.engine.inputs import RecentAttempt
from app.engine.scoring import scored_attempts, weighted_accuracy, window


def a(result: str | None, *, target: str = "t1", activity: str = "say_it") -> RecentAttempt:
    return RecentAttempt(
        target_id=target,
        word_id="key",
        activity_id=activity if result is not None else "listening",
        level="word",
        result=result,  # type: ignore[arg-type]
    )


def test_weighted_accuracy_weights_close() -> None:
    assert weighted_accuracy(["correct", "close", "not_yet", "correct"], 0.5) == 0.625
    assert weighted_accuracy(["close"], 0.0) == 0.0


def test_null_results_never_change_accuracy() -> None:
    base = ["correct", "not_yet"]
    assert weighted_accuracy(base, 0.5) == 0.5
    assert weighted_accuracy([None, *base, None, None], 0.5) == 0.5


def test_only_exposures_is_no_accuracy() -> None:
    assert weighted_accuracy([None, None, None], 0.5) is None
    assert weighted_accuracy([], 0.5) is None


def test_scored_attempts_drop_exposures() -> None:
    attempts = [a(None), a("correct"), a(None), a("close", target="t2"), a("not_yet")]
    assert [x.result for x in scored_attempts(attempts)] == ["correct", "close", "not_yet"]
    assert [x.result for x in scored_attempts(attempts, target_id="t1")] == ["correct", "not_yet"]


def test_exposures_never_fill_or_shift_a_window() -> None:
    """Twenty exposures after two scored tries: the window still holds those two tries and
    nothing else, so "needs N more" stays honest."""
    attempts = [a(None)] * 20 + [a("correct"), a("not_yet")]  # newest first
    win = window(attempts, 20, target_id="t1")
    assert [x.result for x in win] == ["correct", "not_yet"]
    assert weighted_accuracy([x.result for x in win], 0.5) == 0.5
