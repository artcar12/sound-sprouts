"""Response models shared by several routers."""

from collections.abc import Sequence
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.children import missing_recording_levels, target_spec
from app.engine.activities.say_it import missing_model_reason, model_sounds
from app.engine.inputs import RecordedModel, TargetSpec, TargetStatus
from app.engine.schedulers import TargetProgress
from app.models import Target
from app.models import TargetWord as TargetWordRow
from app.models.types import SuggestionKind, SuggestionStatus, WordRole
from app.reference import Reference
from app.reference.models import Approach, Level, Position, ReviewStatus, TargetKind


class ReviewRef(BaseModel):
    """A reference entry and its SLP review status, so the UI can label unreviewed entries."""

    id: str
    name: str  # clinical name
    plain_name: str  # everyday name; the UI picks one by the household's terms setting
    review_status: ReviewStatus


class TargetWordOut(BaseModel):
    word_id: str
    role: WordRole
    pair_set_id: str | None = None


class RecordingNeed(BaseModel):
    """A level the child's approach runs that this target can't until the parent records a
    model of one of `sounds` at that level (SPEC 9.2, TASK-30). The UI links to the recording
    place with the first sound and the level preselected. A target with no sound to record (a
    pattern with no `from` sounds) has `sounds` empty and code `sound_level_no_sound`: no
    recording helps, the parent is told to use the word level and gets no link (TASK-42)."""

    level: Level
    sounds: list[ReviewRef]  # a model of any one of these is enough; empty: none can help
    message: str  # what to record and where (English, for logs and old clients)
    # `needs_recording` or `sound_level_no_sound`: the dictionary renders it with `params`
    code: str
    params: dict[str, Any]


class TargetOut(BaseModel):
    id: int
    child_id: int
    goal_id: int | None
    kind: TargetKind
    process: ReviewRef | None
    phoneme: ReviewRef | None
    position: Position | None
    in_cluster: bool | None
    level: Level
    status: TargetStatus
    words: list[TargetWordOut]
    # Levels that need a recorded sound model first; one at `level` means practice skips it.
    recording_needs: list[RecordingNeed]
    # Where an active target stands with its scheduler (SPEC 11): accuracy-based approaches give
    # `needs_more` ("needs N more tries" until the window fills) and `accuracy`; Cycles gives
    # `in_turn` and `cycle`. Null when not worked out (a target that isn't active, or a route
    # that doesn't compute it).
    progress: TargetProgress | None = None


def approach_ref(approach: Approach) -> ReviewRef:
    return ReviewRef(
        id=approach.id,
        name=approach.name,
        plain_name=approach.plain_name,
        review_status=approach.review.status,
    )


def process_ref(ref: Reference, process_id: str | None) -> ReviewRef | None:
    p = ref.processes.get(process_id) if process_id else None
    if p is None:
        return None
    return ReviewRef(id=p.id, name=p.name, plain_name=p.plain_name, review_status=p.review.status)


def phoneme_ref(ref: Reference, phoneme_id: str | None) -> ReviewRef | None:
    p = ref.phonemes.get(phoneme_id) if phoneme_id else None
    if p is None:
        return None
    return ReviewRef(
        id=p.id,
        name=p.display_name,
        plain_name=p.display_plain_name,
        review_status=p.review.status,
    )


def recording_needs(
    ref: Reference, approach: Approach | None, target: TargetSpec, models: Sequence[RecordedModel]
) -> list[RecordingNeed]:
    if approach is None:
        return []
    sounds = [r for p in model_sounds(ref, target) if (r := phoneme_ref(ref, p))]
    needs = []
    for lv in missing_recording_levels(ref, approach, target, models):
        said = missing_model_reason(ref, target, lv)
        assert said.code is not None
        needs.append(
            RecordingNeed(
                level=lv, sounds=sounds, message=said.text, code=said.code, params=said.params
            )
        )
    return needs


def target_out(
    ref: Reference,
    t: Target,
    words: list[TargetWordRow],
    *,
    approach: Approach | None,
    models: Sequence[RecordedModel],
    progress: TargetProgress | None = None,
) -> TargetOut:
    assert t.id is not None
    return TargetOut(
        id=t.id,
        child_id=t.child_id,
        goal_id=t.goal_id,
        kind=t.kind,
        process=process_ref(ref, t.process_id),
        phoneme=phoneme_ref(ref, t.phoneme_id),
        position=t.position,
        in_cluster=t.in_cluster,
        level=t.level,
        status=t.status,
        words=[
            TargetWordOut(word_id=w.word_id, role=w.role, pair_set_id=w.pair_set_id) for w in words
        ],
        recording_needs=recording_needs(ref, approach, target_spec(t, words), models),
        progress=progress,
    )


class SuggestionOut(BaseModel):
    """A suggestion for the parent (SPEC 6, 11, 12): raised by the scheduler when a session ends,
    or by a confusion analysis run (`mention_to_slp`, no target). Never applied by itself.

    `detail` always has `from_level` and `to_level` (null when none: `to_level` is null with
    `to_status: "mastered"` for a move to mastered; both are null for `mention_to_slp`).
    Scheduler suggestions add `accuracy` and `attempts` (what it was judged on), `cycle` for
    "looks resolved", and `session_id` (the session whose end raised it); `mention_to_slp` adds
    `analysis_id`, `code`, `params`, `text` and `words`. `status` leaves `open` when the parent
    approves or dismisses it, or `stale` when the target changed since (`resolved_at` set)."""

    id: int
    kind: SuggestionKind
    target_id: int | None
    detail: dict[str, Any]
    status: SuggestionStatus
    created_at: datetime
    resolved_at: datetime | None = None
