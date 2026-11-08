"""Pronunciation assessor selection and the fake provider (SPEC 15, 17, 19)."""

from pathlib import Path

import pytest

from app.config import Settings
from app.speech.assess import (
    AssessorNotImplemented,
    AssessorUnavailable,
    ExpectedSpeech,
    FakeAssessor,
    NoneAssessor,
    make_assessor,
    result_from_score,
)

KEY = ExpectedSpeech(text="key", phonemes=("k", "iy"))
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 64


def test_provider_defaults_to_none(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AUTO_ASSIST_PROVIDER", raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.auto_assist_provider == "none"
    assessor = make_assessor(settings.auto_assist_provider)
    assert isinstance(assessor, NoneAssessor) and assessor.ready is False


def test_provider_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTO_ASSIST_PROVIDER", "fake")
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert isinstance(make_assessor(settings.auto_assist_provider), FakeAssessor)


def test_unknown_provider_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTO_ASSIST_PROVIDER", "whisper")
    with pytest.raises(ValueError):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_azure_points_at_task_19() -> None:
    with pytest.raises(AssessorNotImplemented, match="TASK-19"):
        make_assessor("azure")


def test_azure_stops_the_app_at_startup(tmp_path: Path) -> None:
    from app.main import create_app

    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url=f"sqlite:///{tmp_path / 'x.db'}",
        media_dir=tmp_path / "media",
        auto_assist_provider="azure",
    )
    with pytest.raises(AssessorNotImplemented):
        create_app(settings)


def test_app_gets_the_configured_assessor(tmp_path: Path) -> None:
    from app.main import create_app

    base = {"database_url": f"sqlite:///{tmp_path / 'x.db'}", "media_dir": tmp_path / "media"}
    app = create_app(Settings(_env_file=None, **base))  # type: ignore[call-arg, arg-type]
    assert app.state.assessor.name == "none"
    app = create_app(Settings(_env_file=None, auto_assist_provider="fake", **base))  # type: ignore[call-arg, arg-type]
    assert app.state.assessor.name == "fake"


def test_none_assessor_refuses() -> None:
    with pytest.raises(AssessorUnavailable):
        NoneAssessor().assess(WEBM, "audio/webm", KEY, 52)


@pytest.mark.parametrize(
    ("marker", "result", "score"),
    [
        (b"FAKE:correct", "correct", 90.0),
        (b"FAKE:close", "close", 65.0),
        (b"FAKE:not_yet", "not_yet", 20.0),
    ],
)
def test_fake_marker_picks_the_result(marker: bytes, result: str, score: float) -> None:
    out = FakeAssessor().assess(WEBM + marker, "audio/webm", KEY, 52)
    assert out.result == result and out.score == score
    assert [p.phoneme_id for p in out.phonemes] == ["k", "iy"]


def test_fake_is_deterministic_without_a_marker() -> None:
    a = FakeAssessor().assess(WEBM, "audio/webm", KEY, 52)
    b = FakeAssessor().assess(WEBM, "audio/webm", KEY, 40)
    assert a == b
    assert a.result == result_from_score(a.score)
    other = FakeAssessor().assess(WEBM, "audio/webm", ExpectedSpeech(text="cup", phonemes=()), 52)
    assert 0 <= other.score <= 100


def test_score_thresholds() -> None:
    assert [result_from_score(s) for s in (100, 80, 79.9, 50, 49.9, 0)] == [
        "correct",
        "correct",
        "close",
        "close",
        "not_yet",
        "not_yet",
    ]


def test_no_network_in_the_speech_package() -> None:
    """Nothing in app/speech imports an HTTP client or socket library (TASK-20: no network)."""
    import app.speech

    src = "\n".join(p.read_text() for p in Path(app.speech.__file__).parent.glob("*.py"))
    for lib in ("httpx", "requests", "urllib", "socket", "aiohttp", "azure"):
        assert f"import {lib}" not in src and f"from {lib}" not in src
