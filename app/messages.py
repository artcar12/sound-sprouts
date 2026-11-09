"""Text the server sends that a parent can see, as a stable code plus parameters (SPEC 3.1).

The frontend renders each code from the dictionary key `server.<code>` in the active term set
(plain or clinical), so server text follows the terms toggle like the rest of the UI. The
English `text` stays next to the code for logs, tests and old clients: HTTP errors keep it as
`detail`, skip reasons as `reason`, unmapped items as `reason`, recording needs as `message`.

Parameters are ids and numbers, never display names, so the frontend can name them in either
term set: `approach`/`approaches` (approach ids), `process_id`, `phoneme_id`, `sounds` (phoneme
ids), `level`/`levels`/`*_level` (level ids), `kind` (target kind), `activity` (activity id),
`status` (goal status), `target` (an object with kind, process_id, phoneme_id, position,
in_cluster), `source` (the parent's own words); anything else is shown as sent.

CODES is the whole set. `make types` writes it to web/src/api/serverCodes.ts, and tests fail if
that file is stale, if a code has no key in both term sets, or if parent-facing code raises a
bare HTTPException instead of a Problem (TASK-34.4).
"""

from collections.abc import Sequence
from typing import Any

from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

# code -> its parameters (for readers; the dictionary holds the wording).
CODES: dict[str, str] = {
    # Requests, sign-in, access
    "invalid_request": "fields: the request fields that failed validation",
    "not_found": "",
    "not_signed_in": "",
    "csrf_missing": "header",
    "bad_login": "",
    "reauth_failed": "",
    "owner_only": "",
    # Uploads
    "file_too_large": "mb",
    "file_empty": "",
    "expected_audio": "",
    "expected_image": "",
    "unknown_word": "word",
    "no_uploaded_picture": "",
    "recording_disabled": "",
    "bad_model_id": "",
    # Children and approaches
    "dob_future": "",
    "unknown_approach": "approach",
    "household_required": "",
    "approach_change_confirm": "count, approach",
    "approach_gone": "approach",
    # Targets and levels
    "kind_not_in_approach": "approach, kind, approaches (that do take it)",
    "reactivate_kind": "approach, kind",
    "level_not_in_approach": "approach, level, levels (the ones it runs)",
    "needs_recording": "target, level, sounds",
    "sound_level_no_sound": "target, level, sounds (always empty)",
    # Goals
    "invalid_target": "message (a validation message, English)",
    "unknown_process": "process_id",
    "unknown_phoneme": "phoneme_id",
    "vowel_target": "phoneme_id",
    "target_needs_word": "",
    "word_no_picture": "word",
    "unknown_pair_set": "pair_set, word",
    "goal_replaced_status": "status",
    "only_draft_replaced": "",
    "goal_not_draft": "status",
    "draft_no_targets": "",
    "llm_not_configured": "",
    "llm_unavailable": "cause (the provider error's class name)",
    "llm_invalid_reply": "retries",
    # Sessions and attempts
    "nothing_to_practice": "",
    "invalid_attempts": "",
    "invalid_attempt_recording": "",
    "session_ended": "",
    "attempt_conflict": "",
    # Planner skip reasons (SPEC 10, Targets that can't run); needs_recording above too
    "activity_not_built": "activity",
    "activity_unknown": "activity",
    "approach_skips_kind": "approach, kind",
    "activity_level": "level",
    "no_picturable_words": "",
    "no_pair_pictures": "",
    "no_active_targets": "",
    "attempt_goal_used": "goal",
    # Goal import: unmapped items and notes on what the app changed (SPEC 8, 16)
    "llm_reason": "reason (the LLM's own words)",
    "unmapped_kind": "target, kind, approach, approaches",
    "note_merged": "target, source, level, kept_level",
    "note_level_moved": "target, source, level, to_level, levels",
    # Confusion log analysis (SPEC 12, TASK-10)
    "confusion_no_entries": "",
    "confusion_no_analysis": "",
    "analysis_llm_not_configured": "",
    "analysis_llm_unavailable": "cause (the provider error's class name)",
    "analysis_llm_invalid_reply": "retries",
    "mention_to_slp": "words (how many meant words came out differently)",
    "confusion_no_target": "process_id, approach",
    "not_in_analysis": "process_id",
    # Suggestions (SPEC 11, TASK-13)
    "suggestion_resolved": "status (approved, dismissed or stale)",
    "suggestion_stale": "",
    # Household words (SPEC 5.4, TASK-15)
    "household_word_duplicate": "word (the id of the bank word with that spelling)",
    "household_word_spelling": "",
    "household_word_needs_sounds": "",
    "household_word_in_use": "targets (active ones listing it), drafts (draft goals listing it)",
    "bad_picture_key": "",
    "transcription_empty": "",
    "transcription_unknown_phoneme": "phoneme_id",
    "transcription_syllable_vowel": "syllable (1-based)",
    # Intelligibility probes and rater links (SPEC 13, TASK-16)
    "probe_too_few_words": "available (words that can be pictured), needed",
    "probe_items_naming": "",
    "probe_items_empty": "",
    "probe_items_too_many": "max",
    "probe_items_private": "words (the typed words or runs of words the redactor changes)",
    "probe_rated": "",
    "probe_link_live": "",
    "probe_not_ready": "missing (recording, items)",
    "rating_items_mismatch": "expected (how many items the probe has)",
    "rating_limit": "max",
    # Goal source 4 (SPEC 8)
    "intelligibility_no_ratings": "",
    "intelligibility_llm_not_configured": "",
    "intelligibility_llm_unavailable": "cause (the provider error's class name)",
    "intelligibility_llm_invalid_reply": "retries",
    "intelligibility_reason": "target, reason (the LLM's own words)",
    # Progress views (SPEC 14, TASK-17)
    "progress_range_invalid": "max_days",
    "unknown_timezone": "tz (the zone name sent)",
    "pdf_unavailable": "",
    # Auto-assist scoring (SPEC 15, TASK-20)
    "agreement_range_invalid": "",
}

Params = dict[str, Any]


class Said(BaseModel):
    """One piece of server text: its code and parameters, and the English for logs."""

    model_config = ConfigDict(frozen=True)

    code: str | None = None  # None only for text stored before codes existed (old goal notes)
    params: Params = Field(default_factory=dict)
    text: str


def say(code: str, text: str, **params: Any) -> Said:
    if code not in CODES:
        raise ValueError(f"unknown server text code {code!r}: add it to app.messages.CODES")
    return Said(code=code, params=params, text=text)


def target_param(
    kind: str,
    process_id: str | None,
    phoneme_id: str | None,
    position: str | None = None,
    in_cluster: bool | None = None,
) -> Params:
    """The `target` parameter: what the frontend needs to name a target in either term set."""
    return {
        "kind": kind,
        "process_id": process_id,
        "phoneme_id": phoneme_id,
        "position": position,
        "in_cluster": in_cluster,
    }


class Problem(HTTPException):
    """An HTTP error a parent may see: answers `{detail, code, params}` (SPEC 3.1).

    `detail` is the English text unless given (the 409 with skip reasons keeps its object).
    """

    def __init__(
        self,
        status_code: int,
        code: str,
        text: str,
        *,
        detail: Any = None,
        headers: dict[str, str] | None = None,
        **params: Any,
    ) -> None:
        self.said = say(code, text, **params)
        super().__init__(status_code, text if detail is None else detail, headers)

    @classmethod
    def of(cls, status_code: int, said: Said) -> "Problem":
        assert said.code is not None
        return cls(status_code, said.code, said.text, **said.params)


def problem_body(detail: Any, code: str, params: Params) -> dict[str, Any]:
    return {"detail": detail, "code": code, "params": params}


async def problem_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, Problem)
    return JSONResponse(
        problem_body(exc.detail, exc.said.code or "", exc.said.params),
        status_code=exc.status_code,
        headers=exc.headers,
    )


def _field(loc: Sequence[Any]) -> str:
    return ".".join(str(p) for p in loc if p not in ("body", "query", "path"))


async def validation_handler(request: Request, exc: Exception) -> JSONResponse:
    """FastAPI's 422 body (`detail` is the list of errors) plus code `invalid_request`."""
    assert isinstance(exc, RequestValidationError)
    errors = exc.errors()
    fields = list(dict.fromkeys(f for e in errors if (f := _field(e.get("loc", ())))))
    return JSONResponse(
        problem_body(jsonable_encoder(errors), "invalid_request", {"fields": fields}),
        status_code=422,
    )
