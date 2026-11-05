"""Response models shared by several routers."""

from pydantic import BaseModel

from app.engine.inputs import TargetStatus
from app.models import Target
from app.models import TargetWord as TargetWordRow
from app.models.types import WordRole
from app.reference import Reference
from app.reference.models import Approach, Level, Position, ReviewStatus, TargetKind


class ReviewRef(BaseModel):
    """A reference entry and its SLP review status, so the UI can label unreviewed entries."""

    id: str
    name: str
    review_status: ReviewStatus


class TargetWordOut(BaseModel):
    word_id: str
    role: WordRole
    pair_set_id: str | None = None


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


def approach_ref(approach: Approach) -> ReviewRef:
    return ReviewRef(id=approach.id, name=approach.name, review_status=approach.review.status)


def process_ref(ref: Reference, process_id: str | None) -> ReviewRef | None:
    p = ref.processes.get(process_id) if process_id else None
    if p is None:
        return None
    return ReviewRef(id=p.id, name=p.name, review_status=p.review.status)


def phoneme_ref(ref: Reference, phoneme_id: str | None) -> ReviewRef | None:
    p = ref.phonemes.get(phoneme_id) if phoneme_id else None
    if p is None:
        return None
    return ReviewRef(id=p.id, name=f"/{p.ipa}/", review_status=p.review.status)


def target_out(ref: Reference, t: Target, words: list[TargetWordRow]) -> TargetOut:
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
    )
