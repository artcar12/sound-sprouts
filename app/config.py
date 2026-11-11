"""Settings from the environment and `.env` (SPEC.md sections 3 and 16)."""

from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parent.parent

# The app version (pyproject.toml). Shown in the API docs and sent to the LLM provider as
# `User-Agent: sound-sprouts/<version>` (SPEC 16).
APP_VERSION = "0.1.0"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # LLM (section 16). Empty model means the LLM is not configured; proposal endpoints
    # return a clear error and everything else still works.
    llm_model: str = ""
    llm_api_key: SecretStr | None = None
    llm_api_base: str | None = None
    llm_model_goals: str | None = None
    llm_model_analysis: str | None = None
    llm_model_transcription: str | None = None
    llm_model_intelligibility: str | None = None
    # Seconds per LLM call before it counts as unavailable (503); LiteLLM's default is 600.
    llm_timeout: float = Field(default=60, gt=0)

    @field_validator(
        "llm_api_key",
        "llm_api_base",
        "llm_model_goals",
        "llm_model_analysis",
        "llm_model_transcription",
        "llm_model_intelligibility",
        "cmudict_path",
        mode="before",
    )
    @classmethod
    def _empty_is_unset(cls, value: Any) -> Any:
        """`LLM_API_BASE=` in `.env` means unset, not an empty URL (or an empty key)."""
        if isinstance(value, str) and not value.strip():
            return None
        return value

    # SQLite database (section 3). Alembic reads the same setting (`make migrate`).
    database_url: str = f"sqlite:///{REPO_ROOT / 'sound-sprouts.db'}"

    # Login cookie (section 18). Secure is on by default; turn it off only for plain-http
    # local development (`make dev` on http://localhost).
    cookie_secure: bool = True
    session_days: int = 30

    # Uploads and recordings (gitignored, never served directly; section 18).
    media_dir: Path = REPO_ROOT / "media"

    # Reference YAML (section 5), loaded and cross-checked at startup.
    content_dir: Path = REPO_ROOT / "content"

    # A CMUdict text file ("WORD  W ER1 D" lines) for words the word bank doesn't have
    # (SPEC 5.4, 12). Not shipped; without it only word-bank words get a transcription and the
    # confusion analysis reports other meant words as not looked up.
    cmudict_path: Path | None = None

    # Pronunciation assessor for auto-assist scoring (SPEC 15, 17): none (default: nothing is
    # assessed), fake (deterministic, offline; tests and local dev) or azure (TASK-19; until then
    # the app refuses to start with it).
    auto_assist_provider: Literal["none", "fake", "azure"] = "none"

    # Built frontend served by FastAPI with an SPA fallback.
    web_dist_dir: Path = REPO_ROOT / "web" / "dist"


@lru_cache
def get_settings() -> Settings:
    return Settings()
