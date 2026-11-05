"""Suite-wide guards."""

import pytest

import app.llm.client


@pytest.fixture(autouse=True)
def no_live_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    """No test may reach an LLM provider (SPEC 20): LLM tests replay recorded replies."""

    def refuse() -> None:
        raise AssertionError("a test tried to make a live LLM call; use ReplayCompletion")

    monkeypatch.setattr(app.llm.client, "litellm_completion", refuse)
