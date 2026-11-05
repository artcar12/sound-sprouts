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

# Processes with no elimination age from a source we could cite: kept out of processes.yaml
# (content/pending/processes_unsourced.yaml holds their text) and reported to the coordinator
# rather than given an invented number. Remove from this set once sourced.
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


def test_consonants_have_shriberg_groups_and_sourced_ages(ref: Reference) -> None:
    consonants = {p.id: p for p in ref.phonemes.values() if p.kind == "consonant"}
    assert set(consonants) == set().union(*SHRIBERG.values())
    for group, ids in SHRIBERG.items():
        for pid in ids:
            assert consonants[pid].shriberg == group, pid
    for p in consonants.values():
        assert "Crowe" in p.source and "Shriberg" in p.source, p.id
        assert p.mastery_age_months is not None or p.review.note, p.id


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


@pytest.mark.parametrize(
    "process_id",
    [
        pytest.param(
            pid,
            marks=pytest.mark.xfail(
                strict=True, reason="no citable elimination age; reported to the coordinator"
            ),
        )
        if pid in UNSOURCED_PROCESSES
        else pid
        for pid in SPEC_PROCESSES
    ],
)
def test_spec_process_is_present_with_sourced_elimination_age(
    ref: Reference, process_id: str
) -> None:
    process = ref.processes[process_id]
    assert process.elimination_age_months > 0
    assert process.examples
    assert process.source.strip()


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
        },
        {
            "max_age_months": 59,
            "session_minutes": (5, 10),
            "attempt_goal": (20, 40),
            "show_text": False,
            "reward_every": 5,
            "visual_complexity": "game",
        },
        {
            "max_age_months": None,
            "session_minutes": (10, 15),
            "attempt_goal": (30, 50),
            "show_text": "optional",
            "reward_every": 8,
            "visual_complexity": "game",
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


def test_pending_processes_match_the_unsourced_list() -> None:
    import yaml

    pending = REPO_ROOT / "content" / "pending" / "processes_unsourced.yaml"
    entries = yaml.safe_load(pending.read_text(encoding="utf-8"))
    assert {e["id"] for e in entries} == UNSOURCED_PROCESSES
    assert all("elimination_age_months" not in e for e in entries)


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
    assert "| th_voiceless | /θ/ |" in out
    assert "Velar fronting" in out and "Crowe, K., & McLeod, S. (2020)" in out
    assert "unreviewed" in out
    assert "Backing" in out  # unsourced processes are listed for the SLP
