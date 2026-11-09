"""Progress series (SPEC 14, TASK-17): periods, accuracy per target and level, error-type
trends, practice volume and the intelligibility trend, worked out from plain facts."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.engine.trends import (
    AttemptFact,
    LevelChangeFact,
    ProbeFact,
    RatingFact,
    SessionFact,
    accuracy_series,
    error_trend,
    intelligibility_points,
    level_marks,
    period_of,
    periods,
    practice_volume,
)
from app.reports.progress import resolve_range

UTC_TZ = ZoneInfo("UTC")
NY = ZoneInfo("America/New_York")


def at(day: int, hour: int = 12, month: int = 11) -> datetime:
    return datetime(2026, month, day, hour, 0, tzinfo=UTC)


def att(
    when: datetime,
    result: str | None = "correct",
    *,
    target: int | None = 1,
    level: str | None = "word",
    error: str | None = None,
    session: int = 1,
) -> AttemptFact:
    return AttemptFact(
        at=when,
        session_id=session,
        target_id=target,
        level=level,  # type: ignore[arg-type]
        result=result,  # type: ignore[arg-type]
        error_id=error,
    )


# --- periods -------------------------------------------------------------------------------


def test_week_periods_start_on_monday() -> None:
    # 2026-11-04 is a Wednesday; its week starts Monday 2026-11-02.
    assert period_of(at(4), UTC_TZ, "week") == date(2026, 11, 2)
    assert period_of(at(4), UTC_TZ, "day") == date(2026, 11, 4)
    assert periods(date(2026, 11, 4), date(2026, 11, 17), "week") == [
        date(2026, 11, 2),
        date(2026, 11, 9),
        date(2026, 11, 16),
    ]
    assert periods(date(2026, 11, 4), date(2026, 11, 6), "day") == [
        date(2026, 11, 4),
        date(2026, 11, 5),
        date(2026, 11, 6),
    ]


def test_periods_follow_the_given_time_zone() -> None:
    # 01:00 UTC on the 5th is still the evening of the 4th in New York.
    late = datetime(2026, 11, 5, 1, 0, tzinfo=UTC)
    assert period_of(late, NY, "day") == date(2026, 11, 4)
    assert period_of(late, UTC_TZ, "day") == date(2026, 11, 5)
    # Monday 02:00 UTC is still Sunday in New York: the previous week.
    monday_early = datetime(2026, 11, 9, 2, 0, tzinfo=UTC)
    assert period_of(monday_early, NY, "week") == date(2026, 11, 2)


# --- accuracy ------------------------------------------------------------------------------


def test_accuracy_per_target_level_and_period_weights_close() -> None:
    facts = [
        att(at(2), "correct"),
        att(at(3), "close"),
        att(at(4), "not_yet"),
        att(at(4), "correct"),
        att(at(10), "correct", level="phrase"),
        att(at(10), "close", target=2),
    ]
    series = accuracy_series(facts, UTC_TZ, "week", close_weight=0.5)
    assert set(series) == {1, 2}
    first, second = series[1]
    assert (first.period, first.level, first.attempts) == (date(2026, 11, 2), "word", 4)
    assert (first.correct, first.close, first.not_yet) == (2, 1, 1)
    assert first.accuracy == pytest.approx(0.625)
    assert (second.period, second.level, second.accuracy) == (date(2026, 11, 9), "phrase", 1.0)
    assert series[2][0].accuracy == 0.5


def test_a_level_change_mid_period_gives_two_points() -> None:
    facts = [att(at(2), "correct", level="word"), att(at(4), "not_yet", level="phrase")]
    points = accuracy_series(facts, UTC_TZ, "week", close_weight=0.5)[1]
    assert [(p.period, p.level, p.accuracy) for p in points] == [
        (date(2026, 11, 2), "word", 1.0),
        (date(2026, 11, 2), "phrase", 0.0),
    ]


def test_exposures_and_attempts_without_a_target_are_not_accuracy() -> None:
    facts = [
        att(at(2), None),  # a listening exposure
        att(at(2), None),
        att(at(2), "not_yet"),
        att(at(3), "correct", target=None),  # its target was deleted
    ]
    series = accuracy_series(facts, UTC_TZ, "week", close_weight=0.5)
    assert list(series) == [1]
    assert series[1][0].attempts == 1
    assert series[1][0].accuracy == 0.0
    assert accuracy_series([att(at(2), None)], UTC_TZ, "week", close_weight=0.5) == {}


def test_close_weight_comes_from_the_caller() -> None:
    facts = [att(at(2), "close"), att(at(2), "correct")]
    assert accuracy_series(facts, UTC_TZ, "day", close_weight=0.0)[1][0].accuracy == 0.5
    assert accuracy_series(facts, UTC_TZ, "day", close_weight=1.0)[1][0].accuracy == 1.0


def test_level_marks_land_in_their_period() -> None:
    changes = [
        LevelChangeFact(
            target_id=1,
            at=at(4),
            from_level="word",
            to_level="phrase",
            from_status=None,
            to_status=None,
            reason="scheduler",
        ),
        LevelChangeFact(
            target_id=1,
            at=at(11),
            from_level="phrase",
            to_level="phrase",
            from_status="active",
            to_status="mastered",
            reason="manual",
        ),
    ]
    marks = level_marks(changes, UTC_TZ, "week")
    assert [(m.period, m.to_level, m.to_status, m.reason) for m in marks[1]] == [
        (date(2026, 11, 2), "phrase", None, "scheduler"),
        (date(2026, 11, 9), "phrase", "mastered", "manual"),
    ]


# --- error types ---------------------------------------------------------------------------


def test_error_trend_counts_each_type_per_period() -> None:
    weeks = periods(date(2026, 11, 2), date(2026, 11, 15), "week")
    facts = [
        att(at(2), "not_yet", error="fronting"),
        att(at(3), "close", error="fronting"),
        att(at(3), "not_yet", error="distortion"),
        att(at(4), "not_yet"),  # missed, no error type picked
        att(at(4), "correct"),
        att(at(4), None),  # exposure
        att(at(10), "close", error="stopping"),
        att(at(10), "close", error="fronting"),
    ]
    trend = error_trend(facts, weeks, UTC_TZ, "week")
    # Most frequent first, then by id.
    assert trend.error_types == ["fronting", "distortion", "stopping"]
    first, second = trend.periods
    assert first.period == date(2026, 11, 2)
    assert (first.missed, first.untagged) == (4, 1)
    assert first.counts == {"fronting": 2, "distortion": 1}
    assert second.counts == {"stopping": 1, "fronting": 1}
    assert (second.missed, second.untagged) == (2, 0)


def test_error_trend_is_zero_filled_and_empty_without_errors() -> None:
    weeks = periods(date(2026, 11, 2), date(2026, 11, 22), "week")
    trend = error_trend([att(at(2), "correct")], weeks, UTC_TZ, "week")
    assert trend.error_types == []
    assert [p.period for p in trend.periods] == weeks
    assert all(p.missed == 0 and p.counts == {} for p in trend.periods)


# --- practice volume -----------------------------------------------------------------------


def test_volume_counts_sessions_scored_attempts_and_exposures() -> None:
    days = periods(date(2026, 11, 2), date(2026, 11, 4), "day")
    facts = [
        att(at(2), "correct", session=1),
        att(at(2), "close", session=1),
        att(at(2), None, session=1),
        att(at(3), None, session=2),
        att(at(3), "not_yet", target=None, session=2),
    ]
    sessions = [
        SessionFact(id=1, started_at=at(2, 11), attempts=3),
        SessionFact(id=2, started_at=at(3, 11), attempts=2),
        SessionFact(id=3, started_at=at(3, 15), attempts=0),  # opened and closed, nothing logged
    ]
    volume = practice_volume(facts, sessions, days, UTC_TZ, "day")
    assert [(v.period, v.sessions, v.scored_attempts, v.exposures) for v in volume] == [
        (date(2026, 11, 2), 1, 2, 1),
        (date(2026, 11, 3), 1, 1, 1),
        (date(2026, 11, 4), 0, 0, 0),
    ]


def test_volume_leaves_out_facts_outside_the_periods() -> None:
    days = periods(date(2026, 11, 3), date(2026, 11, 3), "day")
    volume = practice_volume(
        [att(at(2)), att(at(3))],
        [SessionFact(id=1, started_at=at(2), attempts=2)],
        days,
        UTC_TZ,
        "day",
    )
    assert [(v.sessions, v.scored_attempts) for v in volume] == [(0, 1)]


# --- intelligibility -----------------------------------------------------------------------


def verdicts(understood: int, total: int) -> list[dict[str, object]]:
    return [
        {"word": f"w{i}", "understood": i < understood, "heard": None if i < understood else "x"}
        for i in range(total)
    ]


def test_intelligibility_pools_ratings_and_leaves_out_unrated_probes() -> None:
    probes = [
        ProbeFact(
            probe_id=2,
            recorded_at=at(9),
            kind="free_speech",
            ratings=(
                RatingFact(rater_relation="neighbour", rated_at=at(10), items=verdicts(3, 4)),
                RatingFact(rater_relation="grandparent", rated_at=at(11), items=verdicts(1, 4)),
            ),
        ),
        ProbeFact(probe_id=3, recorded_at=at(12), kind="naming", ratings=()),
        ProbeFact(
            probe_id=1,
            recorded_at=at(2),
            kind="naming",
            ratings=(RatingFact(rater_relation="coach", rated_at=at(3), items=verdicts(5, 10)),),
        ),
    ]
    points = intelligibility_points(probes)
    # Oldest first, the unrated probe left out.
    assert [p.probe_id for p in points] == [1, 2]
    assert points[0].percent_understood == 50.0
    assert (points[1].words_understood, points[1].words_total) == (4, 8)
    assert points[1].percent_understood == 50.0
    assert [r.rater_relation for r in points[1].ratings] == ["neighbour", "grandparent"]
    assert [r.percent for r in points[1].ratings] == [75.0, 25.0]


def test_intelligibility_points_never_carry_item_words() -> None:
    probe = ProbeFact(
        probe_id=1,
        recorded_at=at(2),
        kind="free_speech",
        ratings=(RatingFact(rater_relation="aunt", rated_at=at(3), items=verdicts(1, 2)),),
    )
    dumped = intelligibility_points([probe])[0].model_dump_json()
    assert "w0" not in dumped and "w1" not in dumped and '"x"' not in dumped


def test_a_rating_with_no_items_does_not_make_a_point() -> None:
    probe = ProbeFact(
        probe_id=1,
        recorded_at=at(2),
        kind="naming",
        ratings=(RatingFact(rater_relation="aunt", rated_at=at(3), items=[]),),
    )
    assert intelligibility_points([probe]) == []


# --- daylight saving time (TASK-38) ----------------------------------------------------------


@pytest.mark.parametrize(
    ("day", "hours"),
    [
        (date(2026, 3, 8), 23),  # clocks go forward in New York: a 23 h day
        (date(2026, 11, 1), 25),  # clocks go back: a 25 h day with 01:00 to 02:00 twice
        (date(2026, 11, 2), 24),
    ],
)
def test_utc_bounds_cover_a_whole_local_day_across_dst(day: date, hours: int) -> None:
    rng = resolve_range(at(5), start=day, end=day, group="day", tz="America/New_York")
    lo, hi = rng.utc_bounds
    assert lo.tzinfo == UTC and hi.tzinfo == UTC
    assert hi - lo == timedelta(hours=hours)
    # Local midnight to local midnight.
    assert lo.astimezone(NY).date() == day and lo.astimezone(NY).hour == 0
    assert hi.astimezone(NY).date() == day + timedelta(days=1) and hi.astimezone(NY).hour == 0


def test_an_attempt_in_the_repeated_hour_lands_on_its_local_day() -> None:
    # 2026-11-01 01:30 happens twice in New York: 05:30 UTC (EDT) and 06:30 UTC (EST).
    first = datetime(2026, 11, 1, 5, 30, tzinfo=UTC)
    second = datetime(2026, 11, 1, 6, 30, tzinfo=UTC)
    last = datetime(2026, 11, 2, 4, 59, tzinfo=UTC)  # 23:59 EST, still Nov 1
    for when in (first, second, last):
        assert period_of(when, NY, "day") == date(2026, 11, 1)
    assert period_of(datetime(2026, 11, 2, 5, 0, tzinfo=UTC), NY, "day") == date(2026, 11, 2)
    series = accuracy_series(
        [att(first), att(second, "not_yet"), att(last)], NY, "day", close_weight=0.5
    )
    (point,) = series[1]
    assert (point.period, point.attempts, point.correct) == (date(2026, 11, 1), 3, 2)
