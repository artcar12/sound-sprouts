"""Liveness plus a database check, used by deploy/release.sh to decide on rollback (SPEC 19).

The check opens the database and confirms every table the models expect is there, so a missing
or unreadable database, or a migration that failed half way and dropped a table, fails the
deploy's health check instead of passing on process liveness alone.
"""

import logging
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import inspect
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import SQLModel

router = APIRouter(tags=["health"])
log = logging.getLogger(__name__)


class Health(BaseModel):
    status: Literal["ok"]


@router.get("/health", operation_id="getHealth")
def health(request: Request) -> Health:
    try:
        tables = set(inspect(request.app.state.engine).get_table_names())
    except SQLAlchemyError:
        log.exception("health: database unavailable")
        raise HTTPException(status_code=503, detail="Database unavailable.") from None
    missing = sorted(set(SQLModel.metadata.tables) - tables)
    if missing:
        log.error("health: tables missing from the database: %s", ", ".join(missing))
        raise HTTPException(status_code=503, detail="Database schema incomplete.")
    return Health(status="ok")
