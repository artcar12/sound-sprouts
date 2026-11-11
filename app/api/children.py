"""Child profiles (SPEC 7): CRUD, age-band defaults and offers, approach change."""

from datetime import date
from typing import Annotated, Literal, get_args

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.api.confusion import child_entries, delete_entry_audio
from app.api.deps import (
    ChildDep,
    ReferenceDep,
    SettingsDep,
    UserDep,
    member_household_ids,
    require_member,
)
from app.api.intelligibility import delete_child_probes
from app.api.schemas import ReviewRef, TargetOut, approach_ref, target_out
from app.audit import record
from app.children import (
    apply_band,
    band_by_key,
    band_key,
    band_offer,
    child_age,
    child_targets,
    current_band,
    nearest_supported_level,
    refresh_age_defaults,
    runnable_levels,
    target_spec,
    target_words,
)
from app.db import ClockDep, DbDep
from app.engine.inputs import ChildSettings
from app.household_data import recorded_models
from app.media import remove_file_after_commit
from app.messages import Problem
from app.models import Attempt, Child, LevelChange, MediaFile, PracticeSession, Target
from app.models.types import SettingsSource
from app.progress import close_open_suggestions
from app.reference import Reference
from app.reference.models import Level

router = APIRouter(tags=["children"])

Name = Annotated[str, Field(min_length=1, max_length=50)]
Interest = Annotated[str, Field(min_length=1, max_length=40)]
# Other names the child goes by; the redactor strips them with the name (SPEC 16).
Nickname = Annotated[str, Field(min_length=2, max_length=50)]
# Kid mode's color scheme (SPEC 10, TASK-51): theme is the child's interest-theme colors, the
# rest are pastel schemes. Chosen by the parent, never inferred from anything about the child.
KidColors = Literal["theme", "blue", "pink", "mint", "lavender", "sunny", "peach"]
KID_COLORS: tuple[KidColors, ...] = get_args(KidColors)


def kid_colors_of(child: Child) -> KidColors:
    """The stored scheme, or theme for a value this release does not know."""
    return next((c for c in KID_COLORS if c == child.kid_colors), "theme")


class ChildOut(BaseModel):
    id: int
    household_id: int
    name: str
    nicknames: list[str]
    dob: date
    age_months: int  # computed from dob on every read, never stored
    interests: list[str]
    approach: ReviewRef
    settings: ChildSettings
    settings_source: SettingsSource
    # The new age band's defaults when a custom-settings child has crossed into it (SPEC 7).
    band_offer: ChildSettings | None
    # Set after age-default settings moved to a new band automatically: the settings before the
    # move, so the UI can tell the parent. Cleared by POST age-defaults {action: acknowledge}.
    settings_moved_from: ChildSettings | None
    # Auto-assist scoring opt-in (SPEC 15): suggestions from recordings, shown to the parent.
    auto_assist: bool
    # Whether tries may be recorded (SPEC 15, 18). Off: no recording of the child's tries is
    # stored, and auto-assist has nothing to score.
    record_attempts: bool
    # Kid mode's color scheme (SPEC 10). A stored value this release does not know reads as theme.
    kid_colors: KidColors


class ChildIn(BaseModel):
    household_id: int | None = None  # required only when the user belongs to several
    name: Name
    nicknames: list[Nickname] = Field(default=[], max_length=20)
    dob: date
    interests: list[Interest] = []
    approach_id: str


class ChildPatch(BaseModel):
    name: Name | None = None
    nicknames: list[Nickname] | None = Field(default=None, max_length=20)
    dob: date | None = None
    interests: list[Interest] | None = None
    settings: ChildSettings | None = None  # any edit makes the settings custom
    auto_assist: bool | None = None  # not a setting: never makes the settings custom
    record_attempts: bool | None = None  # not a setting either
    kid_colors: KidColors | None = None  # nor this: a band move never changes it


class AgeDefaultsIn(BaseModel):
    # apply: take the current band's defaults; dismiss: keep custom settings and stop offering
    # this band; acknowledge: the parent has seen an automatic move.
    action: Literal["apply", "dismiss", "acknowledge"]


class ApproachChangeIn(BaseModel):
    approach_id: str
    archive_unsupported: bool = False
    # The ids the preview listed as unsupported (SPEC 7, TASK-40). When sent, the change goes
    # ahead only if the targets it would put away are exactly these; otherwise 409
    # approach_change_confirm again, so nothing the parent never saw is archived. Optional so
    # the previous shell's payload still works for a deploy cycle (docs/DEPLOY.md).
    unsupported_ids: list[int] | None = None


class LevelMove(BaseModel):
    target_id: int
    from_level: Level
    to_level: Level


class ApproachChangePreview(BaseModel):
    approach: ReviewRef
    kept: list[TargetOut]  # kept, scheduler state reset
    # Kept targets whose level no activity in the new approach runs: they move to the nearest
    # supported level (next lower, else next higher) when the change is applied (SPEC 7).
    level_moves: list[LevelMove]
    unsupported: list[TargetOut]  # archived when the change is confirmed


def child_out(ref: Reference, child: Child, today: date) -> ChildOut:
    assert child.id is not None
    offer = band_offer(ref, child, today)
    return ChildOut(
        id=child.id,
        household_id=child.household_id,
        name=child.name,
        nicknames=list(child.nicknames),
        dob=child.dob,
        age_months=child_age(child, today),
        interests=list(child.interests),
        approach=approach_ref(ref.approaches[child.approach_id])
        if child.approach_id in ref.approaches
        else ReviewRef(
            id=child.approach_id,
            name=child.approach_id,
            plain_name=child.approach_id,
            review_status="unreviewed",
        ),
        settings=ChildSettings.from_stored(child.settings),
        settings_source=child.settings_source,
        band_offer=ChildSettings.from_band(offer) if offer else None,
        settings_moved_from=ChildSettings.from_band(moved)
        if (moved := band_by_key(ref, child.settings_moved_from))
        else None,
        auto_assist=child.auto_assist,
        record_attempts=child.record_attempts,
        kid_colors=kid_colors_of(child),
    )


def _check_dob(dob: date, today: date) -> None:
    if dob > today:
        raise Problem(422, "dob_future", "date of birth is in the future")


def _check_approach(ref: Reference, approach_id: str) -> None:
    if approach_id not in ref.approaches:
        raise Problem(
            422, "unknown_approach", f"unknown approach {approach_id!r}", approach=approach_id
        )


@router.get("/children", operation_id="listChildren")
def list_children(db: DbDep, user: UserDep, ref: ReferenceDep, clock: ClockDep) -> list[ChildOut]:
    ids = member_household_ids(db, user)
    rows = db.exec(
        select(Child).where(Child.household_id.in_(ids)).order_by(Child.id)  # type: ignore[attr-defined,arg-type]
    )
    today = clock.now().date()
    out = []
    for child in rows:
        refresh_age_defaults(db, ref, child, today)
        out.append(child_out(ref, child, today))
    return out


@router.post("/children", operation_id="createChild", status_code=201)
def create_child(
    body: ChildIn, db: DbDep, user: UserDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    today = clock.now().date()
    if body.household_id is None:
        ids = member_household_ids(db, user)
        if len(ids) != 1:
            raise Problem(
                422, "household_required", "household_id is required (you belong to several)"
            )
        household_id = ids[0]
    else:
        require_member(db, user, body.household_id)
        household_id = body.household_id
    _check_dob(body.dob, today)
    _check_approach(ref, body.approach_id)
    child = Child(
        household_id=household_id,
        name=body.name,
        nicknames=body.nicknames,
        dob=body.dob,
        interests=body.interests,
        approach_id=body.approach_id,
        settings={},
        settings_source="age_default",
        settings_band="",
        scheduler_state={},
    )
    apply_band(child, current_band(ref, child, today))
    db.add(child)
    db.commit()
    db.refresh(child)
    return child_out(ref, child, today)


@router.get("/children/{child_id}", operation_id="getChild")
def get_child(child: ChildDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> ChildOut:
    today = clock.now().date()
    refresh_age_defaults(db, ref, child, today)
    return child_out(ref, child, today)


@router.patch("/children/{child_id}", operation_id="updateChild")
def update_child(
    child: ChildDep, body: ChildPatch, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    today = clock.now().date()
    if body.name is not None:
        child.name = body.name
    if body.nicknames is not None:
        child.nicknames = body.nicknames
    if body.dob is not None:
        _check_dob(body.dob, today)
        child.dob = body.dob
    if body.interests is not None:
        child.interests = body.interests
    if body.auto_assist is not None:
        child.auto_assist = body.auto_assist
    if body.record_attempts is not None:
        child.record_attempts = body.record_attempts
    if body.kid_colors is not None:
        child.kid_colors = body.kid_colors
    if body.settings is not None:
        child.settings = body.settings.model_dump(mode="json")
        child.settings_source = "custom"
        # The offer is relative to the band the parent edited from.
        child.settings_band = band_key(current_band(ref, child, today))
        child.settings_moved_from = None
    db.add(child)
    db.commit()
    db.refresh(child)
    refresh_age_defaults(db, ref, child, today)
    return child_out(ref, child, today)


@router.delete("/children/{child_id}", operation_id="deleteChild", status_code=204)
def delete_child(
    child: ChildDep, db: DbDep, user: UserDep, settings: SettingsDep, clock: ClockDep
) -> None:
    """Deletes the child and everything recorded for them (goals, targets, sessions, attempts
    and every attempt recording uploaded through their sessions, attached to an attempt or not,
    confusion entries and their recordings, intelligibility probes with their recordings and
    ratings). Household recordings and pictures stay."""
    delete_child_probes(db, settings.media_dir, child)
    for entry in child_entries(db, child.id or 0):
        delete_entry_audio(db, settings.media_dir, child.household_id, entry.audio_key)
    # Recordings the child's attempts name (rows from before media_file.child_id may have
    # none), and every attempt recording that names the child, attached or not. Only kind
    # attempt_recording: before TASK-39 an attempt could name a parent's model recording or
    # other household audio, which is not the child's and stays; nor a sibling's try (a named
    # row must name this child or no child).
    named = db.exec(
        select(Attempt.recording_key)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .where(PracticeSession.child_id == child.id, Attempt.recording_key.is_not(None))  # type: ignore[union-attr]
    ).all()
    owned = db.exec(select(MediaFile.key).where(MediaFile.child_id == child.id)).all()
    for key in sorted({k for k in named if k} | set(owned)):
        media = db.get(MediaFile, key)
        if (
            media is not None
            and media.household_id == child.household_id
            and media.kind == "attempt_recording"
            and media.child_id in (child.id, None)
        ):
            db.delete(media)
            remove_file_after_commit(db, settings.media_dir, media)
    db.flush()  # before the child's row, whose cascade would take these rows first
    assert child.id is not None and user.id is not None
    record(
        db,
        household_id=child.household_id,
        user_id=user.id,
        action="delete_child",
        target_id=child.id,
        now=clock.now(),
    )
    db.delete(child)  # the database cascades to every child-scoped table
    db.commit()


@router.post("/children/{child_id}/age-defaults", operation_id="answerAgeDefaults")
def answer_age_defaults(
    child: ChildDep, body: AgeDefaultsIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    """Answer a band offer (apply or dismiss) or acknowledge an automatic band move."""
    today = clock.now().date()
    band = current_band(ref, child, today)
    if body.action == "apply":
        apply_band(child, band)
    elif body.action == "dismiss":
        child.settings_band = band_key(band)
    child.settings_moved_from = None
    db.add(child)
    db.commit()
    db.refresh(child)
    return child_out(ref, child, today)


def _split_targets(
    db: Session, ref: Reference, child: Child, approach_id: str
) -> tuple[list[Target], list[Target]]:
    kinds = ref.approaches[approach_id].target_kinds
    live = [t for t in child_targets(db, child.id or 0) if t.status != "archived"]
    return [t for t in live if t.kind in kinds], [t for t in live if t.kind not in kinds]


def _level_moves(
    db: Session, ref: Reference, child: Child, approach_id: str, kept: list[Target]
) -> list[LevelMove]:
    """Kept targets whose level the new approach can't run for them move to the nearest level
    it can: supported by an activity, and for isolation and syllable a recorded sound model
    (SPEC 7, 9.2)."""
    approach = ref.approaches[approach_id]
    models = recorded_models(db, child.household_id)
    moves = []
    for t in kept:
        runnable = runnable_levels(ref, approach, target_spec(t, []), models)
        new = nearest_supported_level(t.level, runnable)
        if new is not None and new != t.level:
            assert t.id is not None
            moves.append(LevelMove(target_id=t.id, from_level=t.level, to_level=new))
    return moves


def _outs(
    db: Session, ref: Reference, child: Child, approach_id: str, targets: list[Target]
) -> list[TargetOut]:
    words = target_words(db, [t.id for t in targets if t.id is not None])
    approach = ref.approaches.get(approach_id)
    models = recorded_models(db, child.household_id)
    return [target_out(ref, t, words[t.id or 0], approach=approach, models=models) for t in targets]


@router.get("/children/{child_id}/approach-change", operation_id="previewApproachChange")
def preview_approach_change(
    child: ChildDep,
    approach_id: Annotated[str, Query()],
    db: DbDep,
    ref: ReferenceDep,
) -> ApproachChangePreview:
    _check_approach(ref, approach_id)
    kept, unsupported = _split_targets(db, ref, child, approach_id)
    return ApproachChangePreview(
        approach=approach_ref(ref.approaches[approach_id]),
        kept=_outs(db, ref, child, approach_id, kept),
        level_moves=_level_moves(db, ref, child, approach_id, kept),
        unsupported=_outs(db, ref, child, approach_id, unsupported),
    )


@router.post(
    "/children/{child_id}/approach",
    operation_id="changeApproach",
    responses={
        409: {
            "description": "Unsupported targets need archive_unsupported=true, or they are "
            "no longer the unsupported_ids the preview listed"
        }
    },
)
def change_approach(
    child: ChildDep, body: ApproachChangeIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    """SPEC 7: keep targets of kinds the new approach takes, reset their scheduler state and
    log LevelChange(approach_change); a kept target whose level the new approach can't run
    moves to the nearest supported level; archive the others once confirmed. With
    `unsupported_ids` the confirmation is bound to what the preview showed: a different set
    (a goal approved or a target reactivated since) answers 409 approach_change_confirm."""
    today = clock.now().date()
    _check_approach(ref, body.approach_id)
    if body.approach_id == child.approach_id:
        return child_out(ref, child, today)
    kept, unsupported = _split_targets(db, ref, child, body.approach_id)
    changed = body.unsupported_ids is not None and set(body.unsupported_ids) != {
        t.id for t in unsupported
    }
    if (unsupported and not body.archive_unsupported) or changed:
        raise Problem(
            409,
            "approach_change_confirm",
            f"{len(unsupported)} target(s) are of a kind {body.approach_id!r} doesn't support; "
            "preview the change and confirm with archive_unsupported=true",
            count=len(unsupported),
            approach=body.approach_id,
        )
    now = clock.now()
    moves = {m.target_id: m.to_level for m in _level_moves(db, ref, child, body.approach_id, kept)}
    for t in kept:
        assert t.id is not None
        new_level = moves.get(t.id, t.level)
        db.add(
            LevelChange(
                target_id=t.id,
                from_level=t.level,
                to_level=new_level,
                reason="approach_change",
                at=now,
            )
        )
        t.level = new_level
        t.scheduler_state = {}
        db.add(t)
    for t in unsupported:
        assert t.id is not None
        db.add(
            LevelChange(
                target_id=t.id,
                from_level=t.level,
                to_level=t.level,
                from_status=t.status,
                to_status="archived",
                reason="approach_change",
                at=now,
            )
        )
        t.status = "archived"
        t.scheduler_state = {}
        db.add(t)
    child.approach_id = body.approach_id
    child.scheduler_state = {}
    db.add(child)
    # Every kept or archived target logged a LevelChange: their open suggestions are stale (11).
    close_open_suggestions(db, [t.id for t in kept + unsupported if t.id is not None], now)
    db.commit()
    db.refresh(child)
    return child_out(ref, child, today)
