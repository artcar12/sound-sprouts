"""Data export and delete, and recording retention (SPEC 17, 18; TASK-22).

- `GET /api/children/{child_id}/export` and `GET /api/households/{household_id}/export`: a zip
  (`app.data_rights` describes it), streamed, `private, no-store`, named by id and date only.
- `DELETE /api/households/{household_id}`: the owner deletes the household and everything in it.
  The body carries the owner's password (a re-auth step, so a left-open tab or a stolen cookie
  alone can't do it). The login ends with the household.
- `GET`/`PATCH /api/households/{household_id}/retention`: how long the child's recordings are
  kept; a PATCH applies the new window to this household at once and says how many went.
"""

from datetime import datetime

from fastapi import APIRouter, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlmodel import col, select

from app.api.deps import ChildDep, HouseholdDep, SettingsDep, UserDep
from app.audit import household_events, record
from app.auth import COOKIE_NAME, authenticate
from app.data_rights import build_export, delete_household, iter_file
from app.db import ClockDep, DbDep
from app.messages import Problem
from app.models import Child, Membership, User
from app.models.types import AuditAction
from app.retention import Retention, apply_retention, read_retention, write_retention

router = APIRouter(tags=["data"])

ZIP_RESPONSE = {
    200: {"content": {"application/zip": {}}, "description": "A zip of data.json and media/"}
}


def _zip_response(spool, filename: str) -> StreamingResponse:  # type: ignore[no-untyped-def]
    return StreamingResponse(
        iter_file(spool),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get(
    "/children/{child_id}/export",
    operation_id="exportChild",
    response_class=StreamingResponse,
    responses=ZIP_RESPONSE,
)
def export_child(
    child: ChildDep, db: DbDep, user: UserDep, settings: SettingsDep, clock: ClockDep
) -> StreamingResponse:
    """Everything stored for this child: profile, settings, goals, targets, level changes,
    sessions, attempts (with auto suggestions), suggestions, confusion log and analyses,
    intelligibility checks and ratings, and every recording of the child."""
    now = clock.now()
    assert child.id is not None and user.id is not None
    record(
        db,
        household_id=child.household_id,
        user_id=user.id,
        action="export_child",
        target_id=child.id,
        now=now,
    )
    db.commit()
    spool = build_export(db, settings.media_dir, now, child=child)
    return _zip_response(spool, f"sound-sprouts-child-{child.id}-{now.date().isoformat()}.zip")


@router.get(
    "/households/{household_id}/export",
    operation_id="exportHousehold",
    response_class=StreamingResponse,
    responses=ZIP_RESPONSE,
)
def export_household(
    household: HouseholdDep, db: DbDep, user: UserDep, settings: SettingsDep, clock: ClockDep
) -> StreamingResponse:
    """Everything stored for the household: every child's data, household words, the
    redaction list, display and retention settings, members, recordings, pictures and the
    audit log."""
    now = clock.now()
    assert household.id is not None and user.id is not None
    record(
        db,
        household_id=household.id,
        user_id=user.id,
        action="export_household",
        target_id=household.id,
        now=now,
    )
    db.commit()
    spool = build_export(db, settings.media_dir, now, household=household)
    name = f"sound-sprouts-household-{household.id}-{now.date().isoformat()}.zip"
    return _zip_response(spool, name)


class DeleteHouseholdIn(BaseModel):
    # The signed-in owner's password, checked again before anything is deleted.
    password: str = Field(min_length=1, max_length=200)


@router.delete(
    "/households/{household_id}",
    operation_id="deleteHousehold",
    status_code=204,
    responses={403: {"description": "Wrong password, or not the household's owner"}},
)
def delete_household_route(
    household: HouseholdDep,
    body: DeleteHouseholdIn,
    response: Response,
    db: DbDep,
    user: UserDep,
    settings: SettingsDep,
    clock: ClockDep,
) -> None:
    """Delete the household and everything it holds: children and all their data, words,
    recordings, pictures, settings, memberships, and logins that belong to no other
    household. Files go from the server at once; backups keep them for a limited time
    (SPEC 18). This can't be undone."""
    membership = db.get(Membership, (user.id, household.id))
    if membership is None or membership.role != "owner":
        raise Problem(403, "owner_only", "only the household's owner can delete it")
    checked = authenticate(db, user.email, body.password)
    if checked is None or checked.id != user.id:
        raise Problem(403, "reauth_failed", "that password is not right")
    assert user.id is not None
    delete_household(db, settings.media_dir, household, user_id=user.id, now=clock.now())
    response.delete_cookie(
        COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax"
    )


class RetentionOut(BaseModel):
    recording_retention: Retention
    # Recordings deleted by this request (a PATCH that shortened the window); 0 on a read.
    removed: int


class RetentionIn(BaseModel):
    recording_retention: Retention


@router.get("/households/{household_id}/retention", operation_id="getRetention")
def get_retention(household: HouseholdDep) -> RetentionOut:
    """How long recordings of the children's voices are kept (SPEC 17)."""
    return RetentionOut(recording_retention=read_retention(household), removed=0)


@router.patch("/households/{household_id}/retention", operation_id="updateRetention")
def update_retention(
    household: HouseholdDep,
    body: RetentionIn,
    db: DbDep,
    user: UserDep,
    settings: SettingsDep,
    clock: ClockDep,
) -> RetentionOut:
    """Set the window and apply it to this household now: recordings older than it are
    deleted at once (their attempts, entries and checks stay). Parent word recordings and
    pictures are never affected."""
    assert household.id is not None and user.id is not None
    if read_retention(household) != body.recording_retention:
        record(
            db,
            household_id=household.id,
            user_id=user.id,
            action="retention_change",
            target_id=household.id,
            now=clock.now(),
            detail=body.recording_retention,
        )
    write_retention(household, body.recording_retention)
    db.add(household)
    db.commit()
    db.refresh(household)
    counts = apply_retention(db, settings.media_dir, household, clock.now())
    return RetentionOut(recording_retention=read_retention(household), removed=counts.total)


class AuditEventOut(BaseModel):
    id: int
    action: AuditAction
    created_at: datetime
    # Who: the member's email, or null when that login no longer exists.
    by: str | None
    # A child action's child id (null for household actions); its name while the child exists.
    child_id: int | None
    child_name: str | None
    # The added login's email for add_member while that login still exists.
    target_email: str | None = None
    # A retention change's new window.
    recording_retention: Retention | None


@router.get(
    "/households/{household_id}/audit-events",
    operation_id="listAuditEvents",
    responses={403: {"description": "Not the household's owner"}},
)
def list_audit_events(household: HouseholdDep, db: DbDep, user: UserDep) -> list[AuditEventOut]:
    """The household's latest 100 exports, deletes and retention changes, newest first
    (SPEC 18). Owner only, like household delete."""
    membership = db.get(Membership, (user.id, household.id))
    if membership is None or membership.role != "owner":
        raise Problem(403, "owner_only", "only the household's owner can see this")
    assert household.id is not None
    events = household_events(db, household.id)
    user_ids = {e.user_id for e in events} | {
        e.target_id for e in events if e.action == "add_member"
    }
    emails = dict(db.exec(select(User.id, User.email).where(col(User.id).in_(user_ids))).all())
    child_ids = {e.target_id for e in events if e.action in CHILD_ACTIONS}
    names = dict(
        db.exec(
            select(Child.id, Child.name).where(
                col(Child.id).in_(child_ids), Child.household_id == household.id
            )
        ).all()
    )
    out = []
    for e in events:
        assert e.id is not None
        child_id = e.target_id if e.action in CHILD_ACTIONS else None
        out.append(
            AuditEventOut(
                id=e.id,
                action=e.action,
                created_at=e.created_at,
                by=emails.get(e.user_id),
                child_id=child_id,
                child_name=names.get(child_id) if child_id is not None else None,
                target_email=emails.get(e.target_id) if e.action == "add_member" else None,
                recording_retention=e.detail if e.action == "retention_change" else None,  # type: ignore[arg-type]
            )
        )
    return out


CHILD_ACTIONS: frozenset[str] = frozenset({"export_child", "delete_child"})
