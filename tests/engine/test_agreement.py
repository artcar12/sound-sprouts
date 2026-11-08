"""Percent agreement and Cohen's kappa between auto suggestions and parent scores (SPEC 15).

Every expected value here is worked out by hand in the comment beside it.
"""

import pytest

from app.engine.agreement import RESULTS, agreement


def test_no_pairs_has_no_numbers() -> None:
    stats = agreement([])
    assert stats.n == 0 and stats.agreed == 0
    assert stats.percent is None and stats.kappa is None
    assert stats.counts == {p: dict.fromkeys(RESULTS, 0) for p in RESULTS}


def test_perfect_agreement_over_three_classes() -> None:
    # p_o = 1; p_e = 3 * (1/3 * 1/3) = 1/3; kappa = (1 - 1/3) / (1 - 1/3) = 1.
    stats = agreement([("correct", "correct"), ("close", "close"), ("not_yet", "not_yet")])
    assert stats.n == 3 and stats.agreed == 3
    assert stats.percent == 1.0
    assert stats.kappa == pytest.approx(1.0)


def test_chance_level_agreement_is_kappa_zero() -> None:
    # parent c c n n, auto c n c n: p_o = 2/4; marginals 1/2 each side, so
    # p_e = 1/2*1/2 + 1/2*1/2 = 1/2; kappa = (1/2 - 1/2) / (1 - 1/2) = 0.
    pairs = [
        ("correct", "correct"),
        ("correct", "not_yet"),
        ("not_yet", "correct"),
        ("not_yet", "not_yet"),
    ]
    stats = agreement(pairs)  # type: ignore[arg-type]
    assert stats.percent == 0.5
    assert stats.kappa == pytest.approx(0.0)


def test_hand_worked_three_way_case() -> None:
    # Rows parent, columns auto (correct, close, not_yet):
    #   correct  4 1 0   (5)
    #   close    1 2 0   (3)
    #   not_yet  0 1 1   (2)
    # n = 10, agreed = 4 + 2 + 1 = 7, p_o = 0.7. Auto marginals 5, 4, 1.
    # p_e = (5*5 + 3*4 + 2*1) / 100 = 0.39; kappa = (0.7 - 0.39) / 0.61 = 0.31 / 0.61.
    pairs = (
        [("correct", "correct")] * 4
        + [("correct", "close")]
        + [("close", "correct")]
        + [("close", "close")] * 2
        + [("not_yet", "close")]
        + [("not_yet", "not_yet")]
    )
    stats = agreement(pairs)  # type: ignore[arg-type]
    assert stats.n == 10 and stats.agreed == 7
    assert stats.percent == pytest.approx(0.7)
    assert stats.kappa == pytest.approx(0.31 / 0.61)
    assert stats.counts["correct"] == {"correct": 4, "close": 1, "not_yet": 0}
    assert stats.counts["not_yet"] == {"correct": 0, "close": 1, "not_yet": 1}


def test_complete_disagreement_is_negative() -> None:
    # p_o = 0; p_e = 1/2*1/2 + 1/2*1/2 = 1/2; kappa = (0 - 1/2) / (1/2) = -1.
    stats = agreement([("correct", "not_yet"), ("not_yet", "correct")])
    assert stats.percent == 0.0
    assert stats.kappa == pytest.approx(-1.0)


def test_both_sides_one_class_has_no_kappa() -> None:
    # Every score the same on both sides: p_o = 1 and p_e = 1, so kappa is 0/0 (undefined).
    stats = agreement([("correct", "correct")] * 25)
    assert stats.percent == 1.0
    assert stats.kappa is None


def test_one_side_one_class_is_kappa_zero() -> None:
    # Parent always correct; auto c, n: p_o = 1/2; p_e = 1 * 1/2 = 1/2; kappa = 0.
    stats = agreement([("correct", "correct"), ("correct", "not_yet")])
    assert stats.percent == 0.5
    assert stats.kappa == pytest.approx(0.0)
