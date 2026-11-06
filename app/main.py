"""App factory: the /api routers plus the built frontend (web/dist) with an SPA fallback.

Run with `uvicorn app.main:create_app --factory`.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from sqlmodel import Session

from app.api import api_router
from app.config import Settings, get_settings
from app.db import Clock, make_engine
from app.engine.activities import check_activity_ids
from app.llm import LLMClient
from app.llm.client import configure_logging
from app.models.integrity import report_dangling_ids
from app.reference import load_reference

ALL_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    # Loaded here rather than in a lifespan hook so bad content stops `uvicorn --factory`
    # before it serves anything, and every app instance (tests, OpenAPI export) has it.
    # Raises ReferenceDataError naming each bad file and entry.
    reference = load_reference(settings.content_dir)
    # Every activity id in approaches.yaml has a round builder or is on the Stage 1
    # not-yet-implemented list (listening); raises ActivityRegistryError otherwise.
    check_activity_ids(reference)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # AC10: log rows whose reference ids are gone from the YAML. Not in create_app, so the
        # OpenAPI export never touches a database.
        with Session(app.state.engine) as db:
            app.state.dangling_ids = report_dangling_ids(db, app.state.reference)
        yield

    app = FastAPI(
        title="Sound Sprouts",
        version="0.1.0",
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.reference = reference
    app.state.engine = make_engine(settings.database_url)  # connects lazily
    app.state.clock = Clock()
    # LiteLLM + instructor (SPEC 16); tests and the eval harness swap in recorded replies.
    app.state.llm = LLMClient(settings)
    configure_logging()
    app.state.dangling_ids = []
    app.include_router(api_router)

    # Registered after the real routers, so it only catches unknown /api paths and keeps
    # them from falling through to the SPA.
    @app.api_route("/api/{rest:path}", methods=ALL_METHODS, include_in_schema=False)
    def api_not_found(rest: str) -> None:
        raise HTTPException(status_code=404, detail="Not Found")

    dist = settings.web_dist_dir.resolve()

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def spa(path: str) -> FileResponse:
        index = dist / "index.html"
        if not index.is_file():
            raise HTTPException(
                status_code=404,
                detail=f"Frontend not built: {index} is missing. Run `make build`.",
            )
        return FileResponse(_static_file(dist, path) or index)

    return app


def _static_file(dist: Path, path: str) -> Path | None:
    """The file under dist for this URL path, or None (then the SPA index is served)."""
    if not path:
        return None
    candidate = (dist / path).resolve()
    if candidate.is_relative_to(dist) and candidate.is_file():
        return candidate
    return None
