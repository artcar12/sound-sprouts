"""The eval harness in replay mode (SPEC 16, 20): recorded replies only, no network."""

import json
from pathlib import Path

import pytest

from app.config import REPO_ROOT
from app.llm.evaluate import (
    ConfusionCase,
    GoalCase,
    check_cases,
    load_cases,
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
    for task, cases in (("goals", goals), ("confusion", confusion)):
        for c in cases:
            assert (HANDWRITTEN / task / f"{c.id}.json").is_file(), c.id


def test_replay_scores(ref: Reference) -> None:
    goals, confusion = load_cases(EVALS / "cases")
    scores = run_eval(ref, goals, confusion, replay_clients(HANDWRITTEN))
    g, c = scores["goals"], scores["confusion"]
    assert (g.tp, g.fp, g.fn, g.errors) == (8, 0, 1, 0)
    assert (g.unmapped_found, g.unmapped_expected) == (6, 6)
    assert g.precision == 1.0 and g.recall == pytest.approx(8 / 9)
    assert (c.tp, c.fp, c.fn) == (14, 1, 0)
    text = report({"replay:handwritten": scores})
    assert "| replay:handwritten | goals | 7 | 1.00 | 0.89 |" in text
    assert "g05_r_and_th: missed sound:r" in text


def test_missing_recording_counts_as_error(ref: Reference, tmp_path: Path) -> None:
    goals = [GoalCase(id="nope", age_months=50, text="x", targets=["sound:s"])]
    scores = run_eval(ref, goals, [], replay_clients(tmp_path))
    assert (scores["goals"].errors, scores["goals"].fn) == (1, 1)


def test_bad_cases_are_refused(ref: Reference) -> None:
    goals = [GoalCase(id="g", age_months=50, text="x", targets=["pattern:frontin", "sound:k:x"])]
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
    assert "frontin" in str(e.value) and "sound:k:x" in str(e.value) and "zzz" in str(e.value)


def test_script_replay(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--replay", str(HANDWRITTEN)]) == 0
    out = capsys.readouterr().out
    assert "LLM eval: 7 goal texts, 2 confusion sets" in out
    assert "| replay:handwritten | confusion | 2 | 0.93 | 1.00 |" in out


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
