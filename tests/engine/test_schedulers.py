"""Scheduler decisions (SPEC 11, 20): the accuracy-based and time-based (Cycles) schedulers.

Children here are fake (`fake_child`); attempts are built by hand, newest first as the app
passes them.
"""

from collections.abc import Iterable, Sequence
from typing import Any

import pytest

from app.engine.goals import GoalPick, draft_target
from app.engine.inputs import RecentAttempt, TargetSpec
from app.engine.schedulers import (
    AccuracyConfig,
    ChildPracticeState,
    TargetState,
    TimeBasedConfig,
    get_scheduler,
    scheduler_ids,
)
from app.engine.wordbank import WordBank
from app.reference import Reference
from app.reference.models import Level

from .conftest import fake_child

ALL: frozenset[Level] = frozenset({"isolation", "syllable", "word", "phrase", "sentence"})
NO_MODELS: frozenset[Level] = frozenset({"word", "phrase", "sentence"})


def tries(
    results: Iterable[str | None],
    *,
    target: str = "t1",
    level: Level = "word",
    session: int = 1,
    activity: str = "say_it",
) -> list[RecentAttempt]:
    """Attempts in the order given (oldest first); reverse before passing as `recent`."""
    return [
        RecentAttempt(
            target_id=target,
            word_id="key",
            activity_id=activity if r is not None else "listening",
            level=level,
            result=r,  # type: ignore[arg-type]
            session_id=session,
        )
        for r in results
    ]


def newest_first(*groups: list[RecentAttempt]) -> list[RecentAttempt]:
    """Groups oldest first -> one list newest first."""
    return [a for g in reversed(groups) for a in reversed(g)]


def k_spec(target_id: str = "t1", level: Level = "word") -> TargetSpec:
    return TargetSpec(id=target_id, kind="sound", phoneme_id="k", level=level)


def state(
    ref: Reference,
    approach_id: str,
    targets: Sequence[TargetState],
    *,
    bank: WordBank | None = None,
    child_state: dict[str, Any] | None = None,
    session_id: int | None = 1,
) -> ChildPracticeState:
    return ChildPracticeState(
        child=fake_child(ref, approach_id=approach_id),
        approach=ref.approaches[approach_id],
        targets=tuple(targets),
        child_state=child_state or {},
        bank=bank,
        session_id=session_id,
    )


def test_registry_and_approach_configs(ref: Reference) -> None:
    assert scheduler_ids() == ("accuracy", "time_based")
    for approach in ref.approaches.values():
        scheduler = get_scheduler(approach.scheduler.id)
        assert scheduler is not None
        scheduler.config(approach)  # validates
    assert get_scheduler("accuracy").Config is AccuracyConfig  # type: ignore[union-attr]
    assert get_scheduler("time_based").Config is TimeBasedConfig  # type: ignore[union-attr]


# --- Accuracy-based ------------------------------------------------------------------------------

ACC = AccuracyConfig(threshold=0.8, window_attempts=20, step_back_threshold=0.3, close_weight=0.5)


def evaluate_acc(
    ref: Reference,
    targets: Sequence[TargetState],
    recent: list[RecentAttempt],
    *,
    approach_id: str = "traditional",
    cfg: AccuracyConfig = ACC,
    session_id: int | None = 1,
):
    sched = get_scheduler("accuracy")
    assert sched is not None
    return sched.evaluate(state(ref, approach_id, targets, session_id=session_id), recent, cfg)


def word_target(level: Level = "word", runnable: frozenset[Level] = ALL, tid: str = "t1"):
    return TargetState(spec=k_spec(tid, level), runnable=runnable)


def test_level_up_at_threshold(ref: Reference) -> None:
    recent = newest_first(tries(["correct"] * 16 + ["not_yet"] * 4))
    ev = evaluate_acc(ref, [word_target()], recent)
    [s] = ev.suggestions
    assert (s.kind, s.target_id) == ("level_up", "t1")
    assert s.detail == {"from_level": "word", "to_level": "phrase", "accuracy": 0.8, "attempts": 20}
    # Just under the threshold: nothing.
    recent = newest_first(tries(["correct"] * 15 + ["not_yet"] * 5))
    assert evaluate_acc(ref, [word_target()], recent).suggestions == []


def test_above_threshold_at_the_top_suggests_mastered(ref: Reference) -> None:
    recent = newest_first(tries(["correct"] * 20, level="sentence"))
    [s] = evaluate_acc(ref, [word_target("sentence")], recent).suggestions
    assert s.kind == "level_up"
    assert (s.detail["to_level"], s.detail["to_status"]) == (None, "mastered")


def test_step_back_below_step_back_threshold(ref: Reference) -> None:
    recent = newest_first(tries(["correct"] * 5 + ["not_yet"] * 15, level="phrase"))
    [s] = evaluate_acc(ref, [word_target("phrase")], recent).suggestions
    assert (s.kind, s.detail["from_level"], s.detail["to_level"]) == ("step_back", "phrase", "word")
    assert s.detail["accuracy"] == 0.25
    # At the step-back threshold (0.3) it holds: neither up nor back.
    recent = newest_first(tries(["correct"] * 6 + ["not_yet"] * 14, level="phrase"))
    assert evaluate_acc(ref, [word_target("phrase")], recent).suggestions == []


def test_window_not_full_gives_needs_more_and_no_suggestion(ref: Reference) -> None:
    sched = get_scheduler("accuracy")
    assert sched is not None
    recent = newest_first(tries(["correct"] * 19))
    assert evaluate_acc(ref, [word_target()], recent).suggestions == []
    progress = sched.progress(state(ref, "traditional", [word_target()]), recent, ACC)
    assert progress["t1"].needs_more == 1
    assert progress["t1"].window_attempts == 20
    assert progress["t1"].accuracy == 1.0
    # Exposures never count as tries.
    recent = newest_first(tries(["correct"] * 19 + [None] * 10))
    progress = sched.progress(state(ref, "traditional", [word_target()]), recent, ACC)
    assert progress["t1"].needs_more == 1
    full = newest_first(tries(["correct"] * 25))
    progress = sched.progress(state(ref, "traditional", [word_target()]), full, ACC)
    assert progress["t1"].needs_more == 0


def test_close_counts_as_close_weight(ref: Reference) -> None:
    recent = newest_first(tries(["correct"] * 12 + ["close"] * 8))  # (12 + 4) / 20 = 0.8
    assert [s.kind for s in evaluate_acc(ref, [word_target()], recent).suggestions] == ["level_up"]
    no_credit = ACC.model_copy(update={"close_weight": 0.0})  # 12 / 20 = 0.6
    assert evaluate_acc(ref, [word_target()], recent, cfg=no_credit).suggestions == []


def test_window_counts_only_the_current_level(ref: Reference) -> None:
    """Twenty right tries at word say nothing about a target now at phrase."""
    recent = newest_first(
        tries(["correct"] * 20, level="word"), tries(["correct"] * 3, level="phrase")
    )
    assert evaluate_acc(ref, [word_target("phrase")], recent).suggestions == []
    sched = get_scheduler("accuracy")
    assert sched is not None
    progress = sched.progress(state(ref, "traditional", [word_target("phrase")]), recent, ACC)
    assert progress["t1"].needs_more == 17


def test_window_is_the_newest_attempts_only(ref: Reference) -> None:
    """Old misses that fell out of the window don't hold a target back."""
    recent = newest_first(tries(["not_yet"] * 30), tries(["correct"] * 20, session=2))
    [s] = evaluate_acc(ref, [word_target()], recent, session_id=2).suggestions
    assert s.kind == "level_up"


def test_window_is_per_target_not_per_session(ref: Reference) -> None:
    """Twenty tries spread over four sessions fill the window; another target's tries don't."""
    sessions = [tries(["correct"] * 5, session=n) for n in range(1, 5)]
    other = tries(["not_yet"] * 40, target="t2", session=4)
    recent = newest_first(*sessions, other)
    targets = [word_target(), word_target(tid="t2")]
    ev = evaluate_acc(ref, targets, recent, session_id=4)
    assert [(s.kind, s.target_id) for s in ev.suggestions] == [
        ("level_up", "t1"),
        ("step_back", "t2"),
    ]
    # Fifteen tries over three sessions: not yet.
    ev = evaluate_acc(ref, targets[:1], newest_first(*sessions[:3]), session_id=3)
    assert ev.suggestions == []


def test_only_targets_practised_in_the_ended_session_are_judged(ref: Reference) -> None:
    recent = newest_first(tries(["correct"] * 20, session=1))
    assert evaluate_acc(ref, [word_target()], recent, session_id=2).suggestions == []
    assert len(evaluate_acc(ref, [word_target()], recent, session_id=1).suggestions) == 1


def test_never_suggests_a_level_the_target_cant_run(ref: Reference) -> None:
    # Isolation with a recorded isolation model but none at syllable: up goes to word.
    runnable = frozenset({"isolation", "word", "phrase", "sentence"})
    recent = newest_first(tries(["correct"] * 20, level="isolation"))
    [s] = evaluate_acc(ref, [word_target("isolation", runnable)], recent).suggestions
    assert s.detail["to_level"] == "word"
    # Minimal pairs practises word only: the top of what it can run is mastered, never phrase.
    recent = newest_first(tries(["correct"] * 20, activity="minimal_pairs"))
    target = word_target(runnable=frozenset({"word"}))
    [s] = evaluate_acc(ref, [target], recent, approach_id="minimal_pairs").suggestions
    assert (s.detail["to_level"], s.detail["to_status"]) == (None, "mastered")


def test_step_back_from_word_with_no_model_is_skipped(ref: Reference) -> None:
    recent = newest_first(tries(["not_yet"] * 20))
    assert evaluate_acc(ref, [word_target(runnable=NO_MODELS)], recent).suggestions == []
    # With a syllable model it steps back to syllable.
    [s] = evaluate_acc(ref, [word_target(runnable=ALL)], recent).suggestions
    assert (s.kind, s.detail["to_level"]) == ("step_back", "syllable")
    # Minimal pairs at word: nowhere to step back to.
    target = word_target(runnable=frozenset({"word"}))
    assert evaluate_acc(ref, [target], recent, approach_id="minimal_pairs").suggestions == []


def test_accuracy_plans_every_active_target(ref: Reference, bank: WordBank) -> None:
    sched = get_scheduler("accuracy")
    assert sched is not None
    t1 = TargetState(spec=_drafted(bank, "t1", GoalPick(kind="sound", phoneme_id="k")))
    t2 = TargetState(spec=_drafted(bank, "t2", GoalPick(kind="sound", phoneme_id="t")))
    result = sched.plan_session(state(ref, "traditional", [t1, t2], bank=bank), ACC)
    assert [a.target_id for a in result.plan.activities] == ["t1", "t2"]
    assert result.child_state is None


# --- Time-based (Cycles) -------------------------------------------------------------------------

CYC = TimeBasedConfig(rotate_every_sessions=3, probe_attempts=5, resolved_threshold=0.8)


def _drafted(bank: WordBank, tid: str, pick: GoalPick, level: Level = "word") -> TargetSpec:
    d = draft_target(bank, pick, age_months=52)
    return TargetSpec(
        id=tid,
        kind=d.kind,
        process_id=d.process_id,
        phoneme_id=d.phoneme_id,
        position=d.position,
        in_cluster=d.in_cluster,
        level=level,
        words=d.words,
    )


class Cycles:
    """Plays sessions through the time-based scheduler, carrying its state like the app does."""

    def __init__(self, ref: Reference, bank: WordBank, ids: Sequence[str] = ("t1", "t2")) -> None:
        self.ref, self.bank = ref, bank
        processes = ["fronting", "stopping", "final_consonant_deletion"]
        self.specs = {
            tid: _drafted(bank, tid, GoalPick(kind="pattern", process_id=processes[n]))
            for n, tid in enumerate(ids)
        }
        self.target_states: dict[str, dict[str, Any]] = {}
        self.child_state: dict[str, Any] = {}
        self.history: list[RecentAttempt] = []  # oldest first
        self.session = 0
        self.suggestions: list[tuple[int, str, str]] = []  # (session, kind, target)
        self.details: list[dict[str, Any]] = []
        self.runnable: dict[str, frozenset[Level]] = {}
        sched = get_scheduler("time_based")
        assert sched is not None
        self.sched = sched

    def _state(self, session_id: int | None = None) -> ChildPracticeState:
        targets = [
            TargetState(
                spec=s,
                state=self.target_states.get(tid, {}),
                runnable=self.runnable.get(tid, NO_MODELS),
            )
            for tid, s in self.specs.items()
            if s.status == "active"
        ]
        return state(
            self.ref,
            "cycles",
            targets,
            bank=self.bank,
            child_state=self.child_state,
            session_id=session_id,
        )

    def plan(self):
        result = self.sched.plan_session(self._state(), CYC)
        if result.plan.activities and result.child_state is not None:
            self.child_state = result.child_state
        return result.plan

    def play(self, results: Iterable[str | None] = ("correct",) * 5) -> str | None:
        """Plan a session, log `results` on its say-it target (plus exposures), end it.
        Returns the target practised."""
        plan = self.plan()
        self.session += 1
        targets = {a.target_id for a in plan.activities}
        assert len(targets) <= 1, plan.activities
        tid = next(iter(targets), None)
        if tid is not None:
            self.history += tries([None] * 3, target=tid, session=self.session)
            self.history += tries(results, target=tid, session=self.session)
        ev = self.sched.evaluate(self._state(self.session), self.history[::-1], CYC)
        if ev.child_state is not None:
            self.child_state = ev.child_state
        self.target_states.update(ev.target_states)
        self.suggestions += [(self.session, s.kind, s.target_id) for s in ev.suggestions]
        self.details += [s.detail for s in ev.suggestions]
        return tid


def test_cycles_practises_only_the_target_whose_turn_it_is(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank)
    plan = c.plan()
    assert [(a.activity_id, a.target_id) for a in plan.activities] == [
        ("listening", "t1"),
        ("say_it", "t1"),
        ("listening", "t1"),
    ]
    say_it = plan.activities[1]
    assert say_it.item_count == plan.attempt_goal  # the whole goal goes to the one target
    assert c.child_state["turn"] == "t1"
    assert c.child_state["order"] == ["t1", "t2"]


def test_cycles_rotates_every_n_sessions_and_starts_a_new_cycle(
    ref: Reference, bank: WordBank
) -> None:
    c = Cycles(ref, bank)
    played = [c.play() for _ in range(7)]
    assert played == ["t1", "t1", "t1", "t2", "t2", "t2", "t1"]
    assert c.child_state["cycle"] == 2
    assert c.child_state["turn"] == "t1"
    assert c.child_state["sessions_in_turn"] == 1
    assert c.child_state["turn_number"] == 3
    # The state is plain JSON for Child.scheduler_state.
    assert set(c.child_state) == {
        "cycle",
        "order",
        "turn",
        "sessions_in_turn",
        "turn_number",
        "turn_after_session_id",
    }
    assert c.target_states["t1"]["turns_done"] == 1
    assert c.target_states["t2"]["turns_done"] == 1


def test_a_session_without_scored_practice_doesnt_use_up_the_turn(
    ref: Reference, bank: WordBank
) -> None:
    c = Cycles(ref, bank)
    assert c.play([]) == "t1"  # opened, only listening, closed
    assert c.child_state["sessions_in_turn"] == 0
    assert [c.play() for _ in range(3)] == ["t1"] * 3
    assert c.play() == "t2"


def test_new_targets_join_the_rotation_at_the_end(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank)
    c.play()
    c.specs["t3"] = _drafted(
        bank, "t3", GoalPick(kind="pattern", process_id="final_consonant_deletion")
    )
    played = [c.play() for _ in range(8)]
    assert played == ["t1", "t1", "t2", "t2", "t2", "t3", "t3", "t3"]
    assert c.child_state["order"] == ["t1", "t2", "t3"]


def test_a_target_put_away_mid_turn_passes_the_turn_on(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank, ids=("t1", "t2", "t3"))
    c.play()
    c.specs["t1"] = c.specs["t1"].model_copy(update={"status": "archived"})
    assert c.play() == "t2"
    assert c.child_state["sessions_in_turn"] == 1
    assert c.child_state["order"] == ["t2", "t3"]
    # The last target put away mid-turn starts a new cycle.
    c.play(), c.play()
    assert c.play() == "t3"
    c.specs["t3"] = c.specs["t3"].model_copy(update={"status": "mastered"})
    assert c.play() == "t2"
    assert c.child_state["cycle"] == 2


def test_a_target_leaving_and_one_joining_in_the_same_gap(ref: Reference, bank: WordBank) -> None:
    """TASK-40: the successor comes from the merged order, so the newcomer gets its turn."""
    c = Cycles(ref, bank)
    c.play(), c.play(), c.play()
    assert c.play() == "t2"  # t2's turn, the last in the order
    c.specs["t2"] = c.specs["t2"].model_copy(update={"status": "mastered"})
    c.specs["t3"] = _drafted(
        bank, "t3", GoalPick(kind="pattern", process_id="final_consonant_deletion")
    )
    assert c.play() == "t3"  # not t1: the cycle isn't over while t3 waits
    assert c.child_state["order"] == ["t1", "t3"]
    assert c.child_state["cycle"] == 1
    assert c.child_state["sessions_in_turn"] == 1
    # The same in the middle of the order: t1 leaves while t4 joins; t3 still comes next.
    c2 = Cycles(ref, bank, ids=("t1", "t2", "t3"))
    c2.play()
    c2.specs["t1"] = c2.specs["t1"].model_copy(update={"status": "archived"})
    c2.specs["t4"] = _drafted(bank, "t4", GoalPick(kind="pattern", process_id="fronting"))
    assert c2.play() == "t2"
    assert c2.child_state["order"] == ["t2", "t3", "t4"]


def test_a_target_that_cant_run_passes_its_turn(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank)
    c.specs["t1"] = c.specs["t1"].model_copy(update={"level": "isolation"})  # no model recorded
    plan = c.plan()
    assert {a.target_id for a in plan.activities} == {"t2"}
    assert [(s.target_id, s.code) for s in plan.skipped] == [("t1", "needs_recording")]
    assert c.child_state["turn"] == "t2"
    # Nothing can run: the plan is empty with every reason and the rotation stays put.
    c.specs["t2"] = c.specs["t2"].model_copy(update={"level": "isolation"})
    before = dict(c.child_state)
    result = c.sched.plan_session(c._state(), CYC)
    assert result.plan.activities == ()
    assert {s.target_id for s in result.plan.skipped} == {"t1", "t2"}
    assert result.child_state is not None and result.child_state["turn"] == before["turn"]


def test_probe_is_the_first_n_scored_say_it_attempts_of_the_turn(
    ref: Reference, bank: WordBank
) -> None:
    c = Cycles(ref, bank)
    # Cycle 1: a baseline probe, stored but never a suggestion.
    c.play(["not_yet", "correct", None, "correct", "correct", "correct"] + ["not_yet"] * 10)
    probe = c.target_states["t1"]["probe"]
    assert probe == {"turn_number": 1, "cycle": 1, "accuracy": 0.8}  # first five scored: 4 of 5
    assert c.suggestions == []


def test_probe_needs_n_scored_tries_across_the_turn(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank)
    c.play(["correct"] * 3)
    assert "probe" not in c.target_states.get("t1", {})
    c.play(["not_yet"] * 4)  # the probe fills in the turn's second session: 3 right of 5
    assert c.target_states["t1"]["probe"]["accuracy"] == 0.6


def test_resolved_only_at_the_start_of_a_new_cycle(ref: Reference, bank: WordBank) -> None:
    c = Cycles(ref, bank)
    for _ in range(6):  # cycle 1: perfect probes, still no suggestion
        c.play(["correct"] * 5)
    assert c.suggestions == []
    c.play(["correct"] * 4 + ["close"] * 2)  # cycle 2, t1's turn: probe 4 + 0.5 of 5 = 0.9
    assert c.suggestions == [(7, "resolved", "t1")]
    # Every kind carries from_level and to_level (null here: the move is to mastered).
    assert c.details[0] == {
        "from_level": "word",
        "to_level": None,
        "to_status": "mastered",
        "accuracy": 0.9,
        "attempts": 5,
        "cycle": 2,
    }
    # Judged once per turn: the rest of the turn adds nothing.
    c.play(["correct"] * 5)
    c.play(["correct"] * 5)
    assert c.suggestions == [(7, "resolved", "t1")]
    # t2's probe in cycle 2 is below the threshold: no suggestion.
    c.play(["correct"] * 3 + ["not_yet"] * 2)
    assert c.suggestions == [(7, "resolved", "t1")]
    assert c.target_states["t2"]["probe"] == {"turn_number": 4, "cycle": 2, "accuracy": 0.6}


def test_a_target_new_in_a_later_cycle_gets_a_baseline_first(
    ref: Reference, bank: WordBank
) -> None:
    c = Cycles(ref, bank, ids=("t1",))
    for _ in range(3):
        c.play()
    c.specs["t2"] = _drafted(bank, "t2", GoalPick(kind="pattern", process_id="stopping"))
    played = [c.play() for _ in range(3)]
    assert played == ["t1", "t1", "t1"]  # cycle 2 for t1: resolved
    assert c.suggestions == [(4, "resolved", "t1")]
    assert c.play() == "t2"  # t2's first turn (in cycle 2) is its baseline
    assert c.suggestions == [(4, "resolved", "t1")]


@pytest.mark.parametrize("bad", [{"rotate_every_sessions": 0}, {"probe_attempts": 0}, {"x": 1}])
def test_time_based_config_is_validated(bad: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        TimeBasedConfig.model_validate(bad)
