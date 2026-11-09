"""The audit log of exports, deletes and retention changes (SPEC 18, TASK-36).

One `AuditEvent` row per action: the household, the user who did it, the action, the child or
household it was about, the new window for a retention change, and the time. Never content:
no names, emails, words or file keys. Rows are added in the same transaction as the action, so
a delete that fails to commit leaves no event behind.

Deleting a household deletes its events and adds one `delete_household` event, which is the
only row that outlives the household (two numbers and a time). Deleting a child keeps the
household's events, the child's own included: they name the child by id only.
"""

from datetime import datetime

from sqlmodel import Session, col, select

from app.models import AuditEvent
from app.models.types import AuditAction


def record(
    db: Session,
    *,
    household_id: int,
    user_id: int,
    action: AuditAction,
    target_id: int,
    now: datetime,
    detail: str | None = None,
) -> None:
    """Add an event (the caller commits)."""
    db.add(
        AuditEvent(
            household_id=household_id,
            user_id=user_id,
            action=action,
            target_id=target_id,
            detail=detail,
            created_at=now,
        )
    )


def household_events(db: Session, household_id: int, limit: int = 100) -> list[AuditEvent]:
    """The household's most recent events, newest first."""
    return list(
        db.exec(
            select(AuditEvent)
            .where(AuditEvent.household_id == household_id)
            .order_by(col(AuditEvent.created_at).desc(), col(AuditEvent.id).desc())
            .limit(limit)
        )
    )


def forget_household(db: Session, household_id: int) -> None:
    """Delete the household's events (its own delete event is added after)."""
    for event in db.exec(select(AuditEvent).where(AuditEvent.household_id == household_id)):
        db.delete(event)
