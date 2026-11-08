"""The eval harness in replay mode (SPEC 16, 20): recorded replies only, no network."""

import json
from pathlib import Path

import pytest

from app.config import REPO_ROOT
from app.llm.evaluate import (
    ConfusionCase,
    GoalCase,
    IntelligibilityCase,
    TranscriptionCase,
    check_cases,
    load_cases,
    load_intelligibility_cases,
    load_transcription_cases,
    replay_clients,
    report,
    run_eval,
)
from app.reference import Reference, load_reference
from scripts.llm_eval import main

EVALS = REPO_ROOT / "evals"
HANDWRITTEN = EVALS / "recordings" / "handwritten"


@pytest.fixture(scope="module")
def ref() -> Reference:
    return load_reference(REPO_ROOT / "content")


def test_shipped_cases_are_valid_and_recorded(ref: Reference) -> None:
    goals, confusion = load_cases(EVALS / "cases")
    check_cases(ref, goals, confusion)
    kinds = {key.split(":")[0] for g in goals for key in g.targets}
    assert kinds == {"sound", "sound_position", "pattern"}
    assert any(g.unmapped and not g.targets for g in goals)  # an all-unmappable text
    words = load_transcription_cases(EVALS / "cases")
    check_cases(ref, goals, confusion, words)
    assert len(words) >= 3
    rated = load_intelligibility_cases(EVALS / "cases")
    check_cases(ref, goals, confusion, words, rated)
    assert len(rated) >= 2
    for task, cases in (
        ("goals", goals),
        ("confusion", confusion),
        ("transcription", words),
        ("intelligibility", rated),
    ):
        for c in cases:
            assert (HANDWRITTEN / task / f"{c.id}.json").is_file(), c.id


def test_replay_scores(ref: Reference) -> None:
    goals, confusion = load_cases(EVALS / "cases")
    scores = run_eval(ref, goals, confusion, replay_clients(HANDWRITTEN))
    g, c = scores["goals"], scores["confusion"]
    assert (g.tp, g.fp, g.fn, g.errors) == (8, 0, 1, 0)
    assert (g.unmapped_found, g.unmapped_expected) == (6, 6)
    assert g.precision == 1.0 and g.recall == pytest.approx(8 / 9)
    assert (c.tp, c.fp, c.fn, c.errors) == (19, 1, 0, 0)  # c03 retries once
    text = report({"replay:handwritten": scores})
    assert (g.levels_right, g.levels_checked, g.unmapped_extra) == (7, 7, 0)
    assert (
        "| replay:handwritten | goals | 7 | 1.00 | 0.89 | 8 | 0 | 1 | 0 | 7/7 | 6/6 | 0 |" in text
    )
    assert "g05_r_and_th: missed sound:r" in text


def test_cluster_level_and_extra_unmapped_are_scored(ref: Reference, tmp_path: Path) -> None:
    case = GoalCase(
        id="g",
        age_months=50,
        text="s-blends in sentences; /k/ initial",
        targets=["sound:s+cluster", "sound_position:k:initial"],
        levels={"sound:s+cluster": "sentence"},
        unmapped=0,
    )
    blends = {"kind": "sound", "phoneme_id": "s", "in_cluster": True, "level": "word"}
    reply = {
        "targets": [blends],
        "unmapped": [{"text": "/k/ initial"}],  # a mappable goal dumped into unmapped
        "suggested_approach_id": None,
    }
    (tmp_path / "goals").mkdir()
    (tmp_path / "goals" / "g.json").write_text(json.dumps({"replies": [json.dumps(reply)]}))
    s = run_eval(ref, [case], [], replay_clients(tmp_path))["goals"]
    assert (s.tp, s.fn, s.unmapped_extra, s.levels_right, s.levels_checked) == (1, 1, 1, 0, 1)
    assert any("level word, expected sentence" in n for n in s.notes)

    reply["targets"] = [blends | {"in_cluster": None, "level": "sentence"}]
    (tmp_path / "goals" / "g.json").write_text(json.dumps({"replies": [json.dumps(reply)]}))
    s = run_eval(ref, [case], [], replay_clients(tmp_path))["goals"]
    assert (s.tp, s.fp) == (0, 1)  # "s anywhere" is not the s-blends target


def test_missing_recording_counts_as_error(ref: Reference, tmp_path: Path) -> None:
    goals = [GoalCase(id="nope", age_months=50, text="x", targets=["sound:s"])]
    scores = run_eval(ref, goals, [], replay_clients(tmp_path))
    assert (scores["goals"].errors, scores["goals"].fn) == (1, 1)


def test_bad_cases_are_refused(ref: Reference) -> None:
    goals = [
        GoalCase(
            id="g",
            age_months=50,
            text="x",
            targets=["pattern:frontin", "sound:k:x", "sound:s+blend"],
            levels={"sound:z": "word"},
        )
    ]
    confusion = [
        ConfusionCase.model_validate(
            {
                "id": "c",
                "age_months": 50,
                "entries": [{"meant": "zzz", "heard": "z", "processes": []}],
            }
        )
    ]
    with pytest.raises(ValueError) as e:
        check_cases(ref, goals, confusion)
    for bad in ("frontin", "sound:k:x", "zzz", "+blend", "sound:z"):
        assert bad in str(e.value)


def test_script_replay(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--replay", str(HANDWRITTEN)]) == 0
    out = capsys.readouterr().out
    assert (
        "LLM eval: 7 goal texts, 3 confusion sets, 4 household words, 2 intelligibility sets" in out
    )
    assert "| replay:handwritten | intelligibility | 2 | 0.75 | 1.00 |" in out
    assert "| replay:handwritten | transcription | 4 | 0.75 | 0.75 |" in out
    assert "| replay:handwritten | confusion | 3 | 0.95 | 1.00 |" in out
    assert "levels right" in out and "unmapped extra" in out


def test_script_needs_a_mode_and_a_key_for_live(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(SystemExit):
        main([])
    monkeypatch.setenv("LLM_API_KEY", "")  # beats any .env; the run stops before any call
    with pytest.raises(SystemExit):
        main(["--model", "provider/model"])


def test_recordings_are_plain_replies() -> None:
    for path in HANDWRITTEN.glob("*/*.json"):
        data = json.loads(path.read_text())
        assert data["model"] == "handwritten"
        assert all(isinstance(r, str) for r in data["replies"])


def test_transcription_replay_scores(ref: Reference) -> None:
    """TASK-15: the household word task, with a retry (t03) and a miss (t04) recorded."""
    words = load_transcription_cases(EVALS / "cases")
    scores = run_eval(ref, [], [], replay_clients(HANDWRITTEN), words)
    t = scores["transcription"]
    assert (t.cases, t.tp, t.fp, t.fn, t.errors) == (4, 3, 1, 1, 0)
    assert any("t04_snickerdoodle: missed s n ih . k axr" in n for n in t.notes)
    text = report({"replay:handwritten": scores})
    assert (
        "| replay:handwritten | transcription | 4 | 0.75 | 0.75 | 3 | 1 | 1 | 0 | - | - | - |"
        in text
    )


def test_bad_transcription_cases_are_refused(ref: Reference, tmp_path: Path) -> None:
    bad = [
        TranscriptionCase(id="a", word="zib", ipa=[["z", "q", "b"]]),
        TranscriptionCase(id="b", word="zb", ipa=[["z", "b"]]),
    ]
    with pytest.raises(ValueError) as e:
        check_cases(ref, [], [], bad)
    assert "transcription a" in str(e.value) and "transcription b" in str(e.value)
    # A missing recording is an error, every expected item missed.
    t = run_eval(ref, [], [], replay_clients(tmp_path), bad[:1])["transcription"]
    assert (t.errors, t.fn) == (1, 1)


def test_intelligibility_replay_scores(ref: Reference) -> None:
    """TASK-16: goal source 4, with a retry (i02) and an extra target recorded."""
    rated = load_intelligibility_cases(EVALS / "cases")
    scores = run_eval(ref, [], [], replay_clients(HANDWRITTEN), (), rated)
    s = scores["intelligibility"]
    assert (s.cases, s.tp, s.fp, s.fn, s.errors) == (2, 3, 1, 0, 0)
    assert any("i02_stopping_final: missed -; extra sound_position:z:initial" in n for n in s.notes)


def test_bad_intelligibility_cases_are_refused(ref: Reference, tmp_path: Path) -> None:
    bad = IntelligibilityCase.model_validate(
        {
            "id": "x",
            "age_months": 50,
            "words_understood": 1,
            "words_total": 2,
            "missed": [{"word": "zzzz", "missed": 1, "rated": 1}],
            "common_words": [{"word": "qqqq", "attempts": 3}],
            "confusion": ["frontin"],
            "targets": ["pattern:nope"],
        }
    )
    with pytest.raises(ValueError) as e:
        check_cases(ref, [], [], [], [bad])
    for problem in ("zzzz", "qqqq", "frontin", "pattern:nope"):
        assert problem in str(e.value)
    s = run_eval(ref, [], [], replay_clients(tmp_path), (), [bad])["intelligibility"]
    assert (s.errors, s.fn) == (1, 1)
