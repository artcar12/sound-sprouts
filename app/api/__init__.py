"""API routers. Every router is included under /api by `api_router`.

Every /api request passes `require_csrf_header` (state-changing methods need X-Requested-With,
SPEC 18). Routes that read or change household data take a membership dependency from
`app.api.deps`; tests/api/test_isolation.py sweeps the route table to check it.
"""

from fastapi import APIRouter, Depends

from app.api import (
    auth,
    children,
    confusion,
    goals,
    health,
    household_words,
    households,
    media,
    reference,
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
    media,
):
    api_router.include_router(module.router)
