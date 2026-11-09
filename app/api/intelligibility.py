"""Intelligibility probes and rater links, parent side (SPEC 13, TASK-16), and goal source 4.

A probe is a short recording of the child naming pictures (`naming`: 10 to 20 seed words the
engine picks, interest words first) or talking freely (`free_speech`: the parent types what the
child said, one item per word). Creating a probe picks its items first, so the parent can show
the pictures while recording; the recording is uploaded next (one per probe, a new upload
replaces it). Typed free-talk words the child's redactor changes are refused, since the listener
sees them. While a link is out, and for good once a listener has rated the probe, its
recording and items are fixed.

A rater link is a random token stored on the probe with an expiry (default 14 days). Creating
it again renews it (a new token; the old one stops working); revoking clears it; deleting the
probe removes its recording and ratings, so the token goes with it. The token routes live in
app.api.rate. Ratings store per-item verdicts, optional transcriptions and the rater's relation,
never a name. Percent understood is always counted from the items.

Goal source 4 (SPEC 8): `POST .../goals/from-intelligibility` sends the words listeners missed
(and what they heard), the child's most practised words and the newest confusion analysis's
ranking to the LLM, which proposes targets with reasons; the draft goes through the same path as
pasted SLP goals.
"""

import secrets
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field
from sqlmodel import Session, col, func, select

from app.api.confusion import bank_transcriptions, latest_analysis, stored_result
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
    child_redactor,
    draft_from_proposal,
    goal_out,
    replaced_draft,
    save_draft,
)
from app.children import child_age
from app.db import ClockDep, DbDep
from app.engine.confusion import meant_transcription, normalise
from app.engine.probes import (
    DEFAULT_ITEMS,
    MAX_ITEMS,
    MAX_TYPED_WORDS,
    MIN_ITEMS,
    ProbeItem,
    TooFewWords,
    Verdict,
    naming_items,
    percent,
    typed_items,
    understood_counts,
)
from app.engine.wordbank import WordBank
from app.household_data import build_bank
from app.llm import LLMInvalidReply, LLMNotConfigured, LLMUnavailable
from app.llm.redact import Redactor
from app.llm.tasks import CommonWord, IntelligibilityInput, MissedWord, propose_from_intelligibility
from app.media import remove_file_after_commit, store_upload
from app.messages import Problem, Said, say, target_param
from app.models import (
    Attempt,
    Child,
    IntelligibilityProbe,
    MediaFile,
    PracticeSession,
    ProbeRating,
    User,
)
from app.models.types import ProbeKind
from app.pictures import Picture
from app.reference import Reference

router = APIRouter(tags=["intelligibility"])

DEFAULT_LINK_DAYS = 14
MAX_LINK_DAYS = 60
MAX_RATINGS = 10  # per probe: a link may go to several listeners, but not without bound
# Source 4 reads this many of the newest rated probes and this many practised words.
SOURCE_PROBES = 12
COMMON_WORDS = 15
HEARD_FORMS = 3  # transcriptions sent per missed word


class ProbeItemOut(BaseModel):
    word_id: str | None  # the bank word for a naming item; null for a typed free-talk word
    word: str
    picture: Picture | None  # what to show the child (naming items)


class RaterLinkOut(BaseModel):
    token: str  # the link is <origin>/rate/<token>; anyone holding it can hear the recording
    expires_at: datetime
    expired: bool


class RatingOut(BaseModel):
    id: int
    rater_relation: str  # "grandparent", "family friend"; never a name
    rated_at: datetime
    words_understood: int  # counted from `items`, never read from the stored totals
    words_total: int
    percent: float | None  # words understood, 0 to 100
    items: list[Verdict]


class ProbeOut(BaseModel):
    id: int
    child_id: int
    kind: ProbeKind
    items: list[ProbeItemOut]
    recording_key: str | None  # play through GET /api/media/{key}
    recorded_at: datetime  # when the probe was made, or its recording last uploaded
    rater_link: RaterLinkOut | None
    ratings: list[RatingOut]  # oldest first
    # Every rating's words together; null before the first rating (SPEC 13 metric).
    words_understood: int
    words_total: int
    percent_understood: float | None


class ProbeIn(BaseModel):
    kind: ProbeKind
    item_count: int = Field(default=DEFAULT_ITEMS, ge=MIN_ITEMS, le=MAX_ITEMS)  # naming only


class ProbeItemsIn(BaseModel):
    text: str = Field(max_length=2000)  # what the child said, as the parent heard it


class RaterLinkIn(BaseModel):
    days: int = Field(default=DEFAULT_LINK_DAYS, ge=1, le=MAX_LINK_DAYS)


def link_expired(expires: datetime | None, now: datetime) -> bool:
    return expires is None or expires <= now


def rating_out(row: ProbeRating) -> RatingOut:
    assert row.id is not None
    understood, total = understood_counts(row.items)
    return RatingOut(
        id=row.id,
        rater_relation=row.rater_relation,
        rated_at=row.rated_at,
        words_understood=understood,
        words_total=total,
        percent=percent(understood, total),
        items=[Verdict.model_validate(i) for i in row.items if isinstance(i, dict)],
    )


def probe_ratings(db: Session, probe_id: int) -> list[ProbeRating]:
    return list(
        db.exec(
            select(ProbeRating)
            .where(ProbeRating.probe_id == probe_id)
            .order_by(col(ProbeRating.rated_at), col(ProbeRating.id))
        )
    )


def probe_out(db: Session, bank: WordBank, probe: IntelligibilityProbe, now: datetime) -> ProbeOut:
    assert probe.id is not None
    ratings = [rating_out(r) for r in probe_ratings(db, probe.id)]
    understood = sum(r.words_understood for r in ratings)
    total = sum(r.words_total for r in ratings)
    items = []
    for raw in probe.items:
        item = ProbeItem.model_validate(raw)
        word = bank.get(item.word_id) if item.word_id else None
        items.append(
            ProbeItemOut(
                word_id=item.word_id,
                word=item.word,
                picture=bank.picture(word) if word is not None else None,
            )
        )
    link = None
    if probe.rater_token and probe.rater_token_expires:
        link = RaterLinkOut(
            token=probe.rater_token,
            expires_at=probe.rater_token_expires,
            expired=link_expired(probe.rater_token_expires, now),
        )
    return ProbeOut(
        id=probe.id,
        child_id=probe.child_id,
        kind=probe.kind,
        items=items,
        recording_key=probe.recording_key,
        recorded_at=probe.recorded_at,
        rater_link=link,
        ratings=ratings,
        words_understood=understood,
        words_total=total,
        percent_understood=percent(understood, total),
    )


@dataclass
class ProbeCtx:
    probe: IntelligibilityProbe
    child: Child


def load_probe(db: Session, user: User, probe_id: int) -> ProbeCtx:
    """The probe and its child; 404 unless the caller belongs to the child's household."""
    probe = db.get(IntelligibilityProbe, probe_id)
    if probe is None:
        raise Problem(404, "not_found", "Not Found")
    return ProbeCtx(probe=probe, child=load_child(db, user, probe.child_id))


def get_probe_ctx(probe_id: int, db: DbDep, user: UserDep) -> ProbeCtx:
    # A dependency, so membership is checked before the body is validated (no 422 leaks).
    return load_probe(db, user, probe_id)


ProbeDep = Annotated[ProbeCtx, Depends(get_probe_ctx)]


def _remove_media(db: Session, media_dir: Path, household_id: int, key: str | None) -> None:
    if key is None:
        return
    media = db.get(MediaFile, key)
    if media is not None and media.household_id == household_id:
        db.delete(media)
        remove_file_after_commit(db, media_dir, media)


def delete_child_probes(db: Session, media_dir: Path, child: Child) -> None:
    """Remove every probe recording of a child being deleted (rows cascade with the child)."""
    for probe in db.exec(
        select(IntelligibilityProbe).where(IntelligibilityProbe.child_id == child.id)
    ):
        _remove_media(db, media_dir, child.household_id, probe.recording_key)


def _refuse_if_fixed(db: Session, probe: IntelligibilityProbe, now: datetime) -> None:
    """The recording and words are fixed once rated, and while a link is out: a listener may
    have the page open, and their verdicts must land on the words they saw (SPEC 13)."""
    assert probe.id is not None
    if probe_ratings(db, probe.id):
        raise Problem(
            409, "probe_rated", "a listener has rated this probe; its recording and words stay"
        )
    if probe.rater_token is not None and not link_expired(probe.rater_token_expires, now):
        raise Problem(
            409,
            "probe_link_live",
            "a listening link is out; stop it before changing the recording or words",
        )


@router.get("/children/{child_id}/probes", operation_id="listProbes")
def list_probes(child: ChildDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> list[ProbeOut]:
    """The child's probes, newest first, with their ratings (TASK-17 graphs these)."""
    bank = build_bank(db, ref, child.household_id)
    rows = db.exec(
        select(IntelligibilityProbe)
        .where(IntelligibilityProbe.child_id == child.id)
        .order_by(col(IntelligibilityProbe.recorded_at).desc(), col(IntelligibilityProbe.id).desc())
    )
    now = clock.now()
    return [probe_out(db, bank, p, now) for p in rows]


@router.post("/children/{child_id}/probes", operation_id="createProbe", status_code=201)
def create_probe(
    child: ChildDep, body: ProbeIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ProbeOut:
    """Start a probe. Picture naming gets its words now, so the parent can show the pictures
    while recording; free talk gets its words after (`PUT .../items`)."""
    assert child.id is not None
    now = clock.now()
    bank = build_bank(db, ref, child.household_id)
    items: list[ProbeItem] = []
    if body.kind == "naming":
        try:
            items = naming_items(
                bank, child_age(child, now.date()), child.interests, body.item_count
            )
        except TooFewWords as e:
            raise Problem(
                409,
                "probe_too_few_words",
                f"only {e.available} words have a picture; a naming probe needs {body.item_count}",
                available=e.available,
                needed=body.item_count,
            ) from None
    probe = IntelligibilityProbe(
        child_id=child.id,
        kind=body.kind,
        items=[i.model_dump() for i in items],
        recorded_at=now,
    )
    db.add(probe)
    db.commit()
    db.refresh(probe)
    return probe_out(db, bank, probe, now)


@router.get("/probes/{probe_id}", operation_id="getProbe")
def get_probe(ctx: ProbeDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> ProbeOut:
    return probe_out(db, build_bank(db, ref, ctx.child.household_id), ctx.probe, clock.now())


@router.put(
    "/probes/{probe_id}/recording",
    operation_id="uploadProbeRecording",
    responses={415: {"description": "Not an audio recording"}},
)
async def upload_probe_recording(
    ctx: ProbeDep,
    file: Annotated[UploadFile, File()],
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    settings: SettingsDep,
) -> ProbeOut:
    """The probe's recording; a new upload replaces the old one until someone has rated it
    or while a listening link is out (stop the link first)."""
    probe, child = ctx.probe, ctx.child
    now = clock.now()
    _refuse_if_fixed(db, probe, now)
    media = await store_upload(db, settings.media_dir, child.household_id, "probe", file, now)
    old = probe.recording_key
    probe.recording_key = media.key
    probe.recorded_at = now
    db.add(probe)
    db.flush()
    _remove_media(db, settings.media_dir, child.household_id, old)
    db.commit()
    db.refresh(probe)
    return probe_out(db, build_bank(db, ref, child.household_id), probe, now)


@router.put("/probes/{probe_id}/items", operation_id="setProbeItems")
def set_probe_items(
    ctx: ProbeDep,
    body: ProbeItemsIn,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
) -> ProbeOut:
    """Free talk: what the child said, one item per word (up to 100). The words are shown to
    the listener, so a word the child's redactor changes (their name, a nickname, a sibling or
    anything else on the redaction list) is refused, like naming items leave household words
    out (SPEC 13, 18)."""
    probe = ctx.probe
    if probe.kind == "naming":
        raise Problem(409, "probe_items_naming", "a picture-naming probe's words come from the app")
    now = clock.now()
    _refuse_if_fixed(db, probe, now)
    items = typed_items(body.text)
    if not items:
        raise Problem(422, "probe_items_empty", "type the words your child said")
    if len(items) > MAX_TYPED_WORDS:
        raise Problem(
            422,
            "probe_items_too_many",
            f"at most {MAX_TYPED_WORDS} words per probe",
            max=MAX_TYPED_WORDS,
        )
    private = _private_words(child_redactor(db, ctx.child), [i.word for i in items])
    if private:
        raise Problem(
            422,
            "probe_items_private",
            "the listener sees these words; leave out names and other private words: "
            + ", ".join(private),
            words=private,
        )
    probe.items = [i.model_dump() for i in items]
    db.add(probe)
    db.commit()
    db.refresh(probe)
    return probe_out(db, build_bank(db, ref, ctx.child.household_id), probe, now)


def _private_words(redactor: Redactor, words: list[str]) -> list[str]:
    """What the redactor changes in the typed words, each once in typed order: the single
    words it changes, or else the shortest runs of words it changes (a name of several parts
    such as "Mary Ann", or a date typed as words)."""

    def changes(text: str) -> bool:
        return redactor.redact(text).text != text

    if not changes(" ".join(words)):
        return []
    for size in range(1, len(words) + 1):
        runs = [" ".join(words[i : i + size]) for i in range(len(words) - size + 1)]
        found = [r for r in runs if changes(r)]
        if found:
            return list(dict.fromkeys(found))
    return []


@router.delete("/probes/{probe_id}", operation_id="deleteProbe", status_code=204)
def delete_probe(ctx: ProbeDep, db: DbDep, settings: SettingsDep) -> None:
    """Delete a probe with its recording and ratings; its rater link stops working."""
    probe = ctx.probe
    assert probe.id is not None
    key = probe.recording_key
    for rating in probe_ratings(db, probe.id):
        db.delete(rating)
    db.flush()  # ratings first: the database would cascade them, but the session tracks them
    db.delete(probe)
    db.flush()
    _remove_media(db, settings.media_dir, ctx.child.household_id, key)
    db.commit()


@router.post("/probes/{probe_id}/rater-link", operation_id="createRaterLink")
def create_rater_link(
    ctx: ProbeDep,
    body: RaterLinkIn,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
) -> ProbeOut:
    """Create or renew the probe's rater link: a new random token valid for `days` days. The
    old token, if any, stops working. Needs a recording and at least one word."""
    probe = ctx.probe
    missing = [
        what
        for what, ok in (
            ("recording", probe.recording_key is not None),
            ("items", bool(probe.items)),
        )
        if not ok
    ]
    if missing:
        raise Problem(
            409,
            "probe_not_ready",
            f"record the probe and give it words first (missing: {', '.join(missing)})",
            missing=missing,
        )
    now = clock.now()
    probe.rater_token = secrets.token_urlsafe(32)
    probe.rater_token_expires = now + timedelta(days=body.days)
    db.add(probe)
    db.commit()
    db.refresh(probe)
    return probe_out(db, build_bank(db, ref, ctx.child.household_id), probe, now)


@router.delete("/probes/{probe_id}/rater-link", operation_id="revokeRaterLink")
def revoke_rater_link(ctx: ProbeDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> ProbeOut:
    """Stop the rater link now. Ratings already given stay."""
    probe = ctx.probe
    probe.rater_token = None
    probe.rater_token_expires = None
    db.add(probe)
    db.commit()
    db.refresh(probe)
    return probe_out(db, build_bank(db, ref, ctx.child.household_id), probe, clock.now())


@router.delete("/probe-ratings/{rating_id}", operation_id="deleteProbeRating", status_code=204)
def delete_rating(rating_id: int, db: DbDep, user: UserDep) -> None:
    """Remove one rating (a mistaken or junk one)."""
    row = db.get(ProbeRating, rating_id)
    if row is None:
        raise Problem(404, "not_found", "Not Found")
    load_probe(db, user, row.probe_id)
    db.delete(row)
    db.commit()


# --- goal source 4 (SPEC 8) -------------------------------------------------------------------


class FromIntelligibilityIn(BaseModel):
    replaces_goal_id: int | None = None  # "regenerate": the old draft is archived


def _common_words(
    db: Session, bank: WordBank, child_id: int, private: Callable[[str], bool]
) -> list[CommonWord]:
    """The bank words this child practises most, by scored attempts (models and words gone
    from the bank are skipped). Household words are in the bank, so a practised word the
    child's redactor changes (the child's own name, a nickname, a sibling on the redaction
    list) is skipped too, like probe items: it never reaches the prompt (SPEC 16)."""
    rows = db.exec(
        select(Attempt.word_id, func.count())
        .join(PracticeSession, col(PracticeSession.id) == Attempt.session_id)
        .where(PracticeSession.child_id == child_id, col(Attempt.result).is_not(None))
        .group_by(Attempt.word_id)
        .order_by(func.count().desc(), Attempt.word_id)
    ).all()
    out = []
    for word_id, n in rows:
        word = bank.get(word_id)
        if word is None or private(word.word):
            continue
        out.append(CommonWord(word=word.word, ipa=[list(s) for s in word.ipa], attempts=n))
        if len(out) == COMMON_WORDS:
            break
    return out


def intelligibility_input(
    db: Session,
    ref: Reference,
    bank: WordBank,
    child: Child,
    lookup: object,
    age_months: int,
) -> IntelligibilityInput | None:
    """What source 4 sends, or None when no probe of this child has a rating. Words and
    transcriptions the child's redactor changes (a name, a date) are left out entirely."""
    assert child.id is not None
    probes = db.exec(
        select(IntelligibilityProbe)
        .where(IntelligibilityProbe.child_id == child.id)
        .order_by(col(IntelligibilityProbe.recorded_at).desc(), col(IntelligibilityProbe.id).desc())
    ).all()
    redactor = child_redactor(db, child)

    def private(text: str) -> bool:
        return redactor.redact(text).text != text

    transcriptions = bank_transcriptions(bank)
    rated: Counter[str] = Counter()
    missed: Counter[str] = Counter()
    heard: dict[str, list[str]] = {}
    spelling: dict[str, str] = {}
    ipa: dict[str, list[list[str]] | None] = {}
    understood = total = 0
    used = 0
    for probe in probes:
        assert probe.id is not None
        ratings = probe_ratings(db, probe.id)
        if not ratings:
            continue
        used += 1
        for rating in ratings:
            for raw in rating.items:
                if not isinstance(raw, dict) or not isinstance(raw.get("word"), str):
                    continue
                verdict = Verdict.model_validate(raw)
                if private(verdict.word):
                    continue
                key = normalise(verdict.word)
                if not key:
                    continue
                total += 1
                understood += verdict.understood
                rated[key] += 1
                if key not in spelling:
                    spelling[key] = verdict.word
                    found = meant_transcription(verdict.word, transcriptions, lookup)  # type: ignore[arg-type]
                    ipa[key] = [list(s) for s in found] if found else None
                if not verdict.understood:
                    missed[key] += 1
                    said = (verdict.heard or "").strip()
                    forms = heard.setdefault(key, [])
                    if (
                        said
                        and not private(said)
                        and said not in forms
                        and len(forms) < HEARD_FORMS
                    ):
                        forms.append(said)
        if used == SOURCE_PROBES:
            break
    if used == 0:
        return None
    analysis = latest_analysis(db, child.id)
    processes = (
        [
            p.process_id
            for p in stored_result(ref, analysis).processes
            if p.process_id in ref.processes
        ]
        if analysis
        else []
    )
    return IntelligibilityInput(
        age_months=age_months,
        words_understood=understood,
        words_total=total,
        missed=[
            MissedWord(
                word=spelling[k], ipa=ipa[k], missed=n, rated=rated[k], heard=heard.get(k, [])
            )
            for k, n in sorted(missed.items(), key=lambda kv: (-kv[1], kv[0]))
        ],
        common_words=_common_words(db, bank, child.id, private),
        confusion_process_ids=processes,
    )


def _reason_notes(targets: Sequence[object]) -> list[Said]:
    notes = []
    for t in targets:
        pick = t.pick()  # type: ignore[attr-defined]
        reason = str(getattr(t, "reason", "")).strip()
        if not reason:
            continue
        notes.append(
            say(
                "intelligibility_reason",
                reason,
                target=target_param(
                    pick.kind, pick.process_id, pick.phoneme_id, pick.position, pick.in_cluster
                ),
                reason=reason,
            )
        )
    return notes


@router.post(
    "/children/{child_id}/goals/from-intelligibility",
    operation_id="createGoalFromIntelligibility",
    status_code=201,
    tags=["goals"],
    responses={
        502: {"description": "The LLM's replies didn't validate, retries included"},
        503: {"description": "The LLM is not configured or unavailable"},
    },
)
def create_from_intelligibility(
    child: ChildDep,
    body: FromIntelligibilityIn,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    llm: LLMDep,
    cmudict: CmudictDep,
) -> GoalOut:
    """Source 4 (SPEC 8): the LLM proposes patterns from the probe ratings (words missed and
    what listeners heard), the child's most practised words and the confusion log's patterns.
    The draft is built like a pasted SLP goal's; each target's reason is a note."""
    now = clock.now()
    replaces = replaced_draft(db, child, body.replaces_goal_id)
    bank = build_bank(db, ref, child.household_id)
    age = child_age(child, now.date())
    data = intelligibility_input(db, ref, bank, child, cmudict, age)
    if data is None:
        raise Problem(
            409, "intelligibility_no_ratings", "nobody has rated a probe of this child yet"
        )
    try:
        proposal = propose_from_intelligibility(llm, ref, data)
    except LLMNotConfigured:
        raise Problem(
            503,
            "intelligibility_llm_not_configured",
            "The LLM is not configured on this server, so ratings can't be turned into a goal.",
        ) from None
    except LLMUnavailable as e:
        raise Problem(
            503,
            "intelligibility_llm_unavailable",
            f"{str(e).capitalize()}. Try again later.",
            cause=e.cause,
        ) from None
    except LLMInvalidReply as e:
        raise Problem(
            502,
            "intelligibility_llm_invalid_reply",
            f"{str(e).capitalize()}. Try again.",
            retries=e.retries,
        ) from None
    targets, unmapped, notes = draft_from_proposal(ref, bank, child, proposal, age)
    goal = save_draft(
        db,
        child,
        "intelligibility",
        targets,
        now,
        unmapped=unmapped,
        suggested_approach_id=proposal.suggested_approach_id,
        notes=[*_reason_notes(proposal.targets), *notes],
        replaces=replaces,
    )
    return goal_out(db, ref, bank, goal, child, now.date())
