"""Engine input shapes. TASK-4 maps database rows onto these; the engine never touches the DB.

- `ChildProfile` from CHILD (age computed from dob with `age_in_months`, never stored).
- `ChildSettings` from CHILD.settings (copied from an age band at creation, SPEC 5.6/7).
- `TargetSpec` from TARGET plus its TARGET_WORD rows.
- `RecentAttempt` from ATTEMPT.
- `RecordedModel` from WORD_RECORDING.
"""

from collections.abc import Mapping
from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.reference.models import AgeDefaultBand, IntRange, Level, Position, TargetKind

TargetStatus = Literal["active", "mastered", "archived"]
# TARGET_WORD.role: a word to practice, or the other word of a minimal pair.
WordRole = Literal["target", "contrast"]
AttemptResult = Literal["correct", "close", "not_yet"]


class _Input(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


def age_in_months(dob: date, on: date) -> int:
    """Whole months from `dob` to `on` (a child is 48 months old from their 4th birthday)."""
    months = (on.year - dob.year) * 12 + (on.month - dob.month)
    if on.day < dob.day:
        months -= 1
    return max(months, 0)


class ChildSettings(_Input):
    """A child's practice settings (SPEC 5.6). Ranges as in age_defaults.yaml."""

    session_minutes: IntRange
    attempt_goal: IntRange
    show_text: bool | Literal["optional"]
    reward_every: int = Field(gt=0)
    visual_complexity: Literal["simple", "game"]
    # Words per listening slot in a session (SPEC 9.3). Settings stored before TASK-11 have no
    # key: an age_default child gets its band's value on read (refresh_age_defaults); a custom
    # child's reads as the 4-to-5 band's value.
    listening_items: int = Field(default=8, gt=0)

    @classmethod
    def from_band(cls, band: AgeDefaultBand) -> "ChildSettings":
        return cls.model_validate(band.model_dump(exclude={"max_age_months"}))

    @classmethod
    def from_stored(cls, data: Mapping[str, Any]) -> "ChildSettings":
        """`Child.settings` as stored. Keys this release doesn't know (written by a later one)
        are left out rather than refused, so rolling back a release never fails on rows it
        rewrote (TASK-40). Request bodies stay strict (extra keys are a 422)."""
        return cls.model_validate({k: v for k, v in data.items() if k in cls.model_fields})


def band_for_age(bands: tuple[AgeDefaultBand, ...], age_months: int) -> AgeDefaultBand:
    """The age_defaults band a child of this age falls in (the last band is open-ended)."""
    for band in bands:
        if band.max_age_months is None or age_months <= band.max_age_months:
            return band
    return bands[-1]


class ChildProfile(_Input):
    """What the engine needs about a child. No name or DOB: the age is enough."""

    age_months: int = Field(ge=0)
    interests: tuple[str, ...] = ()  # matched against word categories, case-insensitive
    approach_id: str
    settings: ChildSettings


class TargetWord(_Input):
    word_id: str  # seed word id, or "hw:<id>" for a household word
    role: WordRole = "target"
    pair_set_id: str | None = None


class TargetSpec(_Input):
    """A target as stored (TARGET + TARGET_WORD rows)."""

    id: str
    kind: TargetKind
    process_id: str | None = None
    phoneme_id: str | None = None
    position: Position | None = None
    # True: clusters only; False: singletons only; None: either. TASK-4 should make
    # TARGET.in_cluster nullable to hold None.
    in_cluster: bool | None = None
    level: Level = "word"
    status: TargetStatus = "active"
    words: tuple[TargetWord, ...] = ()

    @property
    def word_ids(self) -> tuple[str, ...]:
        return tuple(w.word_id for w in self.words if w.role == "target")

    @property
    def pair_set_ids(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys(w.pair_set_id for w in self.words if w.pair_set_id))


class RecentAttempt(_Input):
    """One logged attempt, newest first in the lists the engine receives."""

    target_id: str | None = None
    word_id: str
    activity_id: str
    level: Level | None = None
    result: AttemptResult | None = None
    session_id: int | None = None  # schedulers: which session it was in (SPEC 11)


class RecordedModel(_Input):
    """A parent's recorded model (WORD_RECORDING).

    Word-level models have `word_id` set. Isolation and syllable models (SPEC 9.2) model a
    sound rather than a word: `level` is isolation or syllable, `phoneme_id` the sound, and
    `label` what is said ("sss", "see"). TASK-4 stores those with a `word_id` of
    `model:<level>:<phoneme_id>:<label>`.
    """

    recording_key: str
    level: Level = "word"
    word_id: str | None = None
    phoneme_id: str | None = None
    label: str | None = None

    @property
    def model_id(self) -> str:
        """The id attempts on this model are logged under (ATTEMPT.word_id)."""
        if self.word_id:
            return self.word_id
        return f"model:{self.level}:{self.phoneme_id}:{self.label or ''}"
