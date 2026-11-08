"""Per-household engine inputs: the word bank (seed + household words, upload pictures first)
and recorded models. Built once per request; deriving pairs takes about 30 ms.
"""

import re

from sqlmodel import Session, select

from app.engine.inputs import RecordedModel
from app.engine.wordbank import WordBank
from app.models import HouseholdWord, MediaFile, PictureUpload, WordRecording
from app.pictures import default_chain
from app.pictures.uploads import UploadPictureProvider
from app.reference import Reference
from app.reference.models import Word

HW_PREFIX = "hw:"
# A household word with no picture key of its own ("" in the database): no provider resolves it,
# so the word is unpicturable until the parent uploads a picture for it (SPEC 17).
NO_PICTURE_KEY = "none:"
MODEL_PREFIX = "model:"
# model:<level>:<phoneme_id>:<label> (SPEC 6); the label may be empty.
MODEL_ID_RE = re.compile(r"^model:(isolation|syllable):([^:]+):(.*)$")


def hw_id(row: HouseholdWord) -> str:
    return f"{HW_PREFIX}{row.id}"


def parse_hw_id(word_id: str) -> int | None:
    if not word_id.startswith(HW_PREFIX):
        return None
    rest = word_id.removeprefix(HW_PREFIX)
    return int(rest) if rest.isdigit() else None


def parse_model_id(word_id: str) -> tuple[str, str, str] | None:
    """(level, phoneme_id, label) for a `model:` id, else None."""
    m = MODEL_ID_RE.match(word_id)
    return (m.group(1), m.group(2), m.group(3)) if m else None


def household_word_model(row: HouseholdWord) -> Word:
    return Word(
        id=hw_id(row),
        word=row.word,
        ipa=tuple(tuple(s) for s in row.ipa),
        picture_key=row.picture_key or NO_PICTURE_KEY,
        min_age_months=row.min_age_months,
        categories=tuple(row.categories),
        source="household",
    )


def live_household_words(db: Session, household_id: int) -> list[HouseholdWord]:
    """The household's words, oldest first, without deleted ones kept for history (SPEC 5.4)."""
    return list(
        db.exec(
            select(HouseholdWord)
            .where(
                HouseholdWord.household_id == household_id,
                HouseholdWord.deleted_at.is_(None),  # type: ignore[union-attr]
            )
            .order_by(HouseholdWord.id)  # type: ignore[arg-type]
        )
    )


def household_words(db: Session, household_id: int) -> list[Word]:
    return [household_word_model(r) for r in live_household_words(db, household_id)]


def upload_provider(db: Session, household_id: int) -> UploadPictureProvider:
    uploads = db.exec(select(PictureUpload).where(PictureUpload.household_id == household_id))
    keys = db.exec(
        select(MediaFile.key).where(
            MediaFile.household_id == household_id, MediaFile.kind == "picture"
        )
    )
    return UploadPictureProvider({u.word_id: u.media_key for u in uploads}, frozenset(keys))


def build_bank(db: Session, ref: Reference, household_id: int) -> WordBank:
    return WordBank(
        ref,
        household_words(db, household_id),
        pictures=default_chain(upload_provider(db, household_id)),
    )


def recorded_model(row: WordRecording) -> RecordedModel:
    parsed = parse_model_id(row.word_id)
    if parsed:
        level, phoneme_id, label = parsed
        return RecordedModel(
            recording_key=row.recording_key,
            level=level,  # type: ignore[arg-type]
            phoneme_id=phoneme_id,
            label=label or None,
        )
    return RecordedModel(recording_key=row.recording_key, word_id=row.word_id)


def recorded_models(db: Session, household_id: int) -> list[RecordedModel]:
    """The newest recording per word id."""
    rows = db.exec(
        select(WordRecording)
        .where(WordRecording.household_id == household_id)
        .order_by(WordRecording.created_at.desc(), WordRecording.id.desc())  # type: ignore[union-attr]
    )
    latest: dict[str, WordRecording] = {}
    for r in rows:
        latest.setdefault(r.word_id, r)
    return [recorded_model(r) for r in latest.values()]
