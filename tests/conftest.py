"""Suite-wide guards."""

import pytest

import app.llm.client


@pytest.fixture(autouse=True)
def no_live_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    """No test may reach an LLM provider (SPEC 20): LLM tests replay recorded replies."""

    def refuse() -> None:
        raise AssertionError("a test tried to make a live LLM call; use ReplayCompletion")

    monkeypatch.setattr(app.llm.client, "litellm_completion", refuse)


@pytest.fixture(autouse=True)
def fast_password_hashing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Cheap argon2 parameters for tests; production keeps argon2-cffi's defaults."""
    from argon2 import PasswordHasher

    import app.auth

    fast = PasswordHasher(time_cost=1, memory_cost=1024, parallelism=1)
    monkeypatch.setattr(app.auth, "_hasher", fast)
    monkeypatch.setattr(app.auth, "_DUMMY_HASH", fast.hash("not-a-real-password"))
