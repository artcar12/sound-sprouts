"""Passwords and server-side login sessions (SPEC.md section 18).

Passwords are hashed with argon2 (argon2-cffi defaults). A login creates an `AuthSession` row
keyed by the SHA-256 of a random token; the token travels only in the cookie, so a leaked
database can't be replayed as a cookie.
"""

import hashlib
import secrets
from datetime import datetime, timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlmodel import Session, select

from app.models import AuthSession, User

COOKIE_NAME = "ss_session"
_hasher = PasswordHasher()
# Verified against when the email is unknown, so a miss takes as long as a wrong password.
_DUMMY_HASH = _hasher.hash("not-a-real-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def authenticate(db: Session, email: str, password: str) -> User | None:
    user = db.exec(select(User).where(User.email == normalize_email(email))).first()
    try:
        _hasher.verify(user.password_hash if user else _DUMMY_HASH, password)
    except (VerificationError, InvalidHashError):
        return None
    if user is None:
        return None
    if _hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
        db.add(user)
        db.commit()
    return user


def _token_id(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user: User, now: datetime, days: int) -> tuple[str, AuthSession]:
    """Create a login session; returns the cookie token and the row."""
    assert user.id is not None
    token = secrets.token_urlsafe(32)
    row = AuthSession(
        id=_token_id(token), user_id=user.id, created_at=now, expires_at=now + timedelta(days=days)
    )
    db.add(row)
    db.commit()
    return token, row


def session_user(db: Session, token: str, now: datetime) -> User | None:
    row = db.get(AuthSession, _token_id(token))
    if row is None:
        return None
    if row.expires_at <= now:
        db.delete(row)
        db.commit()
        return None
    return db.get(User, row.user_id)


def end_session(db: Session, token: str) -> None:
    row = db.get(AuthSession, _token_id(token))
    if row is not None:
        db.delete(row)
        db.commit()
