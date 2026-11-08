"""The reference data shipped in content/ (SPEC.md section 5, TASK-2 acceptance criteria)."""

from collections import Counter

import pytest

from app.config import REPO_ROOT
from app.reference import Reference, load_reference

SHRIBERG = {
    "early": {"m", "b", "y", "n", "w", "d", "p", "h"},
    "middle": {"t", "ng", "k", "g", "f", "v", "ch", "jh"},
    "late": {"sh", "th_voiceless", "s", "z", "th_voiced", "l", "r", "zh"},
}

# SPEC.md 5.2, by id.
SPEC_PROCESSES = [
    "final_consonant_deletion",
    "initial_consonant_deletion",
    "fronting",
    "backing",
    "stopping",
    "cluster_reduction",
    "gliding",
    "weak_syllable_deletion",
    "deaffrication",
    "consonant_harmony",
    "vocalization",
    "prevocalic_voicing",
    "devoicing",
]

# Processes with no elimination age from a source we could cite: they ship with a null age and
# a review note saying why (SPEC 1.5), never an invented number.
UNSOURCED_PROCESSES = {
    "initial_consonant_deletion",
    "backing",
    "deaffrication",
    "vocalization",
}


@pytest.fixture(scope="module")
def ref() -> Reference:
    return load_reference(REPO_ROOT / "content")


def test_shipped_content_loads_clean(ref: Reference) -> None:
    assert ref.phonemes and ref.processes and ref.approaches and ref.words


def test_parent_facing_entries_have_plain_names(ref: Reference) -> None:
    # SPEC 5 / TASK-34.2: every process, approach and consonant has its everyday name, and it
    # differs from the clinical one where the clinical one is jargon.
    for entry in [*ref.processes.values(), *ref.approaches.values()]:
        assert entry.plain_name.strip(), entry.id
    for p in ref.phonemes.values():
        if p.kind == "consonant":
            assert p.plain_name and p.plain_name.strip(), p.id
            assert "/" not in p.plain_name, p.id
    assert ref.processes["fronting"].plain_name != ref.processes["fronting"].name
    assert ref.phonemes["th_voiceless"].plain_name == "th (as in thin)"


def test_every_process_says_what_a_parent_would_hear(ref: Reference) -> None:
    # SPEC 5.2 / TASK-34.3: plain_heard says what you would hear, with an example in brackets.
    for p in ref.processes.values():
        assert p.plain_heard.strip(), p.id
        assert p.plain_heard != p.name and p.plain_heard != p.plain_name, p.id
        assert "(" in p.plain_heard and p.plain_heard.endswith(")"), p.id
    assert ref.processes["fronting"].plain_heard == "Says t for k or d for g (tat for cat)"


def test_consonants_have_shriberg_groups_and_sourced_ages(ref: Reference) -> None:
    consonants = {p.id: p for p in ref.phonemes.values() if p.kind == "consonant"}
    assert set(consonants) == set().union(*SHRIBERG.values())
    for group, ids in SHRIBERG.items():
        for pid in ids:
            assert consonants[pid].shriberg == group, pid
    for p in consonants.values():
        assert "Crowe" in p.source and "Shriberg" in p.source, p.id
        assert p.mastery_age_months is not None or p.review.note, p.id


def test_mastery_age_is_when_the_crowe_mcleod_band_is_complete(ref: Reference) -> None:
    # Band 2;0-2;11 -> 36, 3;0-3;11 -> 48, 4;0-4;11 -> 60, 5;0-5;11 -> 72, 6;0-6;11 -> 84.
    expected = {"p": 36, "y": 48, "k": 48, "s": 60, "l": 60, "v": 60, "r": 72, "th_voiceless": 84}
    for pid, months in expected.items():
        p = ref.phonemes[pid]
        assert p.mastery_age_months == months, pid
        start = months // 12 - 1
        assert f"band {start};0-{start};11" in (p.review.note or ""), pid


def test_vowels_carry_no_norms(ref: Reference) -> None:
    vowels = [p for p in ref.phonemes.values() if p.kind == "vowel"]
    assert len(vowels) >= 15
    for v in vowels:
        assert v.mastery_age_months is None and v.shriberg is None, v.id


def test_every_clinical_entry_is_unreviewed_and_sourced(ref: Reference) -> None:
    entries = [*ref.phonemes.values(), *ref.processes.values(), *ref.approaches.values()]
    for entry in entries:
        assert entry.review.status == "unreviewed", entry.id
        assert entry.source.strip(), entry.id


@pytest.mark.parametrize("process_id", SPEC_PROCESSES)
def test_spec_process_is_present_with_sourced_age_or_noted_null(
    ref: Reference, process_id: str
) -> None:
    process = ref.processes[process_id]
    assert process.examples
    assert process.source.strip()
    if process_id in UNSOURCED_PROCESSES:
        assert process.elimination_age_months is None
        assert process.review.note and "No citable elimination age" in process.review.note
    else:
        assert process.elimination_age_months is not None
        assert process.elimination_age_months > 0
        assert "Bowen" in process.source


def test_all_spec_processes_ship(ref: Reference) -> None:
    assert set(ref.processes) == set(SPEC_PROCESSES)


def test_no_processes_beyond_the_spec_list(ref: Reference) -> None:
    assert set(ref.processes) <= set(SPEC_PROCESSES)


def test_approaches_match_spec_5_3(ref: Reference) -> None:
    accuracy = {
        "threshold": 0.8,
        "window_attempts": 20,
        "step_back_threshold": 0.3,
        "close_weight": 0.5,
    }
    expected = {
        "traditional": (("say_it", "listening"), ("say_it",), "accuracy", accuracy),
        "minimal_pairs": (
            ("minimal_pairs", "listening"),
            ("listening", "minimal_pairs"),
            "accuracy",
            accuracy,
        ),
        "cycles": (
            ("listening", "say_it"),
            ("listening", "say_it", "listening"),
            "time_based",
            {"rotate_every_sessions": 3, "probe_attempts": 5, "resolved_threshold": 0.8},
        ),
    }
    assert set(ref.approaches) == set(expected)
    for aid, (activities, template, scheduler_id, config) in expected.items():
        approach = ref.approaches[aid]
        assert approach.activities == activities, aid
        assert approach.session_template == template, aid
        assert approach.scheduler.id == scheduler_id, aid
        assert dict(approach.scheduler.config) == config, aid
        assert approach.target_kinds, aid


def test_age_defaults_match_spec_5_6(ref: Reference) -> None:
    bands = [b.model_dump() for b in ref.age_defaults]
    assert bands == [
        {
            "max_age_months": 47,
            "session_minutes": (3, 5),
            "attempt_goal": (10, 20),
            "show_text": False,
            "reward_every": 3,
            "visual_complexity": "simple",
            "listening_items": 6,
        },
        {
            "max_age_months": 59,
            "session_minutes": (5, 10),
            "attempt_goal": (20, 40),
            "show_text": False,
            "reward_every": 5,
            "visual_complexity": "game",
            "listening_items": 8,
        },
        {
            "max_age_months": None,
            "session_minutes": (10, 15),
            "attempt_goal": (30, 50),
            "show_text": "optional",
            "reward_every": 8,
            "visual_complexity": "game",
            "listening_items": 10,
        },
    ]


def test_carriers_cover_phrase_and_sentence(ref: Reference) -> None:
    levels = Counter(c.level for c in ref.carriers.values())
    assert levels["phrase"] >= 5
    assert levels["sentence"] >= 5


def test_word_bank_size_and_shape(ref: Reference) -> None:
    assert 150 <= len(ref.words) <= 300
    vowels = {p.id for p in ref.phonemes.values() if p.kind == "vowel"}
    for word in ref.words.values():
        assert word.source == "seed", word.id
        assert word.picture_key.startswith("emoji:"), word.id
        assert word.categories, word.id
        for syllable in word.ipa:
            # Hand-transcription sanity check: one vowel nucleus per syllable.
            assert sum(p in vowels for p in syllable) == 1, (word.id, syllable)


def test_word_pictures_are_distinct(ref: Reference) -> None:
    counts = Counter(w.picture_key for w in ref.words.values())
    assert [key for key, n in counts.items() if n > 1] == []


def test_pairs_file_is_present(ref: Reference) -> None:
    assert (REPO_ROOT / "content" / "pairs.yaml").is_file()
    assert len(ref.pairs) == 0  # hand-authored pairs: none yet


def test_export_reference_prints_norms_processes_and_approaches(ref: Reference) -> None:
    import subprocess
    import sys

    result = subprocess.run(
        [sys.executable, str(REPO_ROOT / "scripts" / "export_reference.py")],
        capture_output=True,
        text=True,
        check=True,
    )
    out = result.stdout
    for heading in ("## Consonant norms", "## Phonological processes", "## Treatment approaches"):
        assert heading in out
    assert "| th_voiceless | /θ/ | th (as in thin) |" in out
    assert "| s | /s/ | s | alveolar | fricative | no | late | 5;0 (60 mo) |" in out
    # Both forms of each name, so the SLP sees what parents see (SPEC 5, TASK-34.2).
    # And what a parent would hear for each process (TASK-34.3).
    assert (
        "| Velar fronting | Saying t for k and d for g | Says t for k or d for g (tat for cat) |"
        in out
    )
    assert "| Minimal pairs | Word pairs (key and tea) |" in out
    assert "Velar fronting" in out and "Crowe, K., & McLeod, S. (2020)" in out
    assert "unreviewed" in out
    # Unsourced processes show a blank age and their note, for the SLP to fill in.
    backing = next(line for line in out.splitlines() if line.startswith("| Backing |"))
    assert backing.startswith(
        "| Backing | Saying k for t and g for d | Says k for t or g for d (key for tea) |  |"
    )
    assert "No citable elimination age" in backing
