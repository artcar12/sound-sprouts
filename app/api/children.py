"""Child profiles (SPEC 7): CRUD, age-band defaults and offers, approach change."""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.api.deps import (
    ChildDep,
    ReferenceDep,
    SettingsDep,
    UserDep,
    member_household_ids,
    require_member,
)
from app.api.schemas import ReviewRef, TargetOut, approach_ref, target_out
from app.children import (
    apply_band,
    band_key,
    band_offer,
    child_age,
    child_targets,
    current_band,
    refresh_age_defaults,
    target_words,
)
from app.db import ClockDep, DbDep
from app.engine.inputs import ChildSettings
from app.media import remove_file
from app.models import Attempt, Child, LevelChange, MediaFile, PracticeSession, Target
from app.models.types import SettingsSource
from app.reference import Reference

router = APIRouter(tags=["children"])

Name = Annotated[str, Field(min_length=1, max_length=50)]
Interest = Annotated[str, Field(min_length=1, max_length=40)]


class ChildOut(BaseModel):
    id: int
    household_id: int
    name: str
    dob: date
    age_months: int  # computed from dob on every read, never stored
    interests: list[str]
    approach: ReviewRef
    settings: ChildSettings
    settings_source: SettingsSource
    # The new age band's defaults when a custom-settings child has crossed into it (SPEC 7).
    band_offer: ChildSettings | None


class ChildIn(BaseModel):
    household_id: int | None = None  # required only when the user belongs to several
    name: Name
    dob: date
    interests: list[Interest] = []
    approach_id: str


class ChildPatch(BaseModel):
    name: Name | None = None
    dob: date | None = None
    interests: list[Interest] | None = None
    settings: ChildSettings | None = None  # any edit makes the settings custom


class AgeDefaultsIn(BaseModel):
    action: Literal["apply", "dismiss"]


class ApproachChangeIn(BaseModel):
    approach_id: str
    archive_unsupported: bool = False


class ApproachChangePreview(BaseModel):
    approach: ReviewRef
    kept: list[TargetOut]  # kept at their level, scheduler state reset
    unsupported: list[TargetOut]  # archived when the change is confirmed


def child_out(ref: Reference, child: Child, today: date) -> ChildOut:
    assert child.id is not None
    offer = band_offer(ref, child, today)
    return ChildOut(
        id=child.id,
        household_id=child.household_id,
        name=child.name,
        dob=child.dob,
        age_months=child_age(child, today),
        interests=list(child.interests),
        approach=approach_ref(ref.approaches[child.approach_id])
        if child.approach_id in ref.approaches
        else ReviewRef(id=child.approach_id, name=child.approach_id, review_status="unreviewed"),
        settings=ChildSettings.model_validate(child.settings),
        settings_source=child.settings_source,
        band_offer=ChildSettings.from_band(offer) if offer else None,
    )


def _check_dob(dob: date, today: date) -> None:
    if dob > today:
        raise HTTPException(422, "date of birth is in the future")


def _check_approach(ref: Reference, approach_id: str) -> None:
    if approach_id not in ref.approaches:
        raise HTTPException(422, f"unknown approach {approach_id!r}")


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
            raise HTTPException(422, "household_id is required (you belong to several)")
        household_id = ids[0]
    else:
        require_member(db, user, body.household_id)
        household_id = body.household_id
    _check_dob(body.dob, today)
    _check_approach(ref, body.approach_id)
    child = Child(
        household_id=household_id,
        name=body.name,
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
    if body.dob is not None:
        _check_dob(body.dob, today)
        child.dob = body.dob
    if body.interests is not None:
        child.interests = body.interests
    if body.settings is not None:
        child.settings = body.settings.model_dump(mode="json")
        child.settings_source = "custom"
        # The offer is relative to the band the parent edited from.
        child.settings_band = band_key(current_band(ref, child, today))
    db.add(child)
    db.commit()
    db.refresh(child)
    refresh_age_defaults(db, ref, child, today)
    return child_out(ref, child, today)


@router.delete("/children/{child_id}", operation_id="deleteChild", status_code=204)
def delete_child(child: ChildDep, db: DbDep, settings: SettingsDep) -> None:
    """Deletes the child and everything recorded for them (goals, targets, sessions, attempts
    and attempt recordings). Household recordings and pictures stay."""
    keys = db.exec(
        select(Attempt.recording_key)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .where(PracticeSession.child_id == child.id, Attempt.recording_key.is_not(None))  # type: ignore[union-attr]
    ).all()
    for key in keys:
        media = db.get(MediaFile, key)
        if media is not None and media.household_id == child.household_id:
            db.delete(media)
            remove_file(settings.media_dir, media)
    db.delete(child)  # the database cascades to every child-scoped table
    db.commit()


@router.post("/children/{child_id}/age-defaults", operation_id="answerAgeDefaults")
def answer_age_defaults(
    child: ChildDep, body: AgeDefaultsIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    """Apply the current age band's defaults, or dismiss the offer and keep custom settings."""
    today = clock.now().date()
    band = current_band(ref, child, today)
    if body.action == "apply":
        apply_band(child, band)
    else:
        child.settings_band = band_key(band)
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


def _outs(db: Session, ref: Reference, targets: list[Target]) -> list[TargetOut]:
    words = target_words(db, [t.id for t in targets if t.id is not None])
    return [target_out(ref, t, words[t.id or 0]) for t in targets]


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
        kept=_outs(db, ref, kept),
        unsupported=_outs(db, ref, unsupported),
    )


@router.post(
    "/children/{child_id}/approach",
    operation_id="changeApproach",
    responses={409: {"description": "Unsupported targets need archive_unsupported=true"}},
)
def change_approach(
    child: ChildDep, body: ApproachChangeIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> ChildOut:
    """SPEC 7: keep targets the new approach supports at their level, reset their scheduler
    state and log LevelChange(approach_change); archive the others once confirmed."""
    today = clock.now().date()
    _check_approach(ref, body.approach_id)
    if body.approach_id == child.approach_id:
        return child_out(ref, child, today)
    kept, unsupported = _split_targets(db, ref, child, body.approach_id)
    if unsupported and not body.archive_unsupported:
        raise HTTPException(
            409,
            f"{len(unsupported)} target(s) are of a kind {body.approach_id!r} doesn't support; "
            "preview the change and confirm with archive_unsupported=true",
        )
    now = clock.now()
    for t in kept:
        assert t.id is not None
        t.scheduler_state = {}
        db.add(t)
        db.add(
            LevelChange(
                target_id=t.id,
                from_level=t.level,
                to_level=t.level,
                reason="approach_change",
                at=now,
            )
        )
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
        db.add(t)
    child.approach_id = body.approach_id
    child.scheduler_state = {}
    db.add(child)
    db.commit()
    db.refresh(child)
    return child_out(ref, child, today)
