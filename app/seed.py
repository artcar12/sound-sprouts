"""Seed a household and its first login (SPEC 18: Stage 1 seeds one household, signup closed)."""

from sqlmodel import Session, select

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
