"""API routers. Every router is included under /api by `api_router`.

Every /api request passes `require_csrf_header` (state-changing methods need X-Requested-With,
SPEC 18). Routes that read or change household data take a membership dependency from
`app.api.deps`; tests/api/test_isolation.py sweeps the route table to check it.

The rater-link routes (`rate_router`, SPEC 13 and 18) are the one exception: they take a probe's
token instead of a session and have no CSRF check, so they are mounted on their own.
"""

from fastapi import APIRouter, Depends

from app.api import (
    auth,
    auto_assist,
    children,
    confusion,
    data_rights,
    goals,
    health,
    household_words,
    households,
    intelligibility,
    media,
    progress,
    rate,
    reference,
    reports,
    sessions,
    suggestions,
    targets,
)
from app.api.deps import require_csrf_header

api_router = APIRouter(prefix="/api", dependencies=[Depends(require_csrf_header)])
for module in (
    health,
    auth,
    reference,
    households,
    household_words,
    children,
    goals,
    targets,
    sessions,
    suggestions,
    confusion,
    intelligibility,
    progress,
    reports,
    auto_assist,
    data_rights,
    media,
):
    api_router.include_router(module.router)

# Token, not session: no login and no CSRF dependency (app.api.rate explains the gate).
rate_router = rate.router
