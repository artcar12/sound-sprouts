"""App factory: the /api routers plus the built frontend (web/dist) with an SPA fallback.

Run with `uvicorn app.main:create_app --factory`.
"""

import logging
import mimetypes
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path, PurePosixPath

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse
from sqlmodel import Session

from app.api import api_router, rate_router
from app.api.deps import warn_unreadable_cmudict
from app.config import APP_VERSION, Settings, get_settings
from app.db import Clock, make_engine
from app.engine.activities import check_activity_ids
from app.llm import LLMClient
from app.llm.client import configure_logging
from app.messages import Problem, problem_handler, validation_handler
from app.models.integrity import report_dangling_ids
from app.reference import load_reference
from app.retention import run_at_startup
from app.speech.assess import make_assessor

ALL_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]

# Vite's build.assetsDir: every file in it has a content hash in its name, so it never changes
# under the same URL and can be cached for a year. Everything else (index.html, favicons) is
# revalidated on each load so a deploy shows up at once. The app owns these headers rather
# than Caddy so they are the same behind Caddy, Cloudflare or a bare uvicorn (docs/DEPLOY.md).
ASSETS_DIR = "assets"
CACHE_IMMUTABLE = "public, max-age=31536000, immutable"
CACHE_REVALIDATE = "no-cache"
# 404s say so explicitly: without a header Cloudflare applies its browser cache TTL (4 hours)
# to them, and a stale 404 for a just-deployed hashed asset would stick.
CACHE_NONE = "no-store"

# The web app manifest (SPEC 19.1). Not every system mime table knows the extension, and the
# browser wants this type; registered here so the VM and a laptop answer the same.
mimetypes.add_type("application/manifest+json", ".webmanifest")


def _carries_rater_token(path: str) -> bool:
    """The SPA page and the API routes of a rater link: never stored by any cache (SPEC 18)."""
    return path in ("/rate", "/api/rate") or path.startswith(("/rate/", "/api/rate/"))


# Rater links carry their token in the path (SPEC 13, 18). uvicorn's access log writes the path
# of every request, so this filter replaces the token before the record is formatted.
_RATER_PATH = re.compile(r"(/rate/)[^/?\s]+")


class RaterTokenFilter(logging.Filter):
    """Hides rater tokens in uvicorn access records (`/rate/<token>` -> `/rate/[token]`)."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(
                _RATER_PATH.sub(r"\1[token]", a) if isinstance(a, str) else a for a in record.args
            )
        if isinstance(record.msg, str):
            record.msg = _RATER_PATH.sub(r"\1[token]", record.msg)
        return True


def hide_rater_tokens() -> None:
    """Install the filter on uvicorn's access logger once (idempotent)."""
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, RaterTokenFilter) for f in access.filters):
        access.addFilter(RaterTokenFilter())


def _not_found(detail: str = "Not Found") -> Problem:
    return Problem(404, "not_found", detail, headers={"Cache-Control": CACHE_NONE})


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    # Loaded here rather than in a lifespan hook so bad content stops `uvicorn --factory`
    # before it serves anything, and every app instance (tests, OpenAPI export) has it.
    # Raises ReferenceDataError naming each bad file and entry.
    reference = load_reference(settings.content_dir)
    # Every activity id in approaches.yaml has a round builder or is on the
    # not-yet-implemented list (empty today); raises ActivityRegistryError otherwise.
    check_activity_ids(reference)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # AC10: log rows whose reference ids are gone from the YAML. Not in create_app, so the
        # OpenAPI export never touches a database.
        with Session(app.state.engine) as db:
            app.state.dangling_ids = report_dangling_ids(db, app.state.reference)
        # Recording retention (SPEC 17): once at startup, then daily from the systemd timer.
        run_at_startup(app.state.engine, app.state.settings.media_dir)
        yield

    app = FastAPI(
        title="Sound Sprouts",
        version=APP_VERSION,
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
    # Auto-assist scoring (SPEC 15); `azure` raises here until TASK-19 builds it.
    app.state.assessor = make_assessor(settings.auto_assist_provider)
    configure_logging()
    # A set but unreadable CMUDICT_PATH is logged, not fatal: analysis falls back to the bank.
    warn_unreadable_cmudict(settings.cmudict_path)
    app.state.dangling_ids = []
    app.include_router(api_router)
    app.include_router(rate_router)
    hide_rater_tokens()
    # Parent-facing errors carry a code and parameters next to `detail` (SPEC 3.1).
    app.add_exception_handler(Problem, problem_handler)
    app.add_exception_handler(RequestValidationError, validation_handler)

    @app.middleware("http")
    async def no_store_rater_routes(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # Every answer under /api/rate (404s and 422s included) is no-store; the recording's
        # own `private, no-store` is kept. The service worker never handles these either.
        response = await call_next(request)
        path = request.url.path
        stored = "no-store" in response.headers.get("cache-control", "")
        if path.startswith("/api/") and _carries_rater_token(path) and not stored:
            response.headers["Cache-Control"] = CACHE_NONE
        return response

    # Registered after the real routers, so it only catches unknown /api paths and keeps
    # them from falling through to the SPA.
    @app.api_route("/api", methods=ALL_METHODS, include_in_schema=False)
    @app.api_route("/api/{rest:path}", methods=ALL_METHODS, include_in_schema=False)
    def api_not_found(rest: str = "") -> None:
        raise _not_found()

    dist = settings.web_dist_dir.resolve()

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def spa(path: str) -> FileResponse:
        index = dist / "index.html"
        if not index.is_file():
            raise _not_found(f"Frontend not built: {index} is missing. Run `make build`.")
        if "\x00" in path:
            raise _not_found()
        file = _static_file(dist, path)
        if file is None:
            # A missing file (a stale hashed asset after a deploy, /favicon.ico) is a 404, not
            # the SPA index: HTML under a .js URL breaks the page and would get cached.
            if _is_file_request(path):
                raise _not_found()
            file = index
        if _carries_rater_token("/" + path):
            cache = CACHE_NONE  # the token is in the page's URL
        elif file.is_relative_to(dist / ASSETS_DIR):
            cache = CACHE_IMMUTABLE
        else:
            cache = CACHE_REVALIDATE  # index.html, sw.js, the manifest, icons (SPEC 19.1)
        return FileResponse(file, headers={"Cache-Control": cache})

    return app


def _static_file(dist: Path, path: str) -> Path | None:
    """The file under dist for this URL path, or None (then the SPA index is served)."""
    if not path:
        return None
    try:
        candidate = (dist / path).resolve()
        if candidate.is_relative_to(dist) and candidate.is_file():
            return candidate
    except (OSError, ValueError):  # unrepresentable path (NUL byte, too long)
        pass
    return None


def _is_file_request(path: str) -> bool:
    """True for URLs that name a file rather than an SPA route: anything under the assets
    folder, or a last segment with an extension. SPA routes never contain a dot."""
    first, _, _ = path.partition("/")
    return first == ASSETS_DIR or bool(PurePosixPath(path).suffix)
