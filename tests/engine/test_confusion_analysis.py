"""Confusion log analysis, the deterministic parts (SPEC 12 steps 1, 3, 4; TASK-10).

Pure functions on fixed label data: no LLM, no database. Words and entries are invented.
"""

import pytest

from app.engine.cmudict import DictLookup
from app.engine.confusion import (
    EntryLabels,
    ProcessCount,
    SubstitutionCount,
    count_patterns,
    inconsistent_words,
    meant_transcription,
    normalise,
    suggest_targets,
    word_key,
)

ORDER = ["final_consonant_deletion", "fronting", "stopping", "cluster_reduction", "gliding"]


def lab(entry_id: int, subs: list[tuple[str, str | None]], *pids: str) -> EntryLabels:
    return EntryLabels(entry_id=entry_id, substitutions=tuple(subs), process_ids=pids)


LABELS = [
    lab(1, [("k", "t"), ("k", "t")], "fronting"),  # cookie / tootie
    lab(2, [("k", "t")], "fronting"),  # car / tar
    lab(3, [("g", "d")], "fronting"),  # go / do
    lab(4, [("s", "t")], "stopping"),  # sun / tun
    lab(5, [("f", "p")], "stopping"),  # fish / pish
    lab(6, [("s", None)], "cluster_reduction", "cluster_reduction"),  # spoon / poon
    lab(7, [("r", "w")], "gliding"),  # rabbit / wabbit
    lab(
        8,
        [],
    ),  # not explained
]


# --- normalising and step 1 -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("typed", "norm", "key"),
    [
        ("Cookie!", "cookie", "cookie"),
        ("  Teddy-Bear ", "teddy bear", "teddy bear"),
        ("Don\u2019t", "don't", "dont"),
        ("'quoted'", "quoted", "quoted"),
        ("a  big   dog.", "a big dog", "a big dog"),
        ("?!", "", ""),
    ],
)
def test_normalise(typed: str, norm: str, key: str) -> None:
    assert normalise(typed) == norm
    assert word_key(typed) == key


def test_meant_transcription_bank_then_cmudict_then_unmapped() -> None:
    bank = {"cookie": (("k", "uh"), ("k", "iy")), "teddy bear": (("t", "eh"), ("d", "iy"))}
    lookup = DictLookup({"biscuit": ["B IH1 S K AH0 T"], "big": ["B IH1 G"], "dog": ["D AO1 G"]})
    assert meant_transcription("Cookie!", bank, lookup) == bank["cookie"]
    assert meant_transcription("Teddy-bear", bank, None) == bank["teddy bear"]
    assert meant_transcription("BISCUIT", bank, lookup) == (("b", "ih"), ("s", "k", "ax", "t"))
    assert meant_transcription("big dog", bank, lookup) == (("b", "ih", "g"), ("d", "ao", "g"))
    # Unknown to both, unknown part of a phrase, no dictionary at all, nothing typed.
    assert meant_transcription("zzfakeword", bank, lookup) is None
    assert meant_transcription("big zzfake", bank, lookup) is None
    assert meant_transcription("biscuit", bank, None) is None
    assert meant_transcription("!!", bank, lookup) is None


def test_bad_dictionary_line_is_unknown_not_a_crash() -> None:
    assert meant_transcription("odd", {}, DictLookup({"odd": ["XX1 D"]})) is None


# --- step 3: counting and ranking --------------------------------------------------------------


def test_counts_per_process_and_substitution() -> None:
    processes, subs = count_patterns(LABELS, ORDER)
    assert [(p.process_id, p.entries) for p in processes] == [
        ("fronting", 3),
        ("stopping", 2),
        ("cluster_reduction", 1),  # the id repeated in entry 6 counts once
        ("gliding", 1),
    ]
    fronting = processes[0]
    assert fronting.entry_ids == [1, 2, 3]
    assert fronting.instances == 4
    # "fronting: 3 entries, mostly /k/ -> /t/"
    assert fronting.substitutions[0] == SubstitutionCount(
        from_phoneme="k", to_phoneme="t", entries=2, instances=3
    )
    assert subs[0] == SubstitutionCount(from_phoneme="k", to_phoneme="t", entries=2, instances=3)
    assert SubstitutionCount(from_phoneme="s", to_phoneme=None, entries=1, instances=1) in subs
    assert sum(s.entries for s in subs) == 7  # k->t in two entries; entry 8 had none


def test_ties_break_by_instances_then_reference_order() -> None:
    labels = [
        lab(1, [("r", "w")], "gliding"),
        lab(2, [("s", "t")], "stopping"),
        lab(3, [("k", "t"), ("k", "t")], "fronting"),
    ]
    processes, _ = count_patterns(labels, ORDER)
    # All explain one entry; fronting has two instances; stopping is before gliding in ORDER.
    assert [p.process_id for p in processes] == ["fronting", "stopping", "gliding"]
    assert count_patterns(list(reversed(labels)), ORDER)[0] == processes  # order-free


def test_unknown_process_ranks_after_known_ties_and_empty_input() -> None:
    labels = [lab(1, [], "made_up"), lab(2, [], "gliding")]
    assert [p.process_id for p in count_patterns(labels, ORDER)[0]] == ["gliding", "made_up"]
    assert count_patterns([], ORDER) == ([], [])


# --- step 4: inconsistency threshold ----------------------------------------------------------


def entries(meant: str, *heard: str) -> list[tuple[str, str]]:
    return [(meant, h) for h in heard]


def test_below_threshold_no_flag() -> None:
    assert inconsistent_words(entries("cookie", "tootie", "tookie"), 3) == []


def test_at_threshold_flags() -> None:
    found = inconsistent_words(entries("cookie", "tootie", "tookie", "cootie"), 3)
    assert [(w.meant, w.heard_forms, w.entries) for w in found] == [
        ("cookie", ["cootie", "tookie", "tootie"], 3)
    ]


def test_above_threshold_flags_and_orders_by_forms() -> None:
    log = entries("cookie", "tootie", "tookie", "cootie", "doodie") + entries(
        "spoon", "poon", "boon", "foon"
    )
    found = inconsistent_words(log, 3)
    assert [(w.meant, len(w.heard_forms)) for w in found] == [("cookie", 4), ("spoon", 3)]


def test_repeats_of_one_heard_form_are_consistent() -> None:
    log = entries("cookie", "tootie", "tootie", "tootie", "tootie")
    assert inconsistent_words(log, 2) == []


def test_normalisation_merges_meant_words_and_heard_forms() -> None:
    log = [
        ("Cookie", "tootie"),
        ("cookie!", "Tootie."),  # same form as the first
        (" COOKIE ", "tookie"),
        ("cookie", "too-kie"),  # "too kie" is a different form from "tookie"
    ]
    found = inconsistent_words(log, 3)
    assert [(w.meant, w.heard_forms, w.entries) for w in found] == [
        ("cookie", ["too kie", "tookie", "tootie"], 4)
    ]
    assert inconsistent_words(log[:3], 3) == []  # two forms only
    assert inconsistent_words([("don't", "dote"), ("dont", "dough"), ("Don\u2019t", "dote")], 2)


def test_threshold_is_a_parameter() -> None:
    log = entries("car", "tar", "dar")
    assert inconsistent_words(log, 2) and not inconsistent_words(log, 3)


# --- suggestions -------------------------------------------------------------------------------

CONSONANTS = {"k", "t", "g", "d", "s", "f", "p", "r", "w"}


def test_suggestions_follow_ranking_for_pattern_approaches() -> None:
    processes, _ = count_patterns(LABELS, ORDER)
    out = suggest_targets(processes, ["pattern", "sound", "sound_position"], CONSONANTS)
    assert [(s.rank, s.process_id, s.entries) for s in out][:2] == [
        (1, "fronting", 3),
        (2, "stopping", 2),
    ]
    assert out[0].pick is not None and out[0].pick.kind == "pattern"
    assert out[0].pick.process_id == "fronting"


def test_sound_only_approach_gets_the_most_changed_consonant() -> None:
    processes, _ = count_patterns(LABELS, ORDER)
    out = suggest_targets(processes, ["sound", "sound_position"], CONSONANTS)
    assert [(s.process_id, s.pick and s.pick.phoneme_id) for s in out] == [
        ("fronting", "k"),
        ("stopping", "f"),  # one entry each: "f" sorts before "s"
        ("cluster_reduction", "s"),
        ("gliding", "r"),
    ]
    assert all(s.pick is None or s.pick.kind == "sound" for s in out)


def test_no_pick_when_nothing_practisable() -> None:
    vowel_only = ProcessCount(
        process_id="weak_syllable_deletion",
        entries=1,
        entry_ids=[1],
        instances=1,
        substitutions=[
            SubstitutionCount(from_phoneme="ax", to_phoneme=None, entries=1, instances=1)
        ],
    )
    assert suggest_targets([vowel_only], ["sound"], CONSONANTS)[0].pick is None
    assert suggest_targets([vowel_only], ["sound_position"], CONSONANTS)[0].pick is None
