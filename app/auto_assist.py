"""Auto-assist scoring (SPEC 15, TASK-20): suggestions from a pronunciation assessor, stored
beside the parent's score, and how often the two agree.

- **Gate.** An attempt is assessed only when its child has opted in (`Child.auto_assist`), the
  app's assessor is ready (not the `none` provider), the attempt is scored by the parent
  (`scorer = parent`, a result), and its recording is the child's own (`attempt_recording`
  media of the child's household). A parent's model recording is never sent.
- **When.** Right after an attempt batch commits (a background task of the batch request), for
  the attempts that batch logged; a resent batch logs nothing new, so nothing is assessed twice,
  and a stored suggestion is never replaced.
- **Storage.** `Attempt.auto_suggestion`: `{provider, result, score, phonemes, created_at}`.
  `Attempt.result` (the parent's tap) is never touched: it stays the score of record.
- **Failures.** An assessor, file-read or store error is logged by class name only (no audio,
  no words, no suggestion) and the attempt keeps no suggestion; the rest of the batch goes on,
  and practice never waits for or depends on it.
- **Agreement.** Worked out on every read from the stored suggestions and the parent's results
  (`app.engine.agreement`); percent and kappa are shown only from `MIN_PAIRS` pairs on.
- **Never child-facing.** Nothing here is read by any session, round or kid-mode payload.
"""

import logging
from collections.abc import Sequence
from datetime import date, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Engine, func
from sqlmodel import Session, select

from app.engine.inputs import AttemptResult, age_in_months
from app.household_data import HW_PREFIX, MODEL_PREFIX, parse_hw_id, parse_model_id
from app.media import file_path
from app.models import Attempt, Child, HouseholdWord, MediaFile, PracticeSession
from app.reference import Reference
from app.reference.models import Level
from app.speech.assess import ExpectedSpeech, PhonemeScore, PronunciationAssessor

log = logging.getLogger("app.auto_assist")

# Fewer pairs than this and percent agreement and kappa are not shown: with three results, a
# handful of tries can agree 100% or 0% by luck, and kappa swings widely. 20 is a common floor
# for a first look at rater agreement; the parent sees the count growing towards it.
MIN_PAIRS = 20
RECENT = 20  # suggestions listed on the parent's panel, newest first


class AutoSuggestionOut(BaseModel):
    """A stored suggestion as the parent sees it (attempt detail)."""

    provider: str
    result: AttemptResult
    score: float
    phonemes: list[PhonemeScore] = []
    created_at: datetime


def expected_speech(
    db: Session, ref: Reference, household_id: int, word_id: str
) -> ExpectedSpeech | None:
    """The text and phoneme ids an attempt's word stands for, or None if it is gone."""
    if word_id.startswith(HW_PREFIX):
        hw_id = parse_hw_id(word_id)
        row = db.get(HouseholdWord, hw_id) if hw_id is not None else None
        if row is None or row.household_id != household_id:
            return None
        return ExpectedSpeech(text=row.word, phonemes=tuple(p for syl in row.ipa for p in syl))
    if word_id.startswith(MODEL_PREFIX):
        parsed = parse_model_id(word_id)
        if parsed is None or parsed[1] not in ref.phonemes:
            return None
        _level, phoneme_id, label = parsed
        return ExpectedSpeech(text=label, phonemes=(phoneme_id,))
    word = ref.words.get(word_id)
    if word is None:
        return None
    return ExpectedSpeech(text=word.word, phonemes=word.phonemes)


def word_text(db: Session, ref: Reference, household_id: int, word_id: str) -> str:
    expected = expected_speech(db, ref, household_id, word_id)
    return expected.text if expected else word_id


def assess_attempts(
    engine: Engine,
    ref: Reference,
    assessor: PronunciationAssessor,
    media_dir: Path,
    attempt_ids: Sequence[int],
    now: datetime,
) -> None:
    """Assess the given attempts that pass the gate and store their suggestions. Runs after
    the batch's response, in its own database session."""
    if not assessor.ready or not attempt_ids:
        return
    with Session(engine) as db:
        rows = db.exec(
            select(Attempt, Child)
            .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
            .join(Child, Child.id == PracticeSession.child_id)  # type: ignore[arg-type]
            .where(Attempt.id.in_(list(attempt_ids)))  # type: ignore[union-attr]
            .order_by(Attempt.id)  # type: ignore[arg-type]
        ).all()
        for attempt, child in rows:
            attempt_id = attempt.id  # readable after a failed commit expires the row
            suggestion = _assess_one(db, ref, assessor, media_dir, attempt, child, now.date())
            if suggestion is None:
                continue
            attempt.auto_suggestion = suggestion | {"created_at": now.isoformat()}
            db.add(attempt)
            try:
                db.commit()
            except Exception as e:
                # The attempt went (its child was deleted) or the database stayed busy. The
                # exception's text carries the bound parameters (the suggestion), so log the
                # class name only and go on with the rest of the batch.
                db.rollback()
                log.warning(
                    "auto-assist: attempt %s suggestion not stored (%s)",
                    attempt_id,
                    type(e).__name__,
                )


def _assess_one(
    db: Session,
    ref: Reference,
    assessor: PronunciationAssessor,
    media_dir: Path,
    attempt: Attempt,
    child: Child,
    today: date,
) -> dict[str, Any] | None:
    if (
        not child.auto_assist
        or attempt.auto_suggestion is not None
        or attempt.result is None
        or attempt.scorer != "parent"
        or attempt.recording_key is None
    ):
        return None
    media = db.get(MediaFile, attempt.recording_key)
    if media is None or media.household_id != child.household_id:
        return None
    if media.kind != "attempt_recording":
        return None
    expected = expected_speech(db, ref, child.household_id, attempt.word_id)
    if expected is None:
        return None
    try:
        audio = file_path(media_dir, media).read_bytes()
        result = assessor.assess(
            audio, media.content_type, expected, age_in_months(child.dob, today)
        )
    except Exception as e:
        log.warning("auto-assist: attempt %s not assessed (%s)", attempt.id, type(e).__name__)
        return None
    return {"provider": assessor.name, **result.model_dump(mode="json")}


class AgreementPair(BaseModel):
    attempt_id: int
    session_id: int
    created_at: datetime
    word_id: str
    word: str  # the word's text (a household word's own spelling); parent mode only
    level: Level | None
    parent_result: AttemptResult
    suggested_result: AttemptResult
    score: float


def stored_pairs(
    db: Session, child: Child, lo: datetime | None, hi: datetime | None
) -> list[Attempt]:
    """The child's parent-scored attempts that have a suggestion, in [lo, hi), newest first."""
    query = (
        select(Attempt)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .where(
            PracticeSession.child_id == child.id,
            # The column stores Python None as JSON null, not SQL NULL (SQLAlchemy's JSON
            # default), so test for a stored result instead of IS NOT NULL.
            func.json_extract(Attempt.auto_suggestion, "$.result").is_not(None),
            Attempt.result.is_not(None),  # type: ignore[union-attr]
            Attempt.scorer == "parent",
        )
    )
    if lo is not None:
        query = query.where(Attempt.created_at >= lo)
    if hi is not None:
        query = query.where(Attempt.created_at < hi)
    return list(db.exec(query.order_by(Attempt.created_at.desc(), Attempt.id.desc())))  # type: ignore[attr-defined, union-attr]
