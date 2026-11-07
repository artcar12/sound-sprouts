"""Reference data for the parent UI, with each entry's review status (AC7, SPEC 5)."""

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import ReferenceDep, UserDep
from app.engine.activities import activities
from app.engine.phonology import target_sounds
from app.reference.models import AgeDefaultBand, Approach, Carrier, Level, Phoneme, Process

router = APIRouter(prefix="/reference", tags=["reference"])


class ActivityInfo(BaseModel):
    id: str
    levels: list[Level]
    scored: bool


class ReferenceOut(BaseModel):
    """Phonemes, processes and approaches each carry `review` (status, reviewer role, note)."""

    phonemes: dict[str, Phoneme]
    processes: dict[str, Process]
    approaches: dict[str, Approach]
    carriers: dict[str, Carrier]
    age_defaults: list[AgeDefaultBand]
    activities: dict[str, ActivityInfo]
    # The sounds each process acts on (its substitutions' `from`, classes expanded): a pattern
    # target's isolation or syllable level needs a recorded model of one of them (SPEC 9.2).
    process_sounds: dict[str, list[str]]


LEVEL_ORDER: tuple[Level, ...] = ("isolation", "syllable", "word", "phrase", "sentence")


@router.get("", operation_id="getReference")
def get_reference(ref: ReferenceDep, _user: UserDep) -> ReferenceOut:
    return ReferenceOut(
        phonemes=dict(ref.phonemes),
        processes=dict(ref.processes),
        approaches=dict(ref.approaches),
        carriers=dict(ref.carriers),
        age_defaults=list(ref.age_defaults),
        activities={
            a.id: ActivityInfo(
                id=a.id, levels=[lv for lv in LEVEL_ORDER if lv in a.levels], scored=a.scored
            )
            for a in activities().values()
        },
        process_sounds={
            pid: [p for p in ref.phonemes if p in target_sounds(ref, pid, None)]
            for pid in ref.processes
        },
    )
