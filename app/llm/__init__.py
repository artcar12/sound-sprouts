"""LLM layer (SPEC 16): LiteLLM + instructor client, reference-id schemas, the redactor and
the goals/analysis tasks. Nothing here is imported at app startup except the client class;
LiteLLM itself loads on the first call."""

import os

# Before anything can import litellm: use its bundled model cost map, so importing it never
# fetches one from GitHub (SPEC 16 supply chain; replay and tests run with no network).
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")

from app.llm.client import (
    LLMClient,
    LLMError,
    LLMInvalidReply,
    LLMNotConfigured,
    LLMUnavailable,
    ReplayCompletion,
)

__all__ = [
    "LLMClient",
    "LLMError",
    "LLMInvalidReply",
    "LLMNotConfigured",
    "LLMUnavailable",
    "ReplayCompletion",
]
