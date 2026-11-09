"""Household words (SPEC 5.4, TASK-15): words a parent adds (a pet's name, a favourite toy),
stored per household and used like seed words (`hw:<id>` in word ids).

Transcription resolution, the same for the preview and for saving without sounds:

1. the bank: a seed word or a live household word with the same spelling is a duplicate (409
   `household_word_duplicate`), never a second entry;
2. the CMUdict file at `CMUDICT_PATH`, when it is readable (a phrase word by word);
3. the LLM task `transcription`, when the LLM is configured with a key and the word passes the
   household's redactors (a child's name or nickname, or a redaction-list entry, is never sent);
   any LLM failure falls through quietly;
4. manual: the parent picks the sounds from the phoneme list.

Only a dictionary transcription is confirmed; an assistant suggestion is shown for the parent
to check, and what they save is stored as `parent`. Pictures: an `emoji:` key here, or an
upload through the existing picture route (`PUT .../pictures/hw:<id>`). A word with neither is
unpicturable and listed with the seed words that need a picture.

Delete: refused (409 `household_word_in_use`) while an active target's word list or a draft
goal names the word. Otherwise its picture and recordings go; the row goes too unless history
(attempts, other targets, goals) names it, in which case it is kept with `deleted_at` so the
`hw:` id stays valid, and leaves the bank and the lists.
"""

import logging
import re
from typing import Annotated, Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlmodel import Session, select

from app.api.deps import CmudictDep, HouseholdDep, LLMDep, ReferenceDep, SettingsDep
from app.api.households import redaction_terms
from app.db import ClockDep, DbDep
from app.engine.transcription import check_transcription, dictionary_transcription, spelling_key
from app.engine.wordbank import WordBank
from app.household_data import build_bank, hw_id, live_household_words
from app.llm import LLMError
from app.llm.redact import RedactionTerm as Term
from app.llm.redact import Redactor
from app.llm.tasks import transcribe_word
from app.media import remove_file_after_commit
from app.messages import Problem
from app.models import (
    Attempt,
    Child,
    Goal,
    Household,
    HouseholdWord,
    MediaFile,
    PictureUpload,
    PracticeSession,
    Target,
    TargetWord,
    WordRecording,
)
from app.models.types import IpaSource
from app.pictures import EmojiPictureProvider, Picture
from app.reference import Reference

log = logging.getLogger(__name__)
router = APIRouter(tags=["household words"])

# Letters (any script) in words joined by a space, hyphen or apostrophe: "Zoë's ted-dy".
SPELLING = re.compile(r"^[^\W\d_]+(?:[ '\u2019-][^\W\d_]+)*$")
MAX_WORD = 40

Syllables = Annotated[
    list[Annotated[list[Annotated[str, StringConstraints(max_length=8)]], Field(max_length=8)]],
    Field(max_length=10),
]
Category = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=30)]
AgeMonths = Annotated[int, Field(ge=1, le=216)]
WordText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class HouseholdWordOut(BaseModel):
    id: int
    word_id: str  # hw:<id>, as word lists, attempts and pictures name it
    word: str
    ipa: list[list[str]]
    ipa_source: IpaSource  # dictionary, or parent (checked or picked by the parent)
    categories: list[str]
    min_age_months: int | None
    picture_key: str  # an emoji: key, or "" (an upload resolves first either way)
    picture: Picture | None  # None = unpicturable: left out until a parent adds a picture


class TranscriptionIn(BaseModel):
    word: WordText


class TranscriptionOut(BaseModel):
    word: str
    # dictionary: CMUdict; assistant: the LLM's suggestion, for the parent to check; manual: the
    # parent picks the sounds (ipa is null).
    route: Literal["dictionary", "assistant", "manual"]
    ipa: list[list[str]] | None
    confirmed: bool  # True only for the dictionary route


def _categories(value: list[str] | None) -> list[str] | None:
    if value is None:
        return None
    out: list[str] = []
    for c in value:
        if c and c not in out:
            out.append(c)
    return out


class HouseholdWordIn(BaseModel):
    word: WordText
    ipa: Syllables | None = None  # None: transcribe from the dictionary, or 422 needs_sounds
    categories: Annotated[list[Category], Field(max_length=10)] = []
    min_age_months: AgeMonths | None = None
    picture_key: str = ""

    _clean_categories = field_validator("categories")(_categories)


class HouseholdWordPatch(BaseModel):
    """Only the fields sent change; `min_age_months: null` clears it. The spelling is fixed:
    delete the word and add it again to change it."""

    ipa: Syllables | None = None
    categories: Annotated[list[Category], Field(max_length=10)] | None = None
    min_age_months: AgeMonths | None = None
    picture_key: str | None = None

    _clean_categories = field_validator("categories")(_categories)


# --- Helpers ---------------------------------------------------------------------------------


def _word_text(word: str) -> str:
    text = " ".join(word.split())
    if len(text) > MAX_WORD or not SPELLING.match(text):
        raise Problem(
            422,
            "household_word_spelling",
            "a word is letters, with spaces, hyphens or apostrophes between them",
        )
    return text


def _check_duplicate(bank: WordBank, word: str) -> None:
    key = spelling_key(word)
    for w in bank.words.values():
        if spelling_key(w.word) == key:
            raise Problem(
                409, "household_word_duplicate", f"{w.word!r} is already a word", word=w.id
            )


def _check_ipa(ref: Reference, ipa: list[list[str]]) -> None:
    said = check_transcription(ref, ipa)
    if said is not None:
        raise Problem.of(422, said)


def _check_picture_key(key: str) -> None:
    if key and EmojiPictureProvider().resolve(key) is None:
        raise Problem(
            422,
            "bad_picture_key",
            "a picture is an emoji (emoji:🐶); upload a photo through the picture route",
        )


def _ipa_source(word: str, ipa: list[list[str]], lookup: CmudictDep) -> IpaSource:
    found = dictionary_transcription(word, lookup)
    if found is not None and [list(s) for s in found] == ipa:
        return "dictionary"
    return "parent"


def _private(db: Session, household: Household, word: str) -> bool:
    """True when any of the household's redactors would change the word: a child's name or
    nickname, or an entry on the redaction list (SPEC 16). Such a word is never sent."""
    assert household.id is not None
    terms = [Term(kind=t.kind, text=t.text) for t in redaction_terms(db, household.id)]
    redactors = [Redactor(child_name="", terms=terms)]
    children = db.exec(select(Child).where(Child.household_id == household.id))
    redactors += [
        Redactor(child_name=c.name, nicknames=c.nicknames, dob=c.dob, terms=terms) for c in children
    ]
    return any(r.redact(word).text != word for r in redactors)


def _row(db: Session, household: Household, household_word_id: int) -> HouseholdWord:
    row = db.get(HouseholdWord, household_word_id)
    if row is None or row.household_id != household.id or row.deleted_at is not None:
        raise Problem(404, "not_found", "Not Found")
    return row


def _out(bank: WordBank, row: HouseholdWord) -> HouseholdWordOut:
    assert row.id is not None
    word = bank.get(hw_id(row))
    return HouseholdWordOut(
        id=row.id,
        word_id=hw_id(row),
        word=row.word,
        ipa=row.ipa,
        ipa_source=row.ipa_source,
        categories=row.categories,
        min_age_months=row.min_age_months,
        picture_key=row.picture_key,
        picture=bank.picture(word) if word is not None else None,
    )


def _proposal_word_ids(proposal: dict[str, Any]) -> set[str]:
    return {
        w.get("word_id")
        for t in proposal.get("targets", [])
        for w in t.get("words", [])
        if isinstance(w, dict)
    }


# --- Routes ----------------------------------------------------------------------------------


@router.get("/households/{household_id}/household-words", operation_id="listHouseholdWords")
def list_household_words(
    household: HouseholdDep, db: DbDep, ref: ReferenceDep
) -> list[HouseholdWordOut]:
    assert household.id is not None
    bank = build_bank(db, ref, household.id)
    return [_out(bank, r) for r in live_household_words(db, household.id)]


@router.post(
    "/households/{household_id}/household-words/transcription",
    operation_id="previewTranscription",
    responses={409: {"description": "Already a word in the bank"}},
)
def preview_transcription(
    household: HouseholdDep,
    body: TranscriptionIn,
    db: DbDep,
    ref: ReferenceDep,
    cmudict: CmudictDep,
    llm: LLMDep,
) -> TranscriptionOut:
    """Where the word's sounds would come from (SPEC 5.4). Saves nothing."""
    assert household.id is not None
    word = _word_text(body.word)
    _check_duplicate(build_bank(db, ref, household.id), word)
    found = dictionary_transcription(word, cmudict)
    if found is not None:
        ipa = [list(s) for s in found]
        if check_transcription(ref, ipa) is None:
            return TranscriptionOut(word=word, route="dictionary", ipa=ipa, confirmed=True)
    if llm.configured and llm.has_key and not _private(db, household, word):
        try:
            reply = transcribe_word(llm, ref, word)
        except LLMError as e:
            log.warning("household word transcription fell back to manual entry: %s", e)
        else:
            ipa = [list(s) for s in reply.syllables]
            if check_transcription(ref, ipa) is None:
                return TranscriptionOut(word=word, route="assistant", ipa=ipa, confirmed=False)
    return TranscriptionOut(word=word, route="manual", ipa=None, confirmed=False)


@router.post(
    "/households/{household_id}/household-words",
    operation_id="addHouseholdWord",
    status_code=201,
    responses={409: {"description": "Already a word in the bank"}},
)
def add_household_word(
    household: HouseholdDep,
    body: HouseholdWordIn,
    db: DbDep,
    ref: ReferenceDep,
    cmudict: CmudictDep,
) -> HouseholdWordOut:
    """Add a word with the sounds the parent checked, or with none to take the dictionary's
    (422 `household_word_needs_sounds` when it doesn't have the word)."""
    assert household.id is not None
    word = _word_text(body.word)
    _check_duplicate(build_bank(db, ref, household.id), word)
    _check_picture_key(body.picture_key)
    if body.ipa is None:
        found = dictionary_transcription(word, cmudict)
        if found is None:
            raise Problem(
                422, "household_word_needs_sounds", "the dictionary doesn't have this word"
            )
        ipa, source = [list(s) for s in found], "dictionary"
        _check_ipa(ref, ipa)
    else:
        ipa = body.ipa
        _check_ipa(ref, ipa)
        source = _ipa_source(word, ipa, cmudict)
    row = HouseholdWord(
        household_id=household.id,
        word=word,
        ipa=ipa,
        ipa_source=source,  # type: ignore[arg-type]
        picture_key=body.picture_key,
        categories=body.categories,
        min_age_months=body.min_age_months,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _out(build_bank(db, ref, household.id), row)


@router.patch(
    "/households/{household_id}/household-words/{household_word_id}",
    operation_id="updateHouseholdWord",
)
def update_household_word(
    household: HouseholdDep,
    household_word_id: int,
    body: HouseholdWordPatch,
    db: DbDep,
    ref: ReferenceDep,
    cmudict: CmudictDep,
) -> HouseholdWordOut:
    """Correct a word's sounds, categories, youngest age or emoji picture."""
    assert household.id is not None
    row = _row(db, household, household_word_id)
    sent = body.model_fields_set
    if "ipa" in sent and body.ipa is not None:
        _check_ipa(ref, body.ipa)
        row.ipa = body.ipa
        row.ipa_source = _ipa_source(row.word, body.ipa, cmudict)
    if "categories" in sent and body.categories is not None:
        row.categories = body.categories
    if "min_age_months" in sent:
        row.min_age_months = body.min_age_months
    if "picture_key" in sent and body.picture_key is not None:
        _check_picture_key(body.picture_key)
        row.picture_key = body.picture_key
    db.add(row)
    db.commit()
    db.refresh(row)
    return _out(build_bank(db, ref, household.id), row)


@router.delete(
    "/households/{household_id}/household-words/{household_word_id}",
    operation_id="deleteHouseholdWord",
    status_code=204,
    responses={409: {"description": "An active target or a draft goal uses the word"}},
)
def delete_household_word(
    household: HouseholdDep,
    household_word_id: int,
    db: DbDep,
    settings: SettingsDep,
    clock: ClockDep,
) -> None:
    assert household.id is not None
    row = _row(db, household, household_word_id)
    wid = hw_id(row)
    child_ids = list(db.exec(select(Child.id).where(Child.household_id == household.id)))
    targets = list(
        db.exec(
            select(Target.status)
            .join(TargetWord, TargetWord.target_id == Target.id)  # type: ignore[arg-type]
            .where(Target.child_id.in_(child_ids), TargetWord.word_id == wid)  # type: ignore[union-attr,attr-defined]
        )
    )
    goals = [
        g.status
        for g in db.exec(select(Goal).where(Goal.child_id.in_(child_ids)))  # type: ignore[union-attr,attr-defined]
        if wid in _proposal_word_ids(g.proposal)
    ]
    active = sum(s == "active" for s in targets)
    drafts = sum(s == "draft" for s in goals)
    if active or drafts:
        raise Problem(
            409,
            "household_word_in_use",
            f"{row.word!r} is in {active} active target(s) and {drafts} draft goal(s)",
            targets=active,
            drafts=drafts,
        )
    attempted = db.exec(
        select(Attempt.id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .where(
            PracticeSession.child_id.in_(child_ids),  # type: ignore[union-attr,attr-defined]
            (Attempt.word_id == wid) | (Attempt.heard_word_id == wid),  # type: ignore[operator]
        )
    ).first()

    media: list[MediaFile] = []
    for upload in db.exec(
        select(PictureUpload).where(
            PictureUpload.household_id == household.id, PictureUpload.word_id == wid
        )
    ):
        media.append(db.get(MediaFile, upload.media_key))  # type: ignore[arg-type]
        db.delete(upload)
    for rec in db.exec(
        select(WordRecording).where(
            WordRecording.household_id == household.id, WordRecording.word_id == wid
        )
    ):
        media.append(db.get(MediaFile, rec.recording_key))  # type: ignore[arg-type]
        db.delete(rec)
    db.flush()
    for m in media:
        if m is not None:
            db.delete(m)
            remove_file_after_commit(db, settings.media_dir, m)
    if targets or goals or attempted is not None:
        row.deleted_at = clock.now()
        db.add(row)
    else:
        db.delete(row)
    db.commit()
