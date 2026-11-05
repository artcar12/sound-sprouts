"""Age-norm flags (AC6, section 20) and goals from lists (AC5)."""

from collections.abc import Callable
from datetime import date

import pytest
from pydantic import ValidationError

from app.engine.goals import (
    GoalError,
    GoalPick,
    draft_goal_from_lists,
    draft_target,
    phoneme_flag,
    process_flag,
)
from app.engine.inputs import age_in_months
from app.engine.phonology import has_sound, occurrences
from app.engine.wordbank import WordBank
from app.reference import Reference
from app.reference.models import Review, Word

# --- Age-norm flags ----------------------------------------------------------------------------


def test_age_in_months() -> None:
    # Testy McTestface, born on a made-up date.
    dob = date(2020, 3, 15)
    assert age_in_months(dob, date(2024, 3, 14)) == 47
    assert age_in_months(dob, date(2024, 3, 15)) == 48
    assert age_in_months(dob, date(2024, 4, 1)) == 48


@pytest.mark.parametrize(
    ("age", "kind"),
    [(59, "typical_for_age"), (60, "beyond_typical"), (75, "beyond_typical")],
)
def test_phoneme_flag_younger_at_older(ref: Reference, age: int, kind: str) -> None:
    s = ref.phonemes["s"]
    assert s.mastery_age_months == 60
    flag = phoneme_flag(s, age)
    assert flag is not None
    assert (flag.kind, flag.norm, flag.norm_age_months, flag.child_age_months) == (
        kind,
        "mastery",
        60,
        age,
    )


@pytest.mark.parametrize(
    ("age", "kind"),
    [(41, "typical_for_age"), (42, "beyond_typical"), (50, "beyond_typical")],
)
def test_process_flag_younger_at_older(ref: Reference, age: int, kind: str) -> None:
    flag = process_flag(ref.processes["fronting"], age)
    assert flag is not None and flag.kind == kind and flag.norm == "elimination"


def test_null_age_gives_no_flag(ref: Reference) -> None:
    assert ref.processes["backing"].elimination_age_months is None
    assert process_flag(ref.processes["backing"], 52) is None
    vowel = ref.phonemes["iy"]
    assert phoneme_flag(vowel, 52) is None


def test_flag_carries_review_status(ref: Reference) -> None:
    flag = phoneme_flag(ref.phonemes["s"], 52)
    assert flag is not None and flag.review_status == "unreviewed"
    assert flag.review_note == ref.phonemes["s"].review.note
    reviewed = ref.processes["fronting"].model_copy(
        update={"review": Review(status="reviewed", reviewer="child's SLP")}
    )
    flag = process_flag(reviewed, 52)
    assert flag is not None and flag.review_status == "reviewed"


def test_flags_are_recomputed_per_call(ref: Reference, bank: WordBank) -> None:
    pick = GoalPick(kind="sound", phoneme_id="s")
    young = draft_target(bank, pick, age_months=50)
    older = draft_target(bank, pick, age_months=61)
    assert young.flags[0].kind == "typical_for_age"
    assert older.flags[0].kind == "beyond_typical"


# --- Goals from lists ---------------------------------------------------------------------------


def test_pattern_goal(ref: Reference, bank: WordBank) -> None:
    target = draft_target(bank, GoalPick(kind="pattern", process_id="fronting"), age_months=52)
    words = {w.word_id for w in target.words if w.role == "target"}
    assert {"key", "cat", "goat", "ring"} <= words
    assert "tea" not in words
    for w in words:
        assert {o.phoneme for o in occurrences(ref.words[w], ref)} & {"k", "g", "ng"}, w
    assert {(p.word_a, p.word_b) for p in target.pair_sets} == {("key", "tea")}
    contrast_rows = [w for w in target.words if w.role == "contrast"]
    assert [(w.word_id, w.pair_set_id) for w in contrast_rows] == [("tea", target.pair_sets[0].id)]
    assert target.flags[0].source_id == "fronting"


def test_sound_goal_includes_vocalic_r(bank: WordBank) -> None:
    target = draft_target(bank, GoalPick(kind="sound", phoneme_id="r"), age_months=52)
    words = {w.word_id for w in target.words}
    assert {"rock", "car", "bird", "tiger"} <= words


def test_sound_position_goal(ref: Reference, bank: WordBank) -> None:
    pick = GoalPick(kind="sound_position", phoneme_id="s", position="initial", in_cluster=False)
    target = draft_target(bank, pick, age_months=52)
    words = {w.word_id for w in target.words if w.role == "target"}
    assert "sun" in words and "star" not in words and "bus" not in words
    for w in words:
        assert has_sound(ref.words[w], ref, "s", "initial", in_cluster=False)
    clusters = draft_target(
        bank,
        GoalPick(kind="sound_position", phoneme_id="s", position="initial", in_cluster=True),
        age_months=52,
    )
    assert "star" in {w.word_id for w in clusters.words}


def test_interests_come_first(bank: WordBank) -> None:
    pick = GoalPick(kind="sound", phoneme_id="k")
    plain = draft_target(bank, pick, age_months=52)
    themed = draft_target(bank, pick, age_months=52, interests=["Vehicles"])
    assert {w.word_id for w in plain.words} == {w.word_id for w in themed.words}
    first = themed.words[0].word_id
    assert "vehicles" in bank.get(first).categories


def test_min_age_filters_words(ref: Reference, word: Callable[..., Word]) -> None:
    hard = word("hw:kite2", [["k", "ay", "t"]]).model_copy(update={"min_age_months": 60})
    bank = WordBank(ref, [hard])
    pick = GoalPick(kind="sound", phoneme_id="k")
    assert "hw:kite2" not in {w.word_id for w in draft_target(bank, pick, 52).words}
    assert "hw:kite2" in {w.word_id for w in draft_target(bank, pick, 60).words}


def test_unpicturable_words_are_left_out_and_listed(
    ref: Reference, word: Callable[..., Word]
) -> None:
    nopic = word("hw:kazoo", [["k", "ax"], ["z", "uw"]], picture_key="upload:zz-none")
    bank = WordBank(ref, [nopic])
    goal = draft_goal_from_lists(bank, [GoalPick(kind="sound", phoneme_id="k")], 52)
    assert "hw:kazoo" not in {w.word_id for w in goal.targets[0].words}
    assert goal.unpicturable_words == ("hw:kazoo",)


def test_processes_without_substitutions_still_get_words(bank: WordBank) -> None:
    wsd = draft_target(bank, GoalPick(kind="pattern", process_id="weak_syllable_deletion"), 52)
    assert "banana" in {w.word_id for w in wsd.words} and not wsd.pair_sets
    harmony = draft_target(bank, GoalPick(kind="pattern", process_id="consonant_harmony"), 52)
    words = {w.word_id for w in harmony.words}
    assert {"dog", "cup"} <= words and "bee" not in words
    assert not harmony.pair_sets


def test_bad_picks_are_rejected(bank: WordBank) -> None:
    with pytest.raises(ValidationError):
        GoalPick(kind="pattern", phoneme_id="s")
    with pytest.raises(ValidationError):
        GoalPick(kind="sound_position", phoneme_id="s")
    with pytest.raises(GoalError, match="vowel"):
        draft_target(bank, GoalPick(kind="sound", phoneme_id="iy"), 52)
    with pytest.raises(GoalError, match="unknown process"):
        draft_target(bank, GoalPick(kind="pattern", process_id="zz_fake"), 52)
