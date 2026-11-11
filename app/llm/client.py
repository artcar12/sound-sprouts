"""The LLM client: LiteLLM routes the call, instructor validates the reply (SPEC 16).

`LLMClient.structured(task, messages, schema)` returns a validated instance of `schema` or
raises one of the `LLMError`s below. The model comes from Settings (`LLM_MODEL`, with the
per-task overrides `LLM_MODEL_GOALS`, `LLM_MODEL_ANALYSIS`, `LLM_MODEL_TRANSCRIPTION` and
`LLM_MODEL_INTELLIGIBILITY`), so
changing it is a `.env` edit. Invalid replies are sent back with the validation errors at most
`MAX_RETRIES` times.

The completion function is injectable: production uses `litellm.completion` (imported lazily,
with LiteLLM's bundled model cost map so importing it makes no network call); tests and the eval
harness's replay mode pass a `ReplayCompletion` of recorded replies, so nothing in CI talks to a
provider.

Every prompt and reply is logged on the `app.llm` logger. Callers only ever pass redacted text
and an age in months (SPEC 18), so the log holds redacted text only.
"""

import json
import logging
import uuid
from collections.abc import Callable, Sequence
from typing import Any, Literal, TypeVar

from pydantic import BaseModel

from app.config import APP_VERSION, Settings

log = logging.getLogger("app.llm")

Task = Literal["goals", "analysis", "transcription", "intelligibility"]
Completion = Callable[..., Any]
Message = dict[str, str]
M = TypeVar("M", bound=BaseModel)

MAX_RETRIES = 2  # retries after the first reply, so at most three calls (SPEC 8)
USER_AGENT = f"sound-sprouts/{APP_VERSION}"


def configure_logging() -> None:
    """Send `app.llm` records (redacted prompts and replies, at INFO) to stderr, which the
    service's journal keeps locally (SPEC 16). uvicorn configures only its own loggers, so
    without this the INFO records would be dropped. Idempotent."""
    log.setLevel(logging.INFO)
    if not any(getattr(h, "_sound_sprouts", False) for h in log.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(asctime)s %(name)s %(levelname)s %(message)s"))
        handler._sound_sprouts = True  # type: ignore[attr-defined]
        log.addHandler(handler)


class LLMError(Exception):
    """Base for LLM failures the API turns into a clear error."""


class LLMNotConfigured(LLMError):
    def __init__(self) -> None:
        super().__init__("the LLM is not configured (LLM_MODEL is empty)")


class LLMUnavailable(LLMError):
    """The provider couldn't be reached or refused the call (network, auth, quota, timeout)."""

    def __init__(self, cause: BaseException) -> None:
        # The class name says what went wrong (AuthenticationError, RateLimitError, Timeout)
        # without echoing provider messages, which can include request details.
        self.cause = type(cause).__name__
        super().__init__(f"the LLM provider is unavailable ({self.cause})")


class LLMInvalidReply(LLMError):
    """Every reply failed validation, including the retries."""

    def __init__(self, retries: int) -> None:
        self.retries = retries
        super().__init__(f"the LLM's reply didn't match the schema after {retries} retries")


def litellm_completion() -> Completion:
    import litellm  # app.llm sets LITELLM_LOCAL_MODEL_COST_MAP before any import

    litellm.telemetry = False
    return litellm.completion


def _unavailable_types() -> tuple[type[BaseException], ...]:
    # LiteLLM maps every provider failure onto the openai exception classes (connection,
    # auth, rate limit, timeout, bad request, 5xx).
    import openai

    return (openai.OpenAIError, ConnectionError, TimeoutError)


def reply_text(response: Any) -> str:
    try:
        message = response.choices[0].message
    except (AttributeError, IndexError, KeyError, TypeError):
        return repr(response)
    content = getattr(message, "content", None) or ""
    calls = getattr(message, "tool_calls", None) or []
    args = [c.function.arguments for c in calls if getattr(c, "function", None)]
    return content or "\n".join(args)


class LLMClient:
    def __init__(self, settings: Settings, completion: Completion | None = None) -> None:
        self.settings = settings
        self._completion = completion
        self._instructor: Any = None

    @property
    def configured(self) -> bool:
        return bool(self.settings.llm_model.strip())

    @property
    def has_key(self) -> bool:
        """An `LLM_API_KEY` is set. Household word transcription only asks the LLM when there is
        one, and offers manual entry otherwise (SPEC 5.4)."""
        key = self.settings.llm_api_key
        return key is not None and bool(key.get_secret_value().strip())

    def model_for(self, task: Task) -> str:
        override = {
            "goals": self.settings.llm_model_goals,
            "analysis": self.settings.llm_model_analysis,
            "transcription": self.settings.llm_model_transcription,
            "intelligibility": self.settings.llm_model_intelligibility,
        }[task]
        return (override or self.settings.llm_model).strip()

    def _client(self) -> Any:
        if self._instructor is None:
            import instructor

            completion = self._completion or litellm_completion()
            self._instructor = instructor.from_litellm(
                self._logged(completion), mode=instructor.Mode.JSON
            )
        return self._instructor

    def _logged(self, completion: Completion) -> Completion:
        def call(**kwargs: Any) -> Any:
            # instructor appends retry messages to the same list, so log a snapshot.
            log.info(
                "llm request model=%s messages=%s",
                kwargs.get("model"),
                json.dumps(kwargs.get("messages", []), ensure_ascii=False),
            )
            response = completion(**kwargs)
            log.info("llm reply model=%s content=%s", kwargs.get("model"), reply_text(response))
            return response

        return call

    def structured(self, task: Task, messages: Sequence[Message], schema: type[M]) -> M:
        if not self.configured:
            raise LLMNotConfigured()
        from instructor.core import InstructorRetryException

        kwargs: dict[str, Any] = {}
        if self.settings.llm_api_key is not None:
            kwargs["api_key"] = self.settings.llm_api_key.get_secret_value()
        if self.settings.llm_api_base:
            kwargs["api_base"] = self.settings.llm_api_base
        # OpenCode Go refuses calls without x-opencode-session and asks clients to name
        # themselves; other providers ignore both. One session id per task run, so instructor's
        # retries of the same run reuse it.
        kwargs["extra_headers"] = {
            "x-opencode-session": str(uuid.uuid4()),
            "User-Agent": USER_AGENT,
        }
        model = self.model_for(task)
        try:
            return self._client().chat.completions.create(
                model=model,
                messages=[dict(m) for m in messages],
                response_model=schema,
                max_retries=MAX_RETRIES,
                timeout=self.settings.llm_timeout,  # per call; instructor also bounds retries
                **kwargs,
            )
        except InstructorRetryException as e:
            cause = e.__cause__ or e.__context__
            if isinstance(cause, _unavailable_types()) or _is_unavailable(e):
                log.warning("llm unavailable model=%s error=%s", model, type(cause).__name__)
                raise LLMUnavailable(cause or e) from e
            log.warning("llm invalid reply model=%s attempts=%s", model, e.n_attempts)
            raise LLMInvalidReply(MAX_RETRIES) from e
        except _unavailable_types() as e:
            log.warning("llm unavailable model=%s error=%s", model, type(e).__name__)
            raise LLMUnavailable(e) from e


def _is_unavailable(e: BaseException) -> bool:
    seen: set[int] = set()
    cur: BaseException | None = e
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        if isinstance(cur, _unavailable_types()):
            return True
        cur = cur.__cause__ or cur.__context__
    return False


class ReplayCompletion:
    """A completion function that returns recorded reply texts in order (tests, eval replay).

    Each reply is the assistant message content the provider returned. A reply that is an
    exception instance is raised instead, to replay a provider failure.
    """

    def __init__(self, replies: Sequence[str | BaseException]) -> None:
        self.replies = list(replies)
        self.calls: list[dict[str, Any]] = []

    def __call__(self, **kwargs: Any) -> Any:
        from litellm import ModelResponse

        self.calls.append({**kwargs, "messages": [dict(m) for m in kwargs.get("messages", [])]})
        if len(self.calls) > len(self.replies):
            raise AssertionError(f"no recorded reply for call {len(self.calls)}")
        reply = self.replies[len(self.calls) - 1]
        if isinstance(reply, BaseException):
            raise reply
        return ModelResponse(
            model=kwargs.get("model", "replay"),
            choices=[
                {
                    "index": 0,
                    "finish_reason": "stop",
                    "message": {"role": "assistant", "content": reply},
                }
            ],
        )
