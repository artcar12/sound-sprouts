"""Pronunciation assessment providers for auto-assist scoring (SPEC 15, 17).

A `PronunciationAssessor` scores one recording of the child against the word they were asked to
say and suggests a result (correct, close, not yet) to the parent. The parent's tap stays the
score of record, and nothing an assessor answers ever reaches kid mode.

`AUTO_ASSIST_PROVIDER` picks the implementation:

- `none` (the default): `NoneAssessor`, not ready; nothing is assessed or stored.
- `fake`: `FakeAssessor`, deterministic and offline, for tests and local development.
- `azure`: Azure pronunciation assessment, built in TASK-19. Until then choosing it stops the
  app at startup with an error that says so, rather than running without suggestions.

No implementation in this module makes a network call; a recording leaves the process only
through a cloud provider the household's child has opted in to (TASK-19, SPEC 16 and 18).
"""

import hashlib
import re
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

from app.engine.inputs import AttemptResult

ProviderName = Literal["none", "fake", "azure"]

# Score (0 to 100) to suggested result. A provider that answers a 0-100 accuracy score (Azure's
# AccuracyScore) maps it with `result_from_score`; TASK-19 may tune these against parent scores.
CORRECT_FROM = 80.0
CLOSE_FROM = 50.0


class ExpectedSpeech(BaseModel):
    """What the child was asked to say: the text a provider shows its recognizer, and the
    phoneme ids (section 5.1) of that text in order, syllables flattened."""

    model_config = ConfigDict(frozen=True)

    text: str
    phonemes: tuple[str, ...]


class PhonemeScore(BaseModel):
    model_config = ConfigDict(frozen=True)

    phoneme_id: str
    score: float = Field(ge=0, le=100)


class AssessResult(BaseModel):
    """A provider's suggestion for one recording."""

    model_config = ConfigDict(frozen=True)

    result: AttemptResult
    score: float = Field(ge=0, le=100)  # overall pronunciation accuracy, 0 to 100
    phonemes: tuple[PhonemeScore, ...] = ()  # optional per-phoneme detail, in expected order


class AssessorUnavailable(RuntimeError):
    """The assessor can't assess (not configured, or the provider failed)."""


class AssessorNotImplemented(RuntimeError):
    """A provider name this build accepts but doesn't implement yet."""


class PronunciationAssessor(Protocol):
    name: str
    # False when nothing should be assessed at all (the `none` provider): the server gate.
    ready: bool

    def assess(
        self, audio: bytes, content_type: str, expected: ExpectedSpeech, age_months: int
    ) -> AssessResult: ...


def result_from_score(score: float) -> AttemptResult:
    if score >= CORRECT_FROM:
        return "correct"
    if score >= CLOSE_FROM:
        return "close"
    return "not_yet"


class NoneAssessor:
    """Auto-assist not set up: the production default until TASK-19."""

    name = "none"
    ready = False

    def assess(
        self, audio: bytes, content_type: str, expected: ExpectedSpeech, age_months: int
    ) -> AssessResult:
        raise AssessorUnavailable("no pronunciation assessor is configured")


_MARKER = re.compile(rb"FAKE:(correct|close|not_yet)")
_MARKER_SCORE = {"correct": 90.0, "close": 65.0, "not_yet": 20.0}


class FakeAssessor:
    """Deterministic and offline. A recording whose bytes hold `FAKE:<result>` gets that result
    (score 90, 65 or 20), so tests can choose; any other recording gets a score from the SHA-256
    of the audio and the expected text, so the same input always gets the same suggestion."""

    name = "fake"
    ready = True

    def assess(
        self, audio: bytes, content_type: str, expected: ExpectedSpeech, age_months: int
    ) -> AssessResult:
        marker = _MARKER.search(audio)
        if marker:
            result: AttemptResult = marker.group(1).decode()  # type: ignore[assignment]
            score = _MARKER_SCORE[result]
        else:
            digest = hashlib.sha256(audio + b"\0" + expected.text.encode()).digest()
            score = float(int.from_bytes(digest[:2], "big") % 101)
            result = result_from_score(score)
        return AssessResult(
            result=result,
            score=score,
            phonemes=tuple(PhonemeScore(phoneme_id=p, score=score) for p in expected.phonemes),
        )


def make_assessor(provider: ProviderName) -> PronunciationAssessor:
    if provider == "none":
        return NoneAssessor()
    if provider == "fake":
        return FakeAssessor()
    raise AssessorNotImplemented(
        "AUTO_ASSIST_PROVIDER=azure is not built yet: the Azure pronunciation assessor comes "
        "with TASK-19 (Azure Speech provider). Use none (the default) or fake."
    )
