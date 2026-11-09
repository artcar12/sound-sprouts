"""Household-scoped routes: the word bank with pictures, picture uploads and word recordings
(SPEC 17), the redaction list (SPEC 16) and display settings (SPEC 6). Everything here belongs
to one household and goes through `HouseholdDep`."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, File, Form, UploadFile
from pydantic import BaseModel, Field, StringConstraints
from sqlmodel import Session, select

from app.api.auth import HouseholdOut
from app.api.deps import HouseholdDep, ReferenceDep, SettingsDep, UserDep
from app.db import ClockDep, DbDep
from app.display_settings import (
    DisplaySettings,
    DisplaySettingsPatch,
    apply_display_patch,
    read_display_settings,
)
from app.engine.wordbank import WordBank
from app.household_data import MODEL_PREFIX, build_bank, parse_model_id
from app.llm.redact import RedactionKind
from app.media import remove_file_after_commit, store_upload
from app.messages import Problem
from app.models import (
    Household,
    MediaFile,
    Membership,
    PictureUpload,
    RedactionTerm,
    WordRecording,
)
from app.pictures import Picture
from app.reference import Reference
from app.reference.models import Word

router = APIRouter(tags=["households"])


class WordOut(BaseModel):
    id: str
    word: str
    ipa: list[list[str]]
    categories: list[str]
    min_age_months: int | None
    source: str
    picture: Picture | None  # None = unpicturable: left out of word lists and pairs


class RecordingOut(BaseModel):
    id: int
    word_id: str  # a word id, or model:<level>:<phoneme_id>:<label>
    recording_key: str
    created_at: datetime


def word_out(bank: WordBank, w: Word) -> WordOut:
    return WordOut(
        id=w.id,
        word=w.word,
        ipa=[list(s) for s in w.ipa],
        categories=list(w.categories),
        min_age_months=w.min_age_months,
        source=w.source,
        picture=bank.picture(w),
    )


def recording_out(r: WordRecording) -> RecordingOut:
    assert r.id is not None
    return RecordingOut(
        id=r.id, word_id=r.word_id, recording_key=r.recording_key, created_at=r.created_at
    )


@router.get("/households", operation_id="listHouseholds")
def list_households(db: DbDep, user: UserDep) -> list[HouseholdOut]:
    rows = db.exec(
        select(Household, Membership.role)
        .join(Membership, Membership.household_id == Household.id)  # type: ignore[arg-type]
        .where(Membership.user_id == user.id)
        .order_by(Household.id)  # type: ignore[arg-type]
    )
    return [HouseholdOut(id=h.id, name=h.name, role=role) for h, role in rows]  # type: ignore[arg-type]


@router.get("/households/{household_id}/words", operation_id="listWords")
def list_words(household: HouseholdDep, db: DbDep, ref: ReferenceDep) -> list[WordOut]:
    assert household.id is not None
    bank = build_bank(db, ref, household.id)
    return [word_out(bank, w) for w in bank.words.values()]


@router.get("/households/{household_id}/words/unpicturable", operation_id="listUnpicturableWords")
def list_unpicturable(household: HouseholdDep, db: DbDep, ref: ReferenceDep) -> list[WordOut]:
    """Words with no picture: the parent UI lists these so a picture can be uploaded."""
    assert household.id is not None
    bank = build_bank(db, ref, household.id)
    return [word_out(bank, w) for w in bank.unpicturable]


@router.put(
    "/households/{household_id}/pictures/{word_id}",
    operation_id="uploadPicture",
    responses={404: {"description": "Unknown word"}, 415: {"description": "Not an image"}},
)
async def upload_picture(
    household: HouseholdDep,
    word_id: str,
    file: Annotated[UploadFile, File()],
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    settings: SettingsDep,
) -> WordOut:
    """Set the household's picture for a word. It resolves before the word's own picture."""
    assert household.id is not None
    bank = build_bank(db, ref, household.id)
    if bank.get(word_id) is None:
        raise Problem(404, "unknown_word", f"unknown word {word_id!r}", word=word_id)
    media = await store_upload(db, settings.media_dir, household.id, "picture", file, clock.now())
    old = _picture_upload(db, household.id, word_id)
    old_media = db.get(MediaFile, old.media_key) if old else None
    if old is not None:
        db.delete(old)
        db.flush()
    db.add(
        PictureUpload(
            household_id=household.id, word_id=word_id, media_key=media.key, created_at=clock.now()
        )
    )
    if old_media is not None:
        db.delete(old_media)
        remove_file_after_commit(db, settings.media_dir, old_media)
    db.commit()
    bank = build_bank(db, ref, household.id)
    word = bank.get(word_id)
    assert word is not None
    return word_out(bank, word)


@router.delete(
    "/households/{household_id}/pictures/{word_id}",
    operation_id="deletePicture",
    status_code=204,
)
def delete_picture(household: HouseholdDep, word_id: str, db: DbDep, settings: SettingsDep) -> None:
    assert household.id is not None
    row = _picture_upload(db, household.id, word_id)
    if row is None:
        raise Problem(404, "no_uploaded_picture", "no uploaded picture for this word")
    media = db.get(MediaFile, row.media_key)
    db.delete(row)
    db.flush()
    if media is not None:
        db.delete(media)
        remove_file_after_commit(db, settings.media_dir, media)
    db.commit()


def _picture_upload(db: Session, household_id: int, word_id: str) -> PictureUpload | None:
    return db.exec(
        select(PictureUpload).where(
            PictureUpload.household_id == household_id, PictureUpload.word_id == word_id
        )
    ).first()


@router.get("/households/{household_id}/recordings", operation_id="listRecordings")
def list_recordings(household: HouseholdDep, db: DbDep) -> list[RecordingOut]:
    rows = db.exec(
        select(WordRecording)
        .where(WordRecording.household_id == household.id)
        .order_by(WordRecording.id)  # type: ignore[arg-type]
    )
    return [recording_out(r) for r in rows]


def check_recording_word_id(ref: Reference, bank: WordBank, word_id: str) -> None:
    if word_id.startswith(MODEL_PREFIX):
        parsed = parse_model_id(word_id)
        phoneme = ref.phonemes.get(parsed[1]) if parsed else None
        if phoneme is None or phoneme.kind != "consonant":
            raise Problem(
                422,
                "bad_model_id",
                "a sound model id is model:<isolation|syllable>:<consonant id>:<label>",
            )
    elif bank.get(word_id) is None:
        raise Problem(422, "unknown_word", f"unknown word {word_id!r}", word=word_id)


@router.post(
    "/households/{household_id}/recordings",
    operation_id="uploadRecording",
    status_code=201,
    responses={415: {"description": "Not an audio recording"}},
)
async def upload_recording(
    household: HouseholdDep,
    word_id: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    settings: SettingsDep,
) -> RecordingOut:
    """A parent's model for a word (recordings take priority over TTS), or an isolation or
    syllable model with word_id `model:<level>:<phoneme_id>:<label>` (SPEC 6, 9.2)."""
    assert household.id is not None
    check_recording_word_id(ref, build_bank(db, ref, household.id), word_id)
    media = await store_upload(
        db, settings.media_dir, household.id, "word_recording", file, clock.now()
    )
    row = WordRecording(
        household_id=household.id,
        word_id=word_id,
        recording_key=media.key,
        created_at=clock.now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return recording_out(row)


@router.delete(
    "/households/{household_id}/recordings/{recording_id}",
    operation_id="deleteRecording",
    status_code=204,
)
def delete_recording(
    household: HouseholdDep, recording_id: int, db: DbDep, settings: SettingsDep
) -> None:
    row = db.get(WordRecording, recording_id)
    if row is None or row.household_id != household.id:
        raise Problem(404, "not_found", "Not Found")
    media = db.get(MediaFile, row.recording_key)
    db.delete(row)
    db.flush()
    if media is not None:
        db.delete(media)
        remove_file_after_commit(db, settings.media_dir, media)
    db.commit()


# --- Redaction list (SPEC 16 privacy) ---------------------------------------------------------

RedactionText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
]


class RedactionTermIn(BaseModel):
    kind: RedactionKind  # slp, clinic, school, sibling, other
    text: RedactionText


class RedactionTermOut(RedactionTermIn):
    id: int


class RedactionListIn(BaseModel):
    terms: list[RedactionTermIn] = Field(max_length=200)


def redaction_terms(db: Session, household_id: int) -> list[RedactionTerm]:
    q = select(RedactionTerm).where(RedactionTerm.household_id == household_id)
    return list(db.exec(q.order_by(RedactionTerm.id)))  # type: ignore[arg-type]


def _term_out(t: RedactionTerm) -> RedactionTermOut:
    assert t.id is not None
    return RedactionTermOut(id=t.id, kind=t.kind, text=t.text)


@router.get("/households/{household_id}/redaction-terms", operation_id="listRedactionTerms")
def list_redaction_terms(household: HouseholdDep, db: DbDep) -> list[RedactionTermOut]:
    """The household's redaction list: what the redactor removes besides the child's names
    and dates (the SLP's name, the clinic, school, siblings)."""
    assert household.id is not None
    return [_term_out(t) for t in redaction_terms(db, household.id)]


@router.put("/households/{household_id}/redaction-terms", operation_id="replaceRedactionTerms")
def replace_redaction_terms(
    household: HouseholdDep, body: RedactionListIn, db: DbDep
) -> list[RedactionTermOut]:
    """Replace the whole list (the parent edits it as one list). Case-insensitive duplicates
    are dropped, keeping the first."""
    assert household.id is not None
    for old in redaction_terms(db, household.id):
        db.delete(old)
    seen: set[str] = set()
    for t in body.terms:
        key = " ".join(t.text.split()).casefold()
        if key in seen:
            continue
        seen.add(key)
        db.add(RedactionTerm(household_id=household.id, kind=t.kind, text=t.text))
    db.commit()
    return [_term_out(t) for t in redaction_terms(db, household.id)]


# --- Display settings (SPEC 6, TASK-31) -------------------------------------------------------


@router.get("/households/{household_id}/display-settings", operation_id="getDisplaySettings")
def get_display_settings(household: HouseholdDep) -> DisplaySettings:
    """How parent mode looks for this household. Unset keys come back as their defaults."""
    return read_display_settings(household)


@router.patch("/households/{household_id}/display-settings", operation_id="updateDisplaySettings")
def update_display_settings(
    household: HouseholdDep, body: DisplaySettingsPatch, db: DbDep
) -> DisplaySettings:
    """Change the keys sent; the rest keep their values. Returns the whole object."""
    result = apply_display_patch(household, body)
    db.add(household)
    db.commit()
    return result
