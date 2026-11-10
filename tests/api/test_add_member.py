"""Tests for app.seed.add_member (TASK-46).

Every household, login and child here is obviously fake.
"""

from datetime import UTC, datetime

import pytest
from sqlalchemy import func
from sqlmodel import Session, select

from app.audit import household_events
from app.auth import authenticate, hash_password
from app.models import AuditEvent, Membership, User
from app.seed import add_member, seed_household

PASSWORD = "correct horse battery staple"
OTHER_PASSWORD = "another horse battery staple"


def counts(db: Session) -> dict[str, int]:
    return {
        "user": db.exec(select(func.count()).select_from(User)).one(),  # type: ignore[call-overload]
        "membership": db.exec(select(func.count()).select_from(Membership)).one(),  # type: ignore[call-overload]
        "audit_event": db.exec(select(func.count()).select_from(AuditEvent)).one(),  # type: ignore[call-overload]
    }


def test_add_member_creates_user_and_membership_for_fresh_email(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    before = counts(db)
    user = add_member(
        db,
        household.id,  # type: ignore[arg-type]
        "New@Example.test",
        OTHER_PASSWORD,
        "member",
        now=datetime.now(UTC),
        audit_user_id=1,
    )
    after = counts(db)
    assert after["user"] == before["user"] + 1
    assert after["membership"] == before["membership"] + 1
    assert after["audit_event"] == before["audit_event"] + 1
    assert user.email == "new@example.test"
    assert user.password_hash != OTHER_PASSWORD
    assert authenticate(db, "new@example.test", OTHER_PASSWORD) is user
    membership = db.exec(
        select(Membership).where(
            Membership.user_id == user.id,
            Membership.household_id == household.id,
        )
    ).one()
    assert membership.role == "member"


def test_add_member_attaches_existing_user_without_changing_password(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    existing = User(email="existing@example.test", password_hash=hash_password(OTHER_PASSWORD))
    db.add(existing)
    db.commit()
    old_hash = existing.password_hash
    before = counts(db)
    user = add_member(
        db,
        household.id,  # type: ignore[arg-type]
        "existing@example.test",
        "ignored password",
        "owner",
        now=datetime.now(UTC),
        audit_user_id=1,
    )
    after = counts(db)
    assert after["user"] == before["user"]
    assert after["membership"] == before["membership"] + 1
    assert user.password_hash == old_hash
    membership = db.exec(
        select(Membership).where(
            Membership.user_id == user.id,
            Membership.household_id == household.id,
        )
    ).one()
    assert membership.role == "owner"


def test_add_member_refuses_unknown_household(db: Session) -> None:
    seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    before = counts(db)
    with pytest.raises(ValueError, match="no household with id 999"):
        add_member(db, 999, "new@example.test", OTHER_PASSWORD)
    assert counts(db) == before


def test_add_member_refuses_invalid_role(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    before = counts(db)
    with pytest.raises(ValueError, match="role must be"):
        add_member(db, household.id, "new@example.test", OTHER_PASSWORD, "admin")  # type: ignore[arg-type]
    assert counts(db) == before


def test_add_member_refuses_duplicate_membership(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    add_member(db, household.id, "member@example.test", OTHER_PASSWORD)  # type: ignore[arg-type]
    before = counts(db)
    with pytest.raises(ValueError, match="already a member"):
        add_member(db, household.id, "member@example.test", OTHER_PASSWORD)  # type: ignore[arg-type]
    assert counts(db) == before


def test_add_member_requires_password_for_new_login(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    with pytest.raises(ValueError, match="password must be at least"):
        add_member(db, household.id, "new@example.test", "short")  # type: ignore[arg-type]


def test_add_member_audit_event_written_in_same_transaction_and_absent_on_failure(
    db: Session,
) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    now = datetime.now(UTC)
    user = add_member(
        db,
        household.id,  # type: ignore[arg-type]
        "new@example.test",
        OTHER_PASSWORD,
        now=now,
        audit_user_id=1,
    )
    events = household_events(db, household.id)  # type: ignore[arg-type]
    assert len(events) == 1
    assert events[0].action == "add_member"
    assert events[0].user_id == 1
    assert events[0].target_id == user.id
    assert events[0].household_id == household.id

    # A refused add leaves no event behind.
    before = counts(db)
    with pytest.raises(ValueError, match="already a member"):
        add_member(
            db,
            household.id,  # type: ignore[arg-type]
            "new@example.test",
            OTHER_PASSWORD,
            now=now,
            audit_user_id=1,
        )
    assert counts(db) == before
    assert len(household_events(db, household.id)) == 1  # type: ignore[arg-type]


def test_add_member_requires_now_when_audit_user_id_given(db: Session) -> None:
    household, _ = seed_household(db, "Fake household", "owner@example.test", PASSWORD)
    with pytest.raises(ValueError, match="now is required"):
        add_member(
            db,
            household.id,  # type: ignore[arg-type]
            "new@example.test",
            OTHER_PASSWORD,
            audit_user_id=1,
        )
