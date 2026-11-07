"""Reference cross-checks against obviously fake fixtures (SPEC.md sections 5 and 20, TASK-2).

Each broken case copies the valid fake fixture in tests/fixtures/reference/minimal into a temp
dir, breaks exactly one thing, and asserts that loading fails with a message naming the file and
the entry.
"""

import shutil
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlmodel import SQLModel

from app.config import Settings
from app.main import create_app
from app.reference import ReferenceDataError, load_reference

MINIMAL = Path(__file__).resolve().parent.parent / "fixtures" / "reference" / "minimal"

Entries = list[dict[str, Any]]


@pytest.fixture
def content(tmp_path: Path) -> Path:
    target = tmp_path / "content"
    shutil.copytree(MINIMAL, target)
    return target


def edit(content: Path, rel: str, change: Callable[[Entries], None]) -> None:
    path = content / rel
    entries = yaml.safe_load(path.read_text(encoding="utf-8"))
    change(entries)
    path.write_text(yaml.safe_dump(entries, allow_unicode=True, sort_keys=False), encoding="utf-8")


def by_id(entries: Entries, entry_id: str) -> dict[str, Any]:
    return next(e for e in entries if e.get("id") == entry_id)


def test_minimal_fixture_loads(content: Path) -> None:
    ref = load_reference(content)
    assert set(ref.phonemes) == {"k", "t", "s", "iy"}
    assert set(ref.words) == {"fakekee", "faketee"}
    # The file stem is the word's first category.
    assert ref.words["faketee"].categories == ("fakethings", "fakeextra")
    assert ref.class_members("velar") == frozenset({"k"})
    assert ref.carriers["fake_sentence"].phonemes == frozenset({"k", "iy", "s"})
    assert ref.approaches["fake_cycles"].scheduler.id == "time_based"
    # A vowel may leave out plain_name and shows as /ipa/; a missing plain description falls
    # back to the description in the UI (SPEC 5).
    assert ref.phonemes["iy"].plain_name is None
    assert ref.phonemes["iy"].display_plain_name == "/i/"
    assert ref.phonemes["k"].display_plain_name == "fake k"
    assert ref.processes["fake_fronting"].plain_description is None


def test_null_elimination_age_with_a_note_loads(content: Path) -> None:
    def change(entries: Entries) -> None:
        entry = by_id(entries, "fake_fronting")
        entry["elimination_age_months"] = None
        entry["review"] = {"status": "unreviewed", "note": "fake fixture: no sourced age"}

    edit(content, "processes.yaml", change)
    assert load_reference(content).processes["fake_fronting"].elimination_age_months is None


def _set(entry_id: str, field: str, value: Any) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        by_id(entries, entry_id)[field] = value

    return change


def _drop(entry_id: str, field: str) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        del by_id(entries, entry_id)[field]

    return change


def _set_sub(entry_id: str, index: int, field: str, value: Any) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        by_id(entries, entry_id)["substitutions"][index][field] = value

    return change


def _set_band(index: int, field: str, value: Any) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        entries[index][field] = value

    return change


def _insert_band_before_last(max_age_months: int) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        band = dict(entries[0], max_age_months=max_age_months)
        entries.insert(len(entries) - 1, band)

    return change


def _append(entry: dict[str, Any]) -> Callable[[Entries], None]:
    def change(entries: Entries) -> None:
        entries.append(entry)

    return change


FAKE_VOWEL = {
    "kind": "vowel",
    "ipa": "x",
    "place": None,
    "manner": None,
    "voiced": True,
    "shriberg": None,
    "mastery_age_months": None,
    "source": "FAKE fixture source, tests only",
    "review": {"status": "unreviewed", "note": "fake"},
}


# (case id, file, change, substrings the error must contain)
BROKEN_CASES: list[tuple[str, str, Callable[[Entries], None], list[str]]] = [
    (
        "unknown phoneme in word",
        "words/fakethings.yaml",
        _set("fakekee", "ipa", [["k", "zz_fake"]]),
        ["words/fakethings.yaml", "fakekee", "zz_fake"],
    ),
    (
        "unknown phoneme in substitution",
        "processes.yaml",
        _set_sub("fake_fronting", 0, "to", "zz_fake"),
        ["processes.yaml", "fake_fronting", "zz_fake"],
    ),
    (
        "unknown class in substitution",
        "processes.yaml",
        _set_sub("fake_fronting", 0, "from", "zz_fake_class"),
        ["processes.yaml", "fake_fronting", "zz_fake_class"],
    ),
    (
        "unknown phoneme in pair contrast",
        "pairs.yaml",
        _set("fakekee_faketee", "contrast", {"from": "zz_fake", "to": "t"}),
        ["pairs.yaml", "fakekee_faketee", "zz_fake"],
    ),
    (
        "unknown word in pair",
        "pairs.yaml",
        _set("fakekee_faketee", "word_b", "zz_fake_word"),
        ["pairs.yaml", "fakekee_faketee", "zz_fake_word"],
    ),
    (
        "unknown process in pair",
        "pairs.yaml",
        _set("fakekee_faketee", "process_id", "zz_fake_process"),
        ["pairs.yaml", "fakekee_faketee", "zz_fake_process"],
    ),
    (
        "unknown phoneme in carrier",
        "carriers.yaml",
        _set("fake_phrase", "ipa", [["zz_fake"]]),
        ["carriers.yaml", "fake_phrase", "zz_fake"],
    ),
    (
        "session template activity not allowed by approach",
        "approaches.yaml",
        _set("fake_traditional", "session_template", ["minimal_pairs"]),
        ["approaches.yaml", "fake_traditional", "minimal_pairs"],
    ),
    (
        "unknown scheduler id",
        "approaches.yaml",
        _set("fake_traditional", "scheduler", {"id": "zz_fake_scheduler", "config": {}}),
        ["approaches.yaml", "fake_traditional", "zz_fake_scheduler"],
    ),
    (
        "invalid scheduler config",
        "approaches.yaml",
        _set(
            "fake_cycles",
            "scheduler",
            {"id": "time_based", "config": {"rotate_every_sessions": 0, "probe_attempts": 5}},
        ),
        ["approaches.yaml", "fake_cycles", "time_based", "rotate_every_sessions"],
    ),
    (
        "accuracy config for a time-based scheduler",
        "approaches.yaml",
        _set(
            "fake_cycles",
            "scheduler",
            {"id": "time_based", "config": {"threshold": 0.8}},
        ),
        ["approaches.yaml", "fake_cycles", "threshold"],
    ),
    (
        "missing review block on a phoneme",
        "phonemes.yaml",
        _drop("k", "review"),
        ["phonemes.yaml", "'k'", "review"],
    ),
    (
        "missing review block on a process",
        "processes.yaml",
        _drop("fake_fronting", "review"),
        ["processes.yaml", "fake_fronting", "review"],
    ),
    (
        "missing review block on an approach",
        "approaches.yaml",
        _drop("fake_cycles", "review"),
        ["approaches.yaml", "fake_cycles", "review"],
    ),
    (
        "missing source on a phoneme",
        "phonemes.yaml",
        _drop("t", "source"),
        ["phonemes.yaml", "'t'", "source"],
    ),
    (
        "process without an elimination age",
        "processes.yaml",
        _drop("fake_fronting", "elimination_age_months"),
        ["processes.yaml", "fake_fronting", "elimination_age_months"],
    ),
    (
        "null elimination age without a review note",
        "processes.yaml",
        _set("fake_fronting", "elimination_age_months", None),
        ["processes.yaml", "fake_fronting", "elimination_age_months", "note"],
    ),
    (
        "null mastery age without a review note",
        "phonemes.yaml",
        _set("s", "review", {"status": "unreviewed"}),
        ["phonemes.yaml", "'s'", "note"],
    ),
    (
        "vowel with a norm",
        "phonemes.yaml",
        _set("iy", "mastery_age_months", 30),
        ["phonemes.yaml", "'iy'", "vowel"],
    ),
    (
        "unknown review status",
        "processes.yaml",
        _set("fake_fronting", "review", {"status": "zz_fake_status"}),
        ["processes.yaml", "fake_fronting", "status"],
    ),
    (
        "duplicate word id",
        "words/fakethings.yaml",
        _set("faketee", "id", "fakekee"),
        ["words/fakethings.yaml", "fakekee", "duplicate"],
    ),
    (
        "carrier without a blank",
        "carriers.yaml",
        _set("fake_phrase", "template", "tee"),
        ["carriers.yaml", "fake_phrase", "___"],
    ),
    (
        "household word in content pairs",
        "pairs.yaml",
        _set("fakekee_faketee", "word_b", "hw:zz_fake_household_word"),
        ["pairs.yaml", "fakekee_faketee", "hw:zz_fake_household_word"],
    ),
    (
        "phoneme id clashes with a class name",
        "phonemes.yaml",
        _append({"id": "velar", **FAKE_VOWEL}),
        ["phonemes.yaml", "'velar'", "clashes"],
    ),
    (
        "class with no member phonemes",
        "processes.yaml",
        _set_sub("fake_fronting", 0, "from", "glottal"),
        ["processes.yaml", "fake_fronting", "'glottal'", "no phonemes"],
    ),
    (
        "null max age on a band that is not last",
        "age_defaults.yaml",
        _set_band(0, "max_age_months", None),
        ["age_defaults.yaml", "entry 1", "only the last band"],
    ),
    (
        "band max ages not increasing",
        "age_defaults.yaml",
        _insert_band_before_last(40),
        ["age_defaults.yaml", "entry 2", "greater than the band before"],
    ),
    (
        "band range low above high",
        "age_defaults.yaml",
        _set_band(0, "session_minutes", [5, 1]),
        ["age_defaults.yaml", "entry 1", "session_minutes"],
    ),
    (
        "consonant without place",
        "phonemes.yaml",
        _set("k", "place", None),
        ["phonemes.yaml", "'k'", "place and manner"],
    ),
    # TASK-34.2: plain forms are required where parents see a name (SPEC 5).
    (
        "process without a plain name",
        "processes.yaml",
        _drop("fake_fronting", "plain_name"),
        ["processes.yaml", "fake_fronting", "plain_name"],
    ),
    (
        "approach without a plain name",
        "approaches.yaml",
        _drop("fake_cycles", "plain_name"),
        ["approaches.yaml", "fake_cycles", "plain_name"],
    ),
    (
        "consonant without a plain name",
        "phonemes.yaml",
        _drop("k", "plain_name"),
        ["phonemes.yaml", "'k'", "plain_name"],
    ),
    # TASK-34.3: what a parent would hear, the plain label on the "What did you hear?" panel.
    (
        "process without a plain heard label",
        "processes.yaml",
        _drop("fake_fronting", "plain_heard"),
        ["processes.yaml", "fake_fronting", "plain_heard"],
    ),
    (
        "empty plain heard label",
        "processes.yaml",
        _set("fake_fronting", "plain_heard", ""),
        ["processes.yaml", "fake_fronting", "plain_heard"],
    ),
    (
        "empty plain name on a process",
        "processes.yaml",
        _set("fake_fronting", "plain_name", ""),
        ["processes.yaml", "fake_fronting", "plain_name"],
    ),
    (
        "word syllable without a vowel",
        "words/fakethings.yaml",
        _set("fakekee", "ipa", [["k"], ["t", "iy"]]),
        ["words/fakethings.yaml", "fakekee", "syllable 1", "0 vowels"],
    ),
    (
        "household source on a content word",
        "words/fakethings.yaml",
        _set("faketee", "source", "household"),
        ["words/fakethings.yaml", "faketee", "seed"],
    ),
]


@pytest.mark.parametrize(
    ("rel", "change", "expected"),
    [pytest.param(rel, change, expected, id=case) for case, rel, change, expected in BROKEN_CASES],
)
def test_broken_fixture_fails_naming_file_and_entry(
    content: Path, rel: str, change: Callable[[Entries], None], expected: list[str]
) -> None:
    edit(content, rel, change)
    with pytest.raises(ReferenceDataError) as excinfo:
        load_reference(content)
    message = str(excinfo.value)
    for part in expected:
        assert part in message, f"{part!r} missing from:\n{message}"


def test_app_refuses_to_start_without_a_plain_name(content: Path, tmp_path: Path) -> None:
    edit(content, "processes.yaml", _drop("fake_fronting", "plain_name"))
    settings = Settings(_env_file=None, content_dir=content, web_dist_dir=tmp_path / "no-dist")
    with pytest.raises(ReferenceDataError, match=r"fake_fronting(.|\n)*plain_name"):
        create_app(settings)


def test_age_default_bands_must_end_with_open_band(content: Path) -> None:
    edit(content, "age_defaults.yaml", _drop_last)
    with pytest.raises(ReferenceDataError, match=r"age_defaults\.yaml.*max_age_months"):
        load_reference(content)


def _drop_last(entries: Entries) -> None:
    entries.pop()


def test_invalid_yaml_names_the_file(content: Path) -> None:
    (content / "carriers.yaml").write_text("- id: [unclosed\n", encoding="utf-8")
    with pytest.raises(ReferenceDataError, match=r"carriers\.yaml"):
        load_reference(content)


def test_top_level_not_a_list_names_the_file(content: Path) -> None:
    (content / "approaches.yaml").write_text("id: fake_not_a_list\n", encoding="utf-8")
    with pytest.raises(ReferenceDataError, match=r"approaches\.yaml.*list"):
        load_reference(content)


def test_no_word_files_fails(content: Path) -> None:
    (content / "words" / "fakethings.yaml").unlink()
    with pytest.raises(ReferenceDataError, match=r"words.*no word files"):
        load_reference(content)


def test_missing_file_names_the_file(content: Path) -> None:
    (content / "processes.yaml").unlink()
    with pytest.raises(ReferenceDataError, match=r"processes\.yaml"):
        load_reference(content)


def test_reports_every_error_not_just_the_first(content: Path) -> None:
    edit(content, "words/fakethings.yaml", _set("fakekee", "ipa", [["zz_one"]]))
    edit(content, "processes.yaml", _set_sub("fake_fronting", 0, "to", "zz_two"))
    with pytest.raises(ReferenceDataError) as excinfo:
        load_reference(content)
    assert "zz_one" in str(excinfo.value)
    assert "zz_two" in str(excinfo.value)


def test_app_refuses_to_start_on_broken_content(content: Path, tmp_path: Path) -> None:
    edit(content, "words/fakethings.yaml", _set("fakekee", "ipa", [["zz_fake"]]))
    settings = Settings(_env_file=None, content_dir=content, web_dist_dir=tmp_path / "no-dist")
    with pytest.raises(ReferenceDataError, match="zz_fake"):
        create_app(settings)


def test_app_exposes_reference_to_routes(content: Path, tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        content_dir=content,
        web_dist_dir=tmp_path / "no-dist",
        database_url=f"sqlite:///{tmp_path / 'app.db'}",
    )
    app = create_app(settings)
    SQLModel.metadata.create_all(app.state.engine)  # /api/health checks the schema
    assert set(app.state.reference.phonemes) == {"k", "t", "s", "iy"}
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200


def test_get_reference_dependency_returns_app_state(content: Path, tmp_path: Path) -> None:
    from starlette.requests import Request

    from app.api.deps import get_reference

    settings = Settings(_env_file=None, content_dir=content, web_dist_dir=tmp_path / "no-dist")
    app = create_app(settings)
    request = Request({"type": "http", "app": app})
    assert get_reference(request) is app.state.reference


def test_analysis_config_is_optional_and_checked(content: Path) -> None:
    """content/analysis.yaml (TASK-10): defaults when missing, refused when invalid."""
    assert not (content / "analysis.yaml").exists()
    assert load_reference(content).analysis.inconsistency_min_heard_forms == 3
    (content / "analysis.yaml").write_text("inconsistency_min_heard_forms: 4\n", encoding="utf-8")
    assert load_reference(content).analysis.inconsistency_min_heard_forms == 4
    (content / "analysis.yaml").write_text("inconsistency_min_heard_forms: 1\n", encoding="utf-8")
    with pytest.raises(ReferenceDataError) as e:
        load_reference(content)
    assert "content/analysis.yaml: inconsistency_min_heard_forms" in str(e.value)
    (content / "analysis.yaml").write_text("unknown_key: 2\n", encoding="utf-8")
    with pytest.raises(ReferenceDataError, match="unknown_key"):
        load_reference(content)


def test_shipped_analysis_config_loads() -> None:
    from app.config import REPO_ROOT

    assert load_reference(REPO_ROOT / "content").analysis.inconsistency_min_heard_forms == 3
