"""Shared FastAPI dependencies: reference data, login, CSRF and household membership.

Every household- or child-scoped route resolves its path ids through the `*Dep` dependencies
below, which all end in `require_member`: a row in a household the caller doesn't belong to is
a 404, the same as a row that doesn't exist, so ids of other households can't be probed.
"""

import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from fastapi import Cookie, Depends, Request
from sqlmodel import Session, select

from app.auth import COOKIE_NAME, session_user
from app.config import Settings
from app.db import ClockDep, DbDep
from app.engine.cmudict import DictLookup, Lookup
from app.llm import LLMClient
from app.messages import Problem
from app.models import (
    Child,
    Goal,
    Household,
    Membership,
    PracticeSession,
    Suggestion,
    Target,
    User,
)
from app.reference import Reference

log = logging.getLogger(__name__)

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
CSRF_HEADER = "X-Requested-With"


def get_reference(request: Request) -> Reference:
    """The reference data loaded at startup (SPEC.md section 5)."""
    return request.app.state.reference


ReferenceDep = Annotated[Reference, Depends(get_reference)]


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


SettingsDep = Annotated[Settings, Depends(get_app_settings)]


def get_llm(request: Request) -> LLMClient:
    """The LLM client (SPEC 16). Configured from Settings; replaced by a replay in tests."""
    return request.app.state.llm


LLMDep = Annotated[LLMClient, Depends(get_llm)]


def warn_unreadable_cmudict(path: Path | None) -> bool:
    """Log a warning when `CMUDICT_PATH` is set but is not a readable file, so a typo'd path
    doesn't look the same as "not configured" (analysis then uses the word bank only, SPEC 12).
    Called at startup and when the file is first read. True when it warned."""
    if path is None or (path.is_file() and os.access(path, os.R_OK)):
        return False
    log.warning(
        "CMUDICT_PATH is set to %s, which is not a readable file: confusion analysis will "
        "transcribe word-bank words only",
        path,
    )
    return True


def get_cmudict(request: Request) -> Lookup | None:
    """CMUdict lookup from `CMUDICT_PATH`, read once on first use; None when not set, or when
    the file is missing or unreadable (logged; word-bank words still have transcriptions).
    Tests set `app.state.cmudict`."""
    state = request.app.state
    if not hasattr(state, "cmudict"):
        path = state.settings.cmudict_path
        lookup = None
        if path is not None and not warn_unreadable_cmudict(path):
            try:
                text = path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                log.warning("CMUDICT_PATH %s could not be read", path, exc_info=True)
            else:
                lookup = DictLookup.from_cmudict_lines(text.splitlines())
        state.cmudict = lookup
    return state.cmudict


CmudictDep = Annotated[Lookup | None, Depends(get_cmudict)]


def require_csrf_header(request: Request) -> None:
    """State-changing requests must carry `X-Requested-With` (SPEC 18).

    A cross-site form or a simple fetch can't set a custom header without a CORS preflight,
    which this app never grants, so the header proves the request came from our own pages.
    Read from the request directly so it doesn't appear as a parameter in the OpenAPI schema.
    """
    if request.method not in SAFE_METHODS and not request.headers.get(CSRF_HEADER):
        raise Problem(403, "csrf_missing", f"missing {CSRF_HEADER} header", header=CSRF_HEADER)


def current_user(
    db: DbDep,
    clock: ClockDep,
    token: Annotated[str | None, Cookie(alias=COOKIE_NAME, include_in_schema=False)] = None,
) -> User:
    user = session_user(db, token, clock.now()) if token else None
    if user is None:
        raise Problem(401, "not_signed_in", "not signed in")
    return user


UserDep = Annotated[User, Depends(current_user)]


def member_household_ids(db: Session, user: User) -> list[int]:
    return list(db.exec(select(Membership.household_id).where(Membership.user_id == user.id)))


def require_member(db: Session, user: User, household_id: int) -> None:
    """404 unless the user belongs to the household."""
    row = db.get(Membership, (user.id, household_id))
    if row is None:
        raise Problem(404, "not_found", "Not Found")


def get_household(household_id: int, db: DbDep, user: UserDep) -> Household:
    require_member(db, user, household_id)
    household = db.get(Household, household_id)
    if household is None:  # pragma: no cover - membership implies the household exists
        raise Problem(404, "not_found", "Not Found")
    return household


HouseholdDep = Annotated[Household, Depends(get_household)]


def load_child(db: Session, user: User, child_id: int) -> Child:
    child = db.get(Child, child_id)
    if child is None:
        raise Problem(404, "not_found", "Not Found")
    require_member(db, user, child.household_id)
    return child


def get_child(child_id: int, db: DbDep, user: UserDep) -> Child:
    return load_child(db, user, child_id)


ChildDep = Annotated[Child, Depends(get_child)]


@dataclass
class GoalCtx:
    goal: Goal
    child: Child


def get_goal(goal_id: int, db: DbDep, user: UserDep) -> GoalCtx:
    goal = db.get(Goal, goal_id)
    if goal is None:
        raise Problem(404, "not_found", "Not Found")
    return GoalCtx(goal, load_child(db, user, goal.child_id))


GoalDep = Annotated[GoalCtx, Depends(get_goal)]


@dataclass
class TargetCtx:
    target: Target
    child: Child


def get_target(target_id: int, db: DbDep, user: UserDep) -> TargetCtx:
    target = db.get(Target, target_id)
    if target is None:
        raise Problem(404, "not_found", "Not Found")
    return TargetCtx(target, load_child(db, user, target.child_id))


TargetDep = Annotated[TargetCtx, Depends(get_target)]


@dataclass
class SessionCtx:
    session: PracticeSession
    child: Child


def get_practice_session(session_id: int, db: DbDep, user: UserDep) -> SessionCtx:
    session = db.get(PracticeSession, session_id)
    if session is None:
        raise Problem(404, "not_found", "Not Found")
    return SessionCtx(session, load_child(db, user, session.child_id))


SessionDep = Annotated[SessionCtx, Depends(get_practice_session)]


@dataclass
class SuggestionCtx:
    suggestion: Suggestion
    child: Child


def get_suggestion(suggestion_id: int, db: DbDep, user: UserDep) -> SuggestionCtx:
    suggestion = db.get(Suggestion, suggestion_id)
    if suggestion is None:
        raise Problem(404, "not_found", "Not Found")
    return SuggestionCtx(suggestion, load_child(db, user, suggestion.child_id))


SuggestionDep = Annotated[SuggestionCtx, Depends(get_suggestion)]
