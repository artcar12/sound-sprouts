"""Practice sessions and attempts (SPEC 10).

Starting a session closes any open one for the child (ended_at = its last attempt, or its start
if it has none) and runs the scheduler's `evaluate` for it, then plans through the approach's
scheduler (`app.progress`, SPEC 11) and returns rounds as a union
discriminated on `activity_id` (say_it, minimal_pairs, listening). Listening logs one attempt
per word with `result = null` (an exposure); only unscored activities may send a null result,
and summaries count exposures apart from attempts (SPEC 9.3). `POST /sessions/{id}/end` closes
the same way (evaluate included) and is idempotent: a session is evaluated once, when it
closes, and its summary lists the suggestions that raised. Attempt batches are idempotent
through `client_id`; a batch is validated as a whole and either logged (new ids) or refused
(422) with nothing logged. Attempts that arrive after a session closed (an offline batch) are
still logged.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Request, UploadFile
from pydantic import BaseModel, Field, TypeAdapter
from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.attributes import set_committed_value
from sqlmodel import Session, select

from app.api.deps import ChildDep, ReferenceDep, SessionDep, SettingsDep
from app.api.schemas import SuggestionOut
from app.auto_assist import AutoSuggestionOut, assess_attempts
from app.children import (
    refresh_age_defaults,
)
from app.db import ClockDep, DbDep
from app.engine.activities import Round, get_activity
from app.engine.inputs import AttemptResult, RecentAttempt
from app.engine.planner import SessionPlan, SkippedEntry, build_rounds
from app.household_data import (
    HW_PREFIX,
    MODEL_PREFIX,
    parse_hw_id,
    parse_model_id,
)
from app.media import store_upload
from app.messages import Problem
from app.models import Attempt, Child, HouseholdWord, MediaFile, PracticeSession, Target
from app.models.integrity import ERROR_TYPES
from app.models.types import AttemptScorer
from app.progress import (
    evaluate_session,
    plan_for_child,
    practice_state,
    scheduler_for,
    session_suggestions,
)
from app.reference import Reference
from app.reference.models import Level

router = APIRouter(tags=["sessions"])

# Recent attempts passed to the planner for word selection (at least selection.RECENT_WINDOW).
RECENT_ATTEMPTS = 50
_rounds = TypeAdapter(list[Round])


class SessionDetail(BaseModel):
    id: int
    child_id: int
    started_at: datetime
    ended_at: datetime | None
    plan: SessionPlan
    rounds: list[Round]


class SessionStart(SessionDetail):
    """A new session: the plan and its rounds, tagged by activity_id."""


class PracticeCheck(BaseModel):
    """Whether Start practice would find something to practise now (TASK-63)."""

    ready: bool
    skipped: list[SkippedEntry]


class ScoreCounts(BaseModel):
    correct: int = 0
    close: int = 0
    not_yet: int = 0


class SessionSummary(BaseModel):
    id: int
    child_id: int
    started_at: datetime
    ended_at: datetime | None
    attempt_count: int  # scored attempts only; listening exposures are counted apart
    exposure_count: int = 0  # words heard in listening (result null, SPEC 9.3)
    scored: ScoreCounts
    suggestions: list[SuggestionOut]


class AttemptIn(BaseModel):
    client_id: uuid.UUID  # generated on the client; resending it never logs twice
    target_id: int | None = None
    word_id: Annotated[str, Field(min_length=1, max_length=200)]
    activity_id: str
    level: Level | None = None
    heard_word_id: str | None = None  # minimal pairs: the picture the parent tapped
    result: AttemptResult | None = None  # null only for unscored activities
    error_process_id: str | None = None  # a process id, "distortion" or "other"
    scorer: AttemptScorer | None = "parent"
    recording_key: str | None = None
    created_at: datetime | None = None  # when it happened (offline batches); default now


class AttemptBatch(BaseModel):
    attempts: list[AttemptIn] = Field(min_length=1, max_length=500)


class AttemptBatchResult(BaseModel):
    accepted: list[uuid.UUID]  # logged now
    duplicates: list[uuid.UUID]  # already logged (or repeated in this batch); not logged again


class AttemptOut(BaseModel):
    id: int
    client_id: uuid.UUID
    session_id: int
    target_id: int | None
    word_id: str
    activity_id: str
    level: Level | None
    heard_word_id: str | None
    result: AttemptResult | None
    error_process_id: str | None
    scorer: AttemptScorer | None
    recording_key: str | None
    created_at: datetime
    # Auto-assist's suggestion for this attempt (SPEC 15), parent mode only; `result` above is
    # the parent's tap and stays the score of record.
    auto_suggestion: AutoSuggestionOut | None


class AttemptRecordingOut(BaseModel):
    recording_key: str  # send as an attempt's recording_key; play through GET /api/media/{key}


def close_session(db: Session, ref: Reference, session: PracticeSession, now: datetime) -> None:
    """End a session at its last attempt (or its start) and run the child's scheduler's
    `evaluate`, storing its suggestions (SPEC 10, 11). Idempotent: an ended session is left
    alone, so it is evaluated once. The close is claimed with a conditional UPDATE (`ended_at
    IS NULL`), so of two closes racing (an end call and the next start, or two tabs) only the
    one whose UPDATE changed the row evaluates (TASK-40). Does not commit."""
    if session.ended_at is not None:
        return
    last = db.exec(
        select(func.max(Attempt.created_at)).where(Attempt.session_id == session.id)
    ).one()
    # func.max bypasses the column type, so SQLite hands back a naive (UTC) datetime or text.
    if isinstance(last, str):
        last = datetime.fromisoformat(last)
    if last is not None and last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    ended = max(last, session.started_at) if last else session.started_at
    claimed = db.exec(
        update(PracticeSession)
        .where(
            PracticeSession.id == session.id,  # type: ignore[arg-type]
            PracticeSession.ended_at.is_(None),  # type: ignore[union-attr]
        )
        .values(ended_at=ended)
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:  # another request closed it first: it evaluated
        db.refresh(session)
        return
    set_committed_value(session, "ended_at", ended)
    evaluate_session(db, ref, session, now)


def _detail(model: type[SessionDetail], s: PracticeSession) -> SessionDetail:
    assert s.id is not None
    return model(
        id=s.id,
        child_id=s.child_id,
        started_at=s.started_at,
        ended_at=s.ended_at,
        plan=SessionPlan.model_validate(s.plan["plan"]),
        rounds=_rounds.validate_python(s.plan["rounds"]),
    )


def _summary(db: Session, s: PracticeSession) -> SessionSummary:
    assert s.id is not None
    counts = ScoreCounts()
    total = exposures = 0
    for result, n in db.exec(
        select(Attempt.result, func.count())
        .where(Attempt.session_id == s.id)
        .group_by(Attempt.result)
    ):
        if result is None:
            exposures += n
        else:
            total += n
            setattr(counts, result, n)
    return SessionSummary(
        id=s.id,
        child_id=s.child_id,
        started_at=s.started_at,
        ended_at=s.ended_at,
        attempt_count=total,
        exposure_count=exposures,
        scored=counts,
        suggestions=[
            SuggestionOut.model_validate(r, from_attributes=True)
            for r in session_suggestions(db, s)
        ],
    )


def recent_attempts(db: Session, child_id: int) -> list[RecentAttempt]:
    rows = db.exec(
        select(Attempt)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .where(PracticeSession.child_id == child_id)
        # Exposures are not recent use (SPEC 9.3): left out before the limit, so a session's
        # listening never pushes scored attempts out of the word rotation's window.
        .where(Attempt.result.is_not(None))  # type: ignore[union-attr]
        # Arrival order, not created_at: client and server clocks can disagree, and a retried
        # batch must not jump ahead of newer attempts. created_at is kept for display.
        .order_by(Attempt.id.desc())  # type: ignore[union-attr]
        .limit(RECENT_ATTEMPTS)
    )
    return [
        RecentAttempt(
            target_id=str(a.target_id) if a.target_id is not None else None,
            word_id=a.word_id,
            activity_id=a.activity_id,
            level=a.level,
            result=a.result,
        )
        for a in rows
    ]


@router.post(
    "/children/{child_id}/sessions",
    operation_id="startSession",
    status_code=201,
    responses={409: {"description": "Nothing to practice; detail lists the reasons"}},
)
def start_session(child: ChildDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> SessionStart:
    now = clock.now()
    today = now.date()
    assert child.id is not None
    refresh_age_defaults(db, ref, child, today)
    for open_session in db.exec(
        select(PracticeSession).where(
            PracticeSession.child_id == child.id,
            PracticeSession.ended_at.is_(None),  # type: ignore[union-attr]
        )
    ):
        close_session(db, ref, open_session, now)
    db.commit()

    approach = ref.approaches.get(child.approach_id)
    if approach is None:
        raise Problem(
            409,
            "approach_gone",
            f"approach {child.approach_id!r} is no longer in the reference data",
            approach=child.approach_id,
        )
    plan, state = plan_for_child(db, ref, child, approach, today)
    if not plan.activities:
        raise Problem(
            409,
            "nothing_to_practice",
            "nothing to practice",
            detail={
                "message": "nothing to practice",
                "skipped": [s.model_dump() for s in plan.skipped],
            },
        )
    assert state.bank is not None
    rounds = build_rounds(
        plan,
        state.child,
        {t.spec.id: t.spec for t in state.targets},
        state.bank,
        recent_attempts(db, child.id),
        state.recorded_models,
    )
    session = PracticeSession(
        child_id=child.id,
        started_at=now,
        plan={
            "plan": plan.model_dump(mode="json"),
            "rounds": [r.model_dump(mode="json") for r in rounds],
        },
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return _detail(SessionStart, session)  # type: ignore[return-value]


@router.get("/children/{child_id}/practice-check", operation_id="checkPractice")
def check_practice(child: ChildDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> PracticeCheck:
    """A read-only dry run of the plan Start would make (TASK-63, SPEC 10): `ready` is whether
    it has any activity, `skipped` the planner's coded reasons. Nothing is stored: no session
    is closed or opened and no scheduler state changes, so it can only predict Start, which
    stays the authority (a 409 there still lists the reasons)."""
    approach = ref.approaches.get(child.approach_id)
    if approach is None:
        return PracticeCheck(ready=False, skipped=[])
    scheduler, cfg = scheduler_for(approach)
    state = practice_state(db, ref, child, approach, clock.now().date(), with_bank=True)
    plan = scheduler.plan_session(state, cfg).plan
    return PracticeCheck(ready=bool(plan.activities), skipped=list(plan.skipped))


@router.get("/children/{child_id}/sessions", operation_id="listSessions")
def list_sessions(child: ChildDep, db: DbDep) -> list[SessionSummary]:
    rows = db.exec(
        select(PracticeSession)
        .where(PracticeSession.child_id == child.id)
        .order_by(PracticeSession.started_at.desc(), PracticeSession.id.desc())  # type: ignore[attr-defined,union-attr]
    )
    return [_summary(db, s) for s in rows]


@router.get("/sessions/{session_id}", operation_id="getSession")
def get_session(ctx: SessionDep) -> SessionDetail:
    return _detail(SessionDetail, ctx.session)


@router.post("/sessions/{session_id}/end", operation_id="endSession")
def end_session(ctx: SessionDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> SessionSummary:
    """Idempotent: ending an ended session returns the same summary, suggestions included."""
    close_session(db, ref, ctx.session, clock.now())
    db.commit()
    db.refresh(ctx.session)
    return _summary(db, ctx.session)


class _WordIds:
    def __init__(self, db: Session, ref: Reference, household_id: int) -> None:
        self.ref = ref
        self.hw = set(
            db.exec(select(HouseholdWord.id).where(HouseholdWord.household_id == household_id))
        )

    def ok(self, word_id: str) -> bool:
        if word_id.startswith(HW_PREFIX):
            return parse_hw_id(word_id) in self.hw
        if word_id.startswith(MODEL_PREFIX):
            parsed = parse_model_id(word_id)
            return parsed is not None and parsed[1] in self.ref.phonemes
        return word_id in self.ref.words


def _validate(
    db: Session, ref: Reference, child: Child, a: AttemptIn, words: _WordIds, targets: set[int]
) -> str | None:
    builder = get_activity(a.activity_id)
    if builder is None:
        return f"unknown activity {a.activity_id!r}"
    if builder.scored and a.result is None:
        return f"{a.activity_id} attempts need a result"
    if not builder.scored and a.result is not None:
        return f"{a.activity_id} attempts are not scored"
    if a.level is not None and a.level not in builder.levels:
        return f"{a.activity_id} doesn't run at level {a.level!r}"
    if a.target_id is not None and a.target_id not in targets:
        return f"target {a.target_id} is not this child's"
    if not words.ok(a.word_id):
        return f"unknown word {a.word_id!r}"
    if a.heard_word_id is not None and not words.ok(a.heard_word_id):
        return f"unknown word {a.heard_word_id!r}"
    if a.error_process_id is not None and not (
        a.error_process_id in ref.processes or a.error_process_id in ERROR_TYPES
    ):
        return f"unknown error type {a.error_process_id!r}"
    return None


def _validate_recording(db: Session, child: Child, a: AttemptIn) -> str | None:
    """An attempt names only a recording of this child's own try: media of kind
    `attempt_recording` uploaded through one of the child's sessions (SPEC 15). A parent's model
    recording, confusion or probe audio, another child's or household's recording, or a row
    from before `MediaFile.child_id` that names no child, is refused; otherwise deleting the
    child (which removes what the child's attempts name) could take a household recording."""
    if a.recording_key is None:
        return None
    media = db.get(MediaFile, a.recording_key)
    if (
        media is None
        or media.household_id != child.household_id
        or media.kind != "attempt_recording"
        or media.child_id != child.id
    ):
        return f"unknown recording {a.recording_key!r}"
    return None


@router.post(
    "/sessions/{session_id}/recordings",
    operation_id="uploadAttemptRecording",
    status_code=201,
    responses={
        415: {"description": "Not an audio recording"},
        409: {"description": "The session has ended"},
        422: {"description": "Recording this child's tries is turned off"},
    },
)
async def upload_attempt_recording(
    ctx: SessionDep,
    file: Annotated[UploadFile, File()],
    db: DbDep,
    clock: ClockDep,
    settings: SettingsDep,
) -> AttemptRecordingOut:
    """Store a recording of the child's try (media kind `attempt_recording`, the session's
    household and child), to be named by an attempt's `recording_key`. Auto-assist (SPEC 15)
    assesses only these, never a parent's model recording. The row names the child whether or
    not an attempt ever names the key, so deleting the child removes it (SPEC 18).
    Refused with 422 `recording_disabled` when the child's tries are not to be recorded
    (`Child.record_attempts`, SPEC 18), and with 409 `session_ended` once the session has
    ended (checked before and again after the file is read): a recording that no attempt can
    name yet is where orphans come from. Attempts themselves still reach an ended session
    (SPEC 10); only new recordings are refused."""
    if not ctx.child.record_attempts:
        raise Problem(422, "recording_disabled", "recordings of this child's tries are turned off")
    if ctx.session.ended_at is not None:
        raise Problem(409, "session_ended", "this session has ended; it takes no new recordings")
    media = await store_upload(
        db,
        settings.media_dir,
        ctx.child.household_id,
        "attempt_recording",
        file,
        clock.now(),
        child_id=ctx.child.id,
    )
    # Again after the read: an end or next start can commit while the file is read. The
    # rollback takes the row and the file stored in this transaction (app.media).
    db.refresh(ctx.session)
    if ctx.session.ended_at is not None:
        db.rollback()
        raise Problem(409, "session_ended", "this session has ended; it takes no new recordings")
    db.commit()
    return AttemptRecordingOut(recording_key=media.key)


@router.post("/sessions/{session_id}/attempts", operation_id="logAttempts")
def log_attempts(
    ctx: SessionDep,
    body: AttemptBatch,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    request: Request,
    background: BackgroundTasks,
) -> AttemptBatchResult:
    session, child = ctx.session, ctx.child
    assert session.id is not None and child.id is not None
    words = _WordIds(db, ref, child.household_id)
    targets = set(db.exec(select(Target.id).where(Target.child_id == child.id)))
    problems = [
        f"attempt {i} ({a.client_id}): {msg}"
        for i, a in enumerate(body.attempts)
        if (msg := _validate(db, ref, child, a, words, targets))  # type: ignore[arg-type]
    ]
    if problems:
        raise Problem(422, "invalid_attempts", "; ".join(problems), detail=problems)
    # Checked once every other field is fine, so the code says the recording is the only
    # thing wrong: a client can resend the same tries without their recording keys.
    problems = [
        f"attempt {i} ({a.client_id}): {msg}"
        for i, a in enumerate(body.attempts)
        if (msg := _validate_recording(db, child, a))
    ]
    if problems:
        raise Problem(422, "invalid_attempt_recording", "; ".join(problems), detail=problems)

    for _try in range(2):
        ids = [a.client_id for a in body.attempts]
        existing = set(
            db.exec(select(Attempt.client_id).where(Attempt.client_id.in_(ids)))  # type: ignore[attr-defined]
        )
        accepted: list[uuid.UUID] = []
        duplicates: list[uuid.UUID] = []
        now = clock.now()
        for a in body.attempts:
            if a.client_id in existing:
                duplicates.append(a.client_id)
                continue
            existing.add(a.client_id)
            accepted.append(a.client_id)
            at = a.created_at or now
            if at.tzinfo is None:  # a client time without an offset is taken as UTC
                at = at.replace(tzinfo=UTC)
            at = min(max(at, session.started_at), now)
            db.add(
                Attempt(
                    client_id=a.client_id,
                    session_id=session.id,
                    target_id=a.target_id,
                    word_id=a.word_id,
                    activity_id=a.activity_id,
                    level=a.level,
                    heard_word_id=a.heard_word_id,
                    result=a.result,
                    error_process_id=a.error_process_id,
                    scorer=a.scorer,
                    recording_key=a.recording_key,
                    created_at=at,
                )
            )
        try:
            db.commit()
        except IntegrityError:  # a concurrent retry of the same batch won the race
            db.rollback()
            continue
        _assess_later(request, background, db, ref, accepted, now)
        return AttemptBatchResult(accepted=accepted, duplicates=duplicates)
    raise Problem(409, "attempt_conflict", "attempt batch conflicted twice; retry")


def _assess_later(
    request: Request,
    background: BackgroundTasks,
    db: Session,
    ref: Reference,
    accepted: list[uuid.UUID],
    now: datetime,
) -> None:
    """Queue auto-assist (SPEC 15) for the attempts this batch logged with a recording; it runs
    after the response is sent, so practice never waits for an assessor."""
    assessor = request.app.state.assessor
    if not assessor.ready or not accepted:
        return
    ids = [
        i
        for i in db.exec(
            select(Attempt.id).where(
                Attempt.client_id.in_(accepted),  # type: ignore[attr-defined]
                Attempt.recording_key.is_not(None),  # type: ignore[union-attr]
            )
        )
        if i is not None
    ]
    if ids:
        background.add_task(
            assess_attempts,
            request.app.state.engine,
            ref,
            assessor,
            request.app.state.settings.media_dir,
            ids,
            now,
        )


@router.get("/sessions/{session_id}/attempts", operation_id="listAttempts")
def list_attempts(ctx: SessionDep, db: DbDep) -> list[AttemptOut]:
    rows = db.exec(
        select(Attempt)
        .where(Attempt.session_id == ctx.session.id)
        .order_by(Attempt.created_at, Attempt.id)  # type: ignore[arg-type]
    )
    return [AttemptOut.model_validate(r, from_attributes=True) for r in rows]
