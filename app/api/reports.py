"""The SLP summary PDF (SPEC 14, TASK-18).

`GET /api/children/{child_id}/slp-summary.pdf?start&end&tz` answers `application/pdf`: the
weekly progress series, error trends, intelligibility, confusion log highlights and
`mention_to_slp` notes for whole days `start` to `end` in `tz` (defaults and limits as the
progress route), rendered by `app.reports.slp_summary`. Household-scoped through `ChildDep`.
The file name carries the dates only, never the child's name.
"""

import logging
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import ChildDep, ReferenceDep
from app.api.goals import child_redactor
from app.api.progress import range_or_problem
from app.db import ClockDep, DbDep
from app.messages import Problem
from app.reports.slp_summary import (
    PdfUnavailable,
    generated_at,
    render_html,
    render_pdf,
    slp_summary,
)

log = logging.getLogger(__name__)

router = APIRouter(tags=["reports"])


@router.get(
    "/children/{child_id}/slp-summary.pdf",
    operation_id="getSlpSummaryPdf",
    response_class=Response,
    responses={
        200: {"content": {"application/pdf": {}}, "description": "The summary as a PDF"},
        422: {"description": "Start after end, a range too long, or an unknown time zone"},
        503: {"description": "The PDF engine (WeasyPrint or Pango) cannot be loaded"},
    },
)
def get_slp_summary_pdf(
    child: ChildDep,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    start: date | None = None,
    end: date | None = None,
    tz: Annotated[str, Query(max_length=64)] = "UTC",
) -> Response:
    """A PDF for the child's SLP covering whole days `start` to `end` in time zone `tz`
    (default: the 12 weeks up to today), by week, in clinical terms."""
    now = clock.now()
    rng = range_or_problem(now, start=start, end=end, group="week", tz=tz)
    redactor = child_redactor(db, child)
    summary = slp_summary(
        db,
        ref,
        child,
        rng,
        today=generated_at(now, rng),
        redact=lambda text: redactor.redact(text).text,
    )
    try:
        pdf = render_pdf(render_html(summary))
    except PdfUnavailable as e:
        log.error("SLP summary PDF unavailable: %s", e)
        raise Problem(
            503,
            "pdf_unavailable",
            "the PDF engine is not available on the server",
            headers={"Cache-Control": "no-store"},
        ) from e
    filename = f"slp-summary-{rng.start.isoformat()}-to-{rng.end.isoformat()}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, no-store",
        },
    )
