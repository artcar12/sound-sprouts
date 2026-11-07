"""Stage 1 session planner (AC10, AC11)."""

import random

from app.engine.goals import GoalPick, draft_target
from app.engine.inputs import RecordedModel, TargetSpec
from app.engine.planner import build_rounds, plan_session
from app.engine.wordbank import WordBank
from app.reference import Reference
from app.reference.models import Level

from .conftest import fake_child


def spec(bank: WordBank, target_id: str, pick: GoalPick, level: Level = "word") -> TargetSpec:
    draft = draft_target(bank, pick, age_months=52)
    return TargetSpec(
        id=target_id,
        kind=draft.kind,
        process_id=draft.process_id,
        phoneme_id=draft.phoneme_id,
        position=draft.position,
        in_cluster=draft.in_cluster,
        level=level,
        words=draft.words,
    )


def test_minimal_pairs_template_skips_listening(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["minimal_pairs"]
    assert approach.session_template == ("listening", "minimal_pairs")
    child = fake_child(ref, approach_id="minimal_pairs")
    fronting = spec(bank, "t1", GoalPick(kind="pattern", process_id="final_consonant_deletion"))
    plan = plan_session(child, approach, [fronting], bank)
    assert [a.activity_id for a in plan.activities] == ["minimal_pairs"]
    assert [(s.activity_id, s.target_id) for s in plan.skipped] == [("listening", None)]
    assert plan.attempt_goal == child.settings.attempt_goal[1]
    assert plan.time_limit_minutes == child.settings.session_minutes[1]
    assert sum(a.item_count for a in plan.activities) == plan.attempt_goal


def test_cycles_template_skips_both_listenings(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["cycles"]
    assert approach.session_template == ("listening", "say_it", "listening")
    child = fake_child(ref, age_months=40, approach_id="cycles")
    t1 = spec(bank, "t1", GoalPick(kind="pattern", process_id="fronting"))
    t2 = spec(bank, "t2", GoalPick(kind="pattern", process_id="stopping"))
    plan = plan_session(child, approach, [t1, t2], bank)
    assert [(a.activity_id, a.target_id) for a in plan.activities] == [
        ("say_it", "t1"),
        ("say_it", "t2"),
    ]
    assert [s.activity_id for s in plan.skipped] == ["listening", "listening"]
    # Under-4 band: attempt goal [10, 20] -> 20, split evenly.
    assert [a.item_count for a in plan.activities] == [10, 10]


def test_plan_keeps_levels_and_skips_what_cant_run(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["traditional"]
    child = fake_child(ref)
    phrase = spec(bank, "t-phrase", GoalPick(kind="sound", phoneme_id="k"), level="phrase")
    iso = spec(bank, "t-iso", GoalPick(kind="sound", phoneme_id="s"), level="isolation")
    pattern = spec(bank, "t-pat", GoalPick(kind="pattern", process_id="fronting"))
    mastered = phrase.model_copy(update={"id": "t-done", "status": "mastered"})
    plan = plan_session(child, approach, [phrase, iso, pattern, mastered], bank)
    assert [(a.target_id, a.level) for a in plan.activities] == [("t-phrase", "phrase")]
    reasons = {s.target_id: s.reason for s in plan.skipped}
    # Plain words for the parent (TASK-30): what to record and where, no engine wording.
    assert "/s/" in reasons["t-iso"] and "on its own" in reasons["t-iso"]
    assert "Words & pictures" in reasons["t-iso"]
    assert "say_it" not in reasons["t-iso"] and "can't run" not in reasons["t-iso"]
    assert "pattern" in reasons["t-pat"]  # traditional takes sound targets only
    assert "t-done" not in reasons

    # With a recorded model of /s/ the isolation target is planned, still at isolation.
    model = RecordedModel(recording_key="zz-rec", level="isolation", phoneme_id="s", label="s")
    plan = plan_session(child, approach, [phrase, iso], bank, recorded_models=[model])
    assert [(a.target_id, a.level) for a in plan.activities] == [
        ("t-phrase", "phrase"),
        ("t-iso", "isolation"),
    ]


def test_build_rounds_follows_the_plan(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["minimal_pairs"]
    child = fake_child(ref, approach_id="minimal_pairs")
    target = spec(bank, "t1", GoalPick(kind="pattern", process_id="final_consonant_deletion"))
    plan = plan_session(child, approach, [target], bank)
    rounds = build_rounds(plan, child, {"t1": target}, bank, rng=random.Random(3))
    assert len(rounds) == 1
    assert rounds[0].activity_id == "minimal_pairs"
    assert len(rounds[0].items) == plan.activities[0].item_count


def test_entries_beyond_the_attempt_goal_are_reported(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["traditional"]
    child = fake_child(ref, age_months=40)  # attempt goal 20
    targets = [spec(bank, f"t{i}", GoalPick(kind="sound", phoneme_id="k")) for i in range(21)]
    plan = plan_session(child, approach, targets, bank)
    assert len(plan.activities) == 20
    assert [(s.target_id, s.activity_id) for s in plan.skipped] == [("t20", "say_it")]
    assert "attempt goal" in plan.skipped[0].reason


def test_empty_plan_says_why(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["traditional"]
    child = fake_child(ref)
    plan = plan_session(child, approach, [], bank)
    assert plan.activities == ()
    assert [(s.target_id, s.reason) for s in plan.skipped] == [(None, "no active targets")]
    pattern = spec(bank, "t-pat", GoalPick(kind="pattern", process_id="fronting"))
    plan = plan_session(child, approach, [pattern], bank)
    assert plan.activities == ()
    assert [s.target_id for s in plan.skipped] == ["t-pat"]
