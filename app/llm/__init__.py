"""LLM layer (SPEC 16): LiteLLM + instructor client, reference-id schemas, the redactor and
the goals/analysis tasks. Nothing here is imported at app startup except the client class;
LiteLLM itself loads on the first call."""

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
