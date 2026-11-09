"""Confusion log quick-add (SPEC 12, TASK-9): real-life misunderstandings, logged from a phone.

An entry is what the child meant ("cookie"), what it sounded like ("tootie"), an optional
recording of the child saying it, and an automatic timestamp. Adding one is a single multipart
request so the quick-add screen saves with one tap. The recording is household media of kind
`confusion_audio`, served only through `GET /api/media/{key}` to members of the household
(SPEC 18).

Analysis (SPEC 12 steps 1 to 4, TASK-10): `POST .../confusion/analysis` reads every entry, adds
the meant word's transcription (word bank, then CMUdict), sends the entries it could transcribe
to the LLM (redacted, with the age in months) for substitutions and process ids, then counts,
ranks and runs the inconsistency check in the engine (app.engine.confusion) and stores the
result as a `ConfusionAnalysis`. `GET` returns the newest one with target suggestions worked out
for the child's current approach. `POST .../goals/from-confusion` turns chosen suggestions into
a draft goal (source 3, SPEC 8) through the same draft path as pasted SLP goals.
"""

from collections.abc import Mapping, Sequence
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, UploadFile
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlmodel import Session, col, select

from app.api.deps import (
    ChildDep,
    CmudictDep,
    LLMDep,
    ReferenceDep,
    SettingsDep,
    UserDep,
    load_child,
)
from app.api.goals import (
    GoalOut,
    Unmapped,
    child_redactor,
    draft_from_proposal,
    goal_out,
    replaced_draft,
    save_draft,
)
from app.children import child_age
from app.db import ClockDep, DbDep
from app.engine.cmudict import Lookup
from app.engine.confusion import (
    EntryLabels,
    InconsistentWord,
    ProcessCount,
    SubstitutionCount,
    Suggestion,
    Transcription,
    count_patterns,
    inconsistent_words,
    meant_transcription,
    normalise,
    process_rules,
    suggest_targets,
)
from app.engine.goals import GoalError
from app.engine.wordbank import WordBank
from app.household_data import build_bank
from app.llm import LLMInvalidReply, LLMNotConfigured, LLMUnavailable
from app.llm.redact import Redactor
from app.llm.schemas import ProposedTargetBase
from app.llm.tasks import ConfusionInput, label_confusions
from app.media import remove_file_after_commit, store_upload
from app.messages import Problem, Said, say
from app.models import Child, ConfusionAnalysis, ConfusionEntry, MediaFile
from app.progress import store_mention
from app.reference import Reference

router = APIRouter(tags=["confusion"])

# What was meant and what was heard: a word or a short phrase, trimmed (SPEC 12).
MAX_TEXT = 80
EntryText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)
]
DEFAULT_LIMIT = 100
MAX_LIMIT = 500
# Entries sent to the LLM in one analysis call (SPEC 12): a long log goes in several calls.
ENTRIES_PER_CALL = 100


class ConfusionEntryOut(BaseModel):
    id: int
    child_id: int
    meant: str
    heard: str
    audio_key: str | None  # a media key: play it through GET /api/media/{key}
    created_at: datetime


def entry_out(e: ConfusionEntry) -> ConfusionEntryOut:
    assert e.id is not None
    return ConfusionEntryOut(
        id=e.id,
        child_id=e.child_id,
        meant=e.meant,
        heard=e.heard,
        audio_key=e.audio_key,
        created_at=e.created_at,
    )


def child_entries(db: Session, child_id: int, limit: int | None = None) -> list[ConfusionEntry]:
    """The child's entries, newest first."""
    query = (
        select(ConfusionEntry)
        .where(ConfusionEntry.child_id == child_id)
        .order_by(col(ConfusionEntry.created_at).desc(), col(ConfusionEntry.id).desc())
    )
    if limit is not None:
        query = query.limit(limit)
    return list(db.exec(query))


def delete_entry_audio(db: Session, media_dir: Path, household_id: int, key: str | None) -> None:
    """Remove an entry's recording (row and file), if it belongs to this household."""
    if key is None:
        return
    media = db.get(MediaFile, key)
    if media is not None and media.household_id == household_id:
        db.delete(media)
        remove_file_after_commit(db, media_dir, media)


@router.get("/children/{child_id}/confusion", operation_id="listConfusionEntries")
def list_entries(
    child: ChildDep,
    db: DbDep,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
) -> list[ConfusionEntryOut]:
    """The child's confusion log, newest first (at most `limit` entries)."""
    assert child.id is not None
    return [entry_out(e) for e in child_entries(db, child.id, limit)]


@router.post(
    "/children/{child_id}/confusion",
    operation_id="addConfusionEntry",
    status_code=201,
    responses={415: {"description": "Not an audio recording"}},
)
async def add_entry(
    child: ChildDep,
    meant: Annotated[EntryText, Form()],
    heard: Annotated[EntryText, Form()],
    db: DbDep,
    clock: ClockDep,
    settings: SettingsDep,
    file: Annotated[UploadFile | None, File()] = None,
) -> ConfusionEntryOut:
    """Log what the child meant and what it sounded like, with an optional recording."""
    assert child.id is not None
    now = clock.now()
    audio_key = None
    if file is not None:
        media = await store_upload(
            db, settings.media_dir, child.household_id, "confusion_audio", file, now
        )
        audio_key = media.key
    row = ConfusionEntry(
        child_id=child.id, meant=meant, heard=heard, audio_key=audio_key, created_at=now
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return entry_out(row)


@router.delete("/confusion/{entry_id}", operation_id="deleteConfusionEntry", status_code=204)
def delete_entry(entry_id: int, db: DbDep, user: UserDep, settings: SettingsDep) -> None:
    """Delete an entry and its recording."""
    row = db.get(ConfusionEntry, entry_id)
    if row is None:
        raise Problem(404, "not_found", "Not Found")
    child = load_child(db, user, row.child_id)
    key = row.audio_key
    db.delete(row)
    db.flush()
    delete_entry_audio(db, settings.media_dir, child.household_id, key)
    db.commit()


# --- analysis (SPEC 12 steps 1 to 4, TASK-10) -------------------------------------------------

MENTION_TO_SLP = (
    "Some words come out differently each time. Mention this to your SLP: very inconsistent "
    "errors can point to a motor-planning difference that needs a different approach."
)


class SubstitutionLabel(BaseModel):
    from_phoneme: str
    to_phoneme: str | None  # None: left out


class EntryLabelOut(BaseModel):
    """What the LLM said about one entry it was sent."""

    entry_id: int
    meant: str
    heard: str
    substitutions: list[SubstitutionLabel]
    process_ids: list[str]  # empty: no listed process explains it
    unmapped: str | None = None  # the LLM's own words on what it couldn't label


class UnmappedWord(BaseModel):
    """An entry that was not sent to the LLM, and why: `not_in_dictionary` (neither the word
    bank nor CMUdict knows the meant word) or `private` (the redactor changed the meant or heard
    text, e.g. the child's name; nothing identifying is sent, SPEC 16)."""

    entry_id: int
    meant: str
    reason: Literal["not_in_dictionary", "private"]


class StoredResult(BaseModel):
    """`CONFUSION_ANALYSIS.result` as stored (SPEC 6): what the run found. The counts and the
    ranking are not stored; they are worked out from `labels` on every read (SPEC 12 step 3),
    and suggestions follow the child's current approach (like age-norm flags). Rows stored
    before SPEC 1.54 also hold `processes` and `substitutions`, which reads ignore."""

    labels: list[EntryLabelOut]
    unmapped_words: list[UnmappedWord]
    inconsistent_words: list[InconsistentWord]
    min_heard_forms: int  # the threshold the check ran with (content/analysis.yaml)
    mention_to_slp: Said | None


class AnalysisResult(StoredResult):
    """A result with its counts: ranked processes and substitutions from the labels."""

    processes: list[ProcessCount]  # ranked by entries explained
    substitutions: list[SubstitutionCount]  # ranked by entries


class AnalysisSuggestion(Suggestion):
    reason: Said | None = None  # why there is no pick for this approach


class ConfusionAnalysisOut(AnalysisResult):
    id: int
    child_id: int
    created_at: datetime
    entry_ids: list[int]  # the entries read; deleted ones may still be named here
    new_entries: int  # entries logged since (not in entry_ids): re-run to include them
    removed_entries: int  # entry_ids no longer in the log
    suggestions: list[AnalysisSuggestion]  # ranked targets for the child's current approach


def counted(
    ref: Reference, labels: Sequence[EntryLabelOut]
) -> tuple[list[ProcessCount], list[SubstitutionCount]]:
    """Step 3 from the stored labels, each substitution attributed to the labelled processes
    whose reference rules match it (SPEC 12)."""
    return count_patterns(
        [
            EntryLabels(
                entry_id=lab.entry_id,
                substitutions=tuple((s.from_phoneme, s.to_phoneme) for s in lab.substitutions),
                process_ids=tuple(lab.process_ids),
            )
            for lab in labels
        ],
        list(ref.processes),
        process_rules(ref),
    )


def stored_result(ref: Reference, row: ConfusionAnalysis) -> AnalysisResult:
    """A stored result with the counts worked out from its labels and the current reference
    rules (SPEC 12 step 3). Counts an older row stored (before 1.54) are ignored, so rows from
    before 1.31 (when a process got every substitution of its entries) read attributed too."""
    stored = StoredResult.model_validate(row.result)
    processes, substitutions = counted(ref, stored.labels)
    return AnalysisResult(**stored.model_dump(), processes=processes, substitutions=substitutions)


def latest_analysis(db: Session, child_id: int) -> ConfusionAnalysis | None:
    return db.exec(
        select(ConfusionAnalysis)
        .where(ConfusionAnalysis.child_id == child_id)
        .order_by(col(ConfusionAnalysis.created_at).desc(), col(ConfusionAnalysis.id).desc())
        .limit(1)
    ).first()


def suggestions_for(
    ref: Reference, child: Child, result: AnalysisResult
) -> list[AnalysisSuggestion]:
    approach = ref.approaches.get(child.approach_id)
    kinds = approach.target_kinds if approach else ("pattern", "sound", "sound_position")
    consonants = {p.id for p in ref.phonemes.values() if p.kind == "consonant"}
    known = [p for p in result.processes if p.process_id in ref.processes]
    out = []
    for s in suggest_targets(known, kinds, consonants):
        reason = None
        if s.pick is None:
            reason = say(
                "confusion_no_target",
                f"approach {child.approach_id!r} practises sounds, and these entries name no "
                f"consonant that {s.process_id!r} changes",
                process_id=s.process_id,
                approach=child.approach_id,
            )
        out.append(AnalysisSuggestion(**s.model_dump(), reason=reason))
    return out


def analysis_out(
    db: Session, ref: Reference, child: Child, row: ConfusionAnalysis
) -> ConfusionAnalysisOut:
    assert row.id is not None and child.id is not None
    result = stored_result(ref, row)
    current = {e.id for e in child_entries(db, child.id)}
    read = set(row.entry_ids)
    return ConfusionAnalysisOut(
        **result.model_dump(),
        id=row.id,
        child_id=row.child_id,
        created_at=row.created_at,
        entry_ids=list(row.entry_ids),
        new_entries=len(current - read),
        removed_entries=len(read - current),
        suggestions=suggestions_for(ref, child, result),
    )


def bank_transcriptions(bank: WordBank) -> dict[str, Transcription]:
    """Normalised word -> transcription for every bank word (seed first, then household)."""
    out: dict[str, Transcription] = {}
    for w in bank.words.values():
        out.setdefault(normalise(w.word), tuple(tuple(s) for s in w.ipa))
    return out


def analyse(
    ref: Reference,
    llm: object,
    entries: Sequence[ConfusionEntry],
    bank: Mapping[str, Transcription],
    lookup: Lookup | None,
    redactor: Redactor,
    age_months: int,
) -> AnalysisResult:
    """Steps 1 to 4 for these entries. Raises the LLM errors; nothing is stored here."""
    sent: list[ConfusionEntry] = []
    inputs: list[ConfusionInput] = []
    unmapped: list[UnmappedWord] = []
    for e in entries:
        assert e.id is not None
        if redactor.redact(e.meant).text != e.meant or redactor.redact(e.heard).text != e.heard:
            unmapped.append(UnmappedWord(entry_id=e.id, meant=e.meant, reason="private"))
            continue
        ipa = meant_transcription(e.meant, bank, lookup)
        if ipa is None:
            unmapped.append(UnmappedWord(entry_id=e.id, meant=e.meant, reason="not_in_dictionary"))
            continue
        sent.append(e)
        inputs.append(
            ConfusionInput(meant=e.meant, meant_ipa=[list(s) for s in ipa], heard=e.heard)
        )
    replies: dict[int, object] = {}
    # At most ENTRIES_PER_CALL entries per call, so a long log stays inside the model's limits
    # (SPEC 12). Each chunk is numbered from 0; any call failing fails the run.
    for start in range(0, len(inputs), ENTRIES_PER_CALL):
        chunk = inputs[start : start + ENTRIES_PER_CALL]
        reply = label_confusions(llm, ref, chunk, age_months)  # type: ignore[arg-type]
        for lab in reply.entries:
            # An index outside the chunk, or one already seen, is ignored (first wins).
            if 0 <= lab.entry < len(chunk) and start + lab.entry not in replies:
                replies[start + lab.entry] = lab
    labels: list[EntryLabelOut] = []
    for i, e in enumerate(sent):
        assert e.id is not None
        lab = replies.get(i)
        subs = [
            SubstitutionLabel(from_phoneme=s.from_phoneme, to_phoneme=s.to_phoneme)
            for s in getattr(lab, "substitutions", [])
        ]
        labels.append(
            EntryLabelOut(
                entry_id=e.id,
                meant=e.meant,
                heard=e.heard,
                substitutions=subs,
                process_ids=list(dict.fromkeys(getattr(lab, "process_ids", []))),
                unmapped=getattr(lab, "unmapped", None),
            )
        )
    processes, substitutions = counted(ref, labels)
    threshold = ref.analysis.inconsistency_min_heard_forms
    inconsistent = inconsistent_words(((e.meant, e.heard) for e in entries), threshold)
    mention = (
        say("mention_to_slp", MENTION_TO_SLP, words=len(inconsistent)) if inconsistent else None
    )
    return AnalysisResult(
        labels=labels,
        unmapped_words=unmapped,
        processes=processes,
        substitutions=substitutions,
        inconsistent_words=inconsistent,
        min_heard_forms=threshold,
        mention_to_slp=mention,
    )


LLM_ERRORS = {
    502: {"description": "The LLM's replies didn't validate, retries included"},
    503: {"description": "The LLM is not configured or unavailable"},
}


@router.post(
    "/children/{child_id}/confusion/analysis",
    operation_id="analyseConfusion",
    status_code=201,
    responses=LLM_ERRORS,
)
def run_analysis(
    child: ChildDep,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    llm: LLMDep,
    cmudict: CmudictDep,
) -> ConfusionAnalysisOut:
    """Analyse the whole confusion log and store the result. A failed LLM call stores nothing."""
    assert child.id is not None
    entries = child_entries(db, child.id)
    if not entries:
        raise Problem(422, "confusion_no_entries", "the confusion log has no entries yet")
    now = clock.now()
    bank = bank_transcriptions(build_bank(db, ref, child.household_id))
    try:
        result = analyse(
            ref,
            llm,
            entries,
            bank,
            cmudict,
            child_redactor(db, child),
            child_age(child, now.date()),
        )
    except LLMNotConfigured:
        raise Problem(
            503,
            "analysis_llm_not_configured",
            "The LLM is not configured on this server, so the confusion log can't be analysed.",
        ) from None
    except LLMUnavailable as e:
        raise Problem(
            503,
            "analysis_llm_unavailable",
            f"{str(e).capitalize()}. Try again later.",
            cause=e.cause,
        ) from None
    except LLMInvalidReply as e:
        raise Problem(
            502,
            "analysis_llm_invalid_reply",
            f"{str(e).capitalize()}. Try again.",
            retries=e.retries,
        ) from None
    row = ConfusionAnalysis(
        child_id=child.id,
        entry_ids=[e.id for e in entries if e.id is not None],
        result=result.model_dump(mode="json", exclude={"processes", "substitutions"}),
        created_at=now,
    )
    db.add(row)
    db.flush()
    if result.mention_to_slp is not None:
        # Shown with the scheduler's suggestions (SPEC 12, TASK-13); deduplicated there.
        assert row.id is not None
        store_mention(
            db,
            child.id,
            row.id,
            result.mention_to_slp,
            [w.meant for w in result.inconsistent_words],
            now,
        )
    db.commit()
    db.refresh(row)
    return analysis_out(db, ref, child, row)


@router.get("/children/{child_id}/confusion/analysis", operation_id="getConfusionAnalysis")
def get_analysis(child: ChildDep, db: DbDep, ref: ReferenceDep) -> ConfusionAnalysisOut | None:
    """The newest analysis, or null when the log has never been analysed."""
    assert child.id is not None
    row = latest_analysis(db, child.id)
    return analysis_out(db, ref, child, row) if row else None


class FromConfusionIn(BaseModel):
    process_ids: list[str] = Field(min_length=1)  # suggestions to turn into targets
    replaces_goal_id: int | None = None  # "regenerate": the old draft is archived

    @field_validator("process_ids")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))


class _AnalysisTarget(ProposedTargetBase):
    process_id: str | None = None
    phoneme_id: str | None = None


class _AnalysisProposal(BaseModel):
    targets: list[_AnalysisTarget]
    unmapped: list = []  # type: ignore[type-arg]
    suggested_approach_id: str | None = None


@router.post(
    "/children/{child_id}/goals/from-confusion",
    operation_id="createGoalFromConfusion",
    status_code=201,
    tags=["goals"],
)
def create_from_confusion(
    child: ChildDep, body: FromConfusionIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> GoalOut:
    """Source 3 (SPEC 8): the chosen suggestions of the newest analysis become a draft goal at
    word level, built by the engine like every other draft (word lists, pair sets, merges and
    notes). No second LLM call: the analysis already labelled the entries. A suggestion with
    nothing this approach can practise is listed as not mapped, with the reason."""
    assert child.id is not None
    now = clock.now()
    replaces = replaced_draft(db, child, body.replaces_goal_id)
    row = latest_analysis(db, child.id)
    if row is None:
        raise Problem(409, "confusion_no_analysis", "analyse the confusion log first")
    result = stored_result(ref, row)
    by_process = {s.process_id: s for s in suggestions_for(ref, child, result)}
    for pid in body.process_ids:
        if pid not in by_process:
            raise Problem(
                422,
                "not_in_analysis",
                f"{pid!r} is not among the newest analysis's suggestions",
                process_id=pid,
            )
    chosen = sorted((by_process[pid] for pid in body.process_ids), key=lambda s: s.rank)
    targets: list[_AnalysisTarget] = []
    unmapped: list[Unmapped] = []
    for s in chosen:
        name = ref.processes[s.process_id].name
        if s.pick is None:
            why = s.reason
            assert why is not None
            unmapped.append(Unmapped(text=name, reason=why.text, code=why.code, params=why.params))
            continue
        targets.append(
            _AnalysisTarget(
                kind=s.pick.kind,
                process_id=s.pick.process_id,
                phoneme_id=s.pick.phoneme_id,
                source_text=name,
            )
        )
    bank = build_bank(db, ref, child.household_id)
    age = child_age(child, now.date())
    try:
        drafted, more, notes = draft_from_proposal(
            ref,
            bank,
            child,
            _AnalysisProposal(targets=targets),
            age,  # type: ignore[arg-type]
        )
    except GoalError as e:
        raise Problem.of(422, e.said) from None
    goal = save_draft(
        db,
        child,
        "confusion",
        drafted,
        now,
        unmapped=[*unmapped, *more],  # draft_from_proposal's items are coded Unmapped
        notes=notes,
        replaces=replaces,
    )
    return goal_out(db, ref, bank, goal, child, now.date())
