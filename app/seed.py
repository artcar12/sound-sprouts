"""Seed a household and its first login (SPEC 18: Stage 1 seeds one household, signup closed)."""

from datetime import datetime

from sqlmodel import Session, select

from app.audit import record
from app.auth import hash_password, normalize_email
from app.models import Household, Membership, User

MIN_PASSWORD_LENGTH = 12


def seed_household(
    db: Session, household_name: str, email: str, password: str
) -> tuple[Household, User]:
    """Create a household and an owner login. Refuses an email that already exists."""
    email = normalize_email(email)
    if "@" not in email:
        raise ValueError(f"not an email address: {email!r}")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"password must be at least {MIN_PASSWORD_LENGTH} characters")
    if db.exec(select(User).where(User.email == email)).first() is not None:
        raise ValueError(f"a login for {email} already exists")
    household = Household(name=household_name, settings={})
    user = User(email=email, password_hash=hash_password(password))
    db.add(household)
    db.add(user)
    db.flush()
    assert household.id is not None and user.id is not None
    db.add(Membership(user_id=user.id, household_id=household.id, role="owner"))
    db.commit()
    db.refresh(household)
    db.refresh(user)
    return household, user


def add_member(
    db: Session,
    household_id: int,
    email: str,
    password: str,
    role: str = "member",
    *,
    now: datetime | None = None,
    audit_user_id: int | None = None,
) -> User:
    """Add a login to an existing household. Creates the login when the email is new,
    attaches an existing login unchanged when it is not, and records an audit event when
    `now` is given (SPEC 18, TASK-46). The actor is `audit_user_id` when provided, else
    the added user's own id.

    Refusals (ValueError, no database change):
      - unknown household id
      - invalid role
      - email already a member of that household
    """
    email = normalize_email(email)
    if "@" not in email:
        raise ValueError(f"not an email address: {email!r}")
    if role not in ("owner", "member"):
        raise ValueError("role must be 'owner' or 'member'")
    household = db.get(Household, household_id)
    if household is None:
        raise ValueError(f"no household with id {household_id}")
    existing_user = db.exec(select(User).where(User.email == email)).first()
    if existing_user is not None:
        membership = db.exec(
            select(Membership).where(
                Membership.user_id == existing_user.id,
                Membership.household_id == household_id,
            )
        ).first()
        if membership is not None:
            raise ValueError(f"{email} is already a member of this household")
        user = existing_user
    else:
        if len(password) < MIN_PASSWORD_LENGTH:
            raise ValueError(f"password must be at least {MIN_PASSWORD_LENGTH} characters")
        user = User(email=email, password_hash=hash_password(password))
        db.add(user)
        db.flush()
    assert user.id is not None
    db.add(Membership(user_id=user.id, household_id=household_id, role=role))
    if audit_user_id is not None and now is None:
        raise ValueError("now is required when audit_user_id is given")
    if now is not None:
        record(
            db,
            household_id=household_id,
            user_id=audit_user_id if audit_user_id is not None else user.id,
            action="add_member",
            target_id=user.id,
            now=now,
        )
    db.commit()
    db.refresh(user)
    return user
