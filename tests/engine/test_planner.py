"""Stage 1 session planner (AC10, AC11)."""

import random

from app.children import supported_levels
from app.engine.goals import GoalPick, draft_target
from app.engine.inputs import RecentAttempt, RecordedModel, TargetSpec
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


def test_minimal_pairs_template_places_listening_first(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["minimal_pairs"]
    assert approach.session_template == ("listening", "minimal_pairs")
    child = fake_child(ref, approach_id="minimal_pairs")
    fronting = spec(bank, "t1", GoalPick(kind="pattern", process_id="final_consonant_deletion"))
    plan = plan_session(child, approach, [fronting], bank)
    assert [a.activity_id for a in plan.activities] == ["listening", "minimal_pairs"]
    assert plan.skipped == ()
    assert plan.attempt_goal == child.settings.attempt_goal[1]
    assert plan.time_limit_minutes == child.settings.session_minutes[1]
    # Listening has its own item count; the attempt goal goes to the scored entries only.
    listening, pairs = plan.activities
    assert listening.item_count == child.settings.listening_items
    assert pairs.item_count == plan.attempt_goal


def test_cycles_template_bombards_before_and_after_each_target(
    ref: Reference, bank: WordBank
) -> None:
    approach = ref.approaches["cycles"]
    assert approach.session_template == ("listening", "say_it", "listening")
    child = fake_child(ref, age_months=40, approach_id="cycles")
    assert child.settings.listening_items == 6  # under-4 band
    t1 = spec(bank, "t1", GoalPick(kind="pattern", process_id="fronting"))
    t2 = spec(bank, "t2", GoalPick(kind="pattern", process_id="stopping"))
    plan = plan_session(child, approach, [t1, t2], bank)
    assert [(a.activity_id, a.target_id, a.item_count) for a in plan.activities] == [
        # Each listening slot's words are shared by the targets in it (6 / 2 each);
        # the attempt goal [10, 20] -> 20 is split over the say-it entries only.
        ("listening", "t1", 3),
        ("say_it", "t1", 10),
        ("listening", "t1", 3),
        ("listening", "t2", 3),
        ("say_it", "t2", 10),
        ("listening", "t2", 3),
    ]
    assert plan.skipped == ()
    scored = [a for a in plan.activities if a.activity_id != "listening"]
    assert sum(a.item_count for a in scored) == plan.attempt_goal


def test_listening_gives_each_target_at_least_one_word(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["minimal_pairs"]
    child = fake_child(ref, approach_id="minimal_pairs")
    child = child.model_copy(
        update={"settings": child.settings.model_copy(update={"listening_items": 1})}
    )
    targets = [
        spec(bank, "t1", GoalPick(kind="pattern", process_id="final_consonant_deletion")),
        spec(bank, "t2", GoalPick(kind="pattern", process_id="fronting")),
    ]
    plan = plan_session(child, approach, targets, bank)
    counts = [(a.target_id, a.item_count) for a in plan.activities if a.activity_id == "listening"]
    assert counts == [("t1", 1), ("t2", 1)]


def test_listening_shares_the_remainder_of_its_words(ref: Reference, bank: WordBank) -> None:
    """TASK-11 fix round 1 (SPEC 9.3): a slot plays all listening_items words; the remainder
    goes to the first targets (8 over 3 is 3, 3, 2), as the attempt goal's split does."""
    approach = ref.approaches["cycles"]
    child = fake_child(ref, approach_id="cycles")
    assert child.settings.listening_items == 8  # 4-to-5 band
    targets = [
        spec(bank, "t1", GoalPick(kind="pattern", process_id="fronting")),
        spec(bank, "t2", GoalPick(kind="pattern", process_id="stopping")),
        spec(bank, "t3", GoalPick(kind="pattern", process_id="final_consonant_deletion")),
    ]
    plan = plan_session(child, approach, targets, bank)
    listening = [
        (a.target_id, a.item_count) for a in plan.activities if a.activity_id == "listening"
    ]
    # Two slots (opening and closing), each 3 + 3 + 2 = 8.
    assert listening == [("t1", 3), ("t1", 3), ("t2", 3), ("t2", 3), ("t3", 2), ("t3", 2)]


def test_no_listening_for_a_target_with_no_scored_practice(ref: Reference, bank: WordBank) -> None:
    """A target whose say-it can't run (isolation, no model) gets no bombardment either, so a
    session is never only listening; the say-it skip says why."""
    approach = ref.approaches["cycles"]
    child = fake_child(ref, approach_id="cycles")
    iso = spec(bank, "t-iso", GoalPick(kind="pattern", process_id="fronting"), level="isolation")
    plan = plan_session(child, approach, [iso], bank)
    assert plan.activities == ()
    assert [(s.activity_id, s.target_id, s.code) for s in plan.skipped] == [
        ("say_it", "t-iso", "needs_recording")
    ]
    word = spec(bank, "t-word", GoalPick(kind="pattern", process_id="stopping"))
    plan = plan_session(child, approach, [iso, word], bank)
    assert {a.target_id for a in plan.activities} == {"t-word"}


def test_build_rounds_makes_listening_rounds(ref: Reference, bank: WordBank) -> None:
    approach = ref.approaches["cycles"]
    child = fake_child(ref, approach_id="cycles")
    target = spec(bank, "t1", GoalPick(kind="pattern", process_id="fronting"))
    plan = plan_session(child, approach, [target], bank)
    rounds = build_rounds(plan, child, {"t1": target}, bank, rng=random.Random(3))
    assert [r.activity_id for r in rounds] == ["listening", "say_it", "listening"]
    for rnd, entry in zip(rounds, plan.activities, strict=True):
        assert len(rnd.items) <= entry.item_count
    assert len(rounds[1].items) == plan.attempt_goal


def test_exposures_are_not_recent_use(ref: Reference, bank: WordBank) -> None:
    """Hearing a word in listening doesn't push it back in say-it's word rotation."""
    approach = ref.approaches["traditional"]
    child = fake_child(ref)
    target = spec(bank, "t1", GoalPick(kind="sound", phoneme_id="k"))
    target = target.model_copy(
        update={"words": tuple(w for w in target.words if w.word_id in ("key", "cat"))}
    )
    plan = plan_session(child, approach, [target], bank)
    plan = plan.model_copy(
        update={"activities": (plan.activities[0].model_copy(update={"item_count": 1}),)}
    )
    heard = tuple(
        RecentAttempt(target_id="t1", word_id="key", activity_id="listening", result=None)
        for _ in range(3)
    )
    said = (RecentAttempt(target_id="t1", word_id="cat", activity_id="say_it", result="correct"),)
    for seed in range(10):
        rounds = build_rounds(
            plan, child, {"t1": target}, bank, recent=heard + said, rng=random.Random(seed)
        )
        assert rounds[0].items[0].word_id == "key"


def test_listening_does_not_make_a_level_runnable(ref: Reference) -> None:
    """Listening plays words at any level, but practises none (SPEC 9.3)."""
    assert supported_levels(ref.approaches["minimal_pairs"]) == {"word"}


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
    assert [r.activity_id for r in rounds] == ["listening", "minimal_pairs"]
    assert len(rounds[1].items) == plan.activities[1].item_count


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
