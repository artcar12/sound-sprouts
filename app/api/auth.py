"""Login, logout and the current user (SPEC 18). Signup is closed: logins come from the seed."""

from typing import Annotated

from fastapi import APIRouter, Cookie, Response
from pydantic import BaseModel
from sqlmodel import select

from app.api.deps import SettingsDep, UserDep
from app.auth import COOKIE_NAME, authenticate, end_session, start_session
from app.db import ClockDep, DbDep
from app.messages import Problem
from app.models import Household, Membership
from app.models.types import MembershipRole

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str


class HouseholdOut(BaseModel):
    id: int
    name: str
    role: MembershipRole


class Me(BaseModel):
    id: int
    email: str
    households: list[HouseholdOut]


def me_out(db: DbDep, user) -> Me:
    rows = db.exec(
        select(Household, Membership.role)
        .join(Membership, Membership.household_id == Household.id)  # type: ignore[arg-type]
        .where(Membership.user_id == user.id)
        .order_by(Household.id)  # type: ignore[arg-type]
    )
    return Me(
        id=user.id,
        email=user.email,
        households=[HouseholdOut(id=h.id, name=h.name, role=role) for h, role in rows],
    )


@router.post("/login", operation_id="login", responses={401: {"description": "Bad login"}})
def login(
    body: LoginIn, response: Response, db: DbDep, clock: ClockDep, settings: SettingsDep
) -> Me:
    user = authenticate(db, body.email, body.password)
    if user is None:
        raise Problem(401, "bad_login", "wrong email or password")
    token, _row = start_session(db, user, clock.now(), settings.session_days)
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.session_days * 24 * 3600,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )
    return me_out(db, user)


@router.post("/logout", operation_id="logout", status_code=204)
def logout(
    response: Response,
    db: DbDep,
    _user: UserDep,
    settings: SettingsDep,
    token: Annotated[str | None, Cookie(alias=COOKIE_NAME, include_in_schema=False)] = None,
) -> None:
    if token:
        end_session(db, token)
    response.delete_cookie(
        COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax"
    )


@router.get("/me", operation_id="getMe")
def me(db: DbDep, user: UserDep) -> Me:
    return me_out(db, user)
