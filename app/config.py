"""Settings from the environment and `.env` (SPEC.md sections 3 and 16)."""

from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # LLM (section 16). Empty model means the LLM is not configured; proposal endpoints
    # return a clear error and everything else still works.
    llm_model: str = ""
    llm_api_key: SecretStr | None = None
    llm_api_base: str | None = None
    llm_model_goals: str | None = None
    llm_model_analysis: str | None = None

    # Uploads and recordings (gitignored, never served directly; section 18).
    media_dir: Path = REPO_ROOT / "media"

    # Reference YAML (section 5), loaded and cross-checked at startup.
    content_dir: Path = REPO_ROOT / "content"

    # Built frontend served by FastAPI with an SPA fallback.
    web_dist_dir: Path = REPO_ROOT / "web" / "dist"


@lru_cache
def get_settings() -> Settings:
    return Settings()
