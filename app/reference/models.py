"""Pydantic models for the reference data in content/ (SPEC.md section 5).

Models are frozen and reject unknown fields. Lists from the spec are tuples here so a loaded
Reference can't be mutated; they validate from YAML lists and serialize as JSON arrays.
"""

from datetime import date as Date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Place = Literal[
    "bilabial",
    "labiodental",
    "dental",
    "alveolar",
    "postalveolar",
    "palatal",
    "labiovelar",
    "velar",
    "glottal",
]
Manner = Literal["stop", "fricative", "affricate", "nasal", "liquid", "glide"]
Position = Literal["initial", "medial", "final"]
TargetKind = Literal["pattern", "sound", "sound_position"]
Level = Literal["isolation", "syllable", "word", "phrase", "sentence"]
ReviewStatus = Literal["unreviewed", "reviewed", "changed"]

PLACES: frozenset[str] = frozenset(Place.__args__)
MANNERS: frozenset[str] = frozenset(Manner.__args__)

PositiveInt = Annotated[int, Field(gt=0)]
NonEmptyStr = Annotated[str, Field(min_length=1)]


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", populate_by_name=True)


class Review(_Frozen):
    status: ReviewStatus
    reviewer: str | None = None  # a role, never a personal name (e.g. "child's SLP")
    date: Date | None = None
    note: str | None = None


class Phoneme(_Frozen):
    id: NonEmptyStr
    ipa: NonEmptyStr
    # The everyday name parents see by default ("k", "th as in thin"), SPEC 5.1. Required for a
    # consonant; a vowel may leave it out and shows as /ipa/ (see `display_plain_name`).
    plain_name: NonEmptyStr | None = None
    kind: Literal["consonant", "vowel"]
    place: Place | None
    manner: Manner | None
    voiced: bool
    shriberg: Literal["early", "middle", "late"] | None
    mastery_age_months: PositiveInt | None
    source: NonEmptyStr
    review: Review

    @model_validator(mode="after")
    def _kind_fields(self) -> "Phoneme":
        if self.kind == "consonant":
            if self.place is None or self.manner is None:
                raise ValueError("a consonant needs place and manner")
            if self.plain_name is None:
                raise ValueError("a consonant needs plain_name (the everyday name parents see)")
            if self.mastery_age_months is None and not self.review.note:
                raise ValueError(
                    "mastery_age_months is null: say why in review.note (never invent an age)"
                )
        else:
            if self.place or self.manner or self.shriberg or self.mastery_age_months:
                raise ValueError(
                    "a vowel carries no place, manner, shriberg group or mastery age "
                    "(SPEC 5.1: vowels have no norms)"
                )
        return self

    @property
    def display_name(self) -> str:
        """The clinical name: the IPA symbol between slashes."""
        return f"/{self.ipa}/"

    @property
    def display_plain_name(self) -> str:
        return self.plain_name or self.display_name


class Example(_Frozen):
    target: NonEmptyStr
    produced: NonEmptyStr


class Substitution(_Frozen):
    from_: NonEmptyStr = Field(alias="from")  # phoneme id, or a place/manner class like "velar"
    to: str | None  # phoneme id; None = deletion
    positions: tuple[Position, ...] | None = None  # None = any position
    # True: clusters only (cluster reduction). False: singletons only. None (absent): either.
    # SPEC 1.4 / 1.6.
    in_cluster: bool | None = None


class Process(_Frozen):
    id: NonEmptyStr
    name: NonEmptyStr  # clinical name
    # Everyday name and description parents see by default (SPEC 5, terms setting). The plain
    # description is optional and falls back to `description`.
    plain_name: NonEmptyStr
    # What a parent would hear, with one example ("Says t for k or d for g (tat for cat)"):
    # the label on the "What did you hear?" panel in plain mode (SPEC 5.2, TASK-34.3).
    plain_heard: NonEmptyStr
    description: NonEmptyStr
    plain_description: NonEmptyStr | None = None
    examples: tuple[Example, ...] = Field(min_length=1)
    # None = no sourced age (e.g. an atypical process); review.note must say why (SPEC 1.5).
    # The engine treats a null age as no age-norm flag.
    elimination_age_months: PositiveInt | None
    substitutions: tuple[Substitution, ...]
    source: NonEmptyStr
    review: Review

    @model_validator(mode="after")
    def _null_age_needs_note(self) -> "Process":
        if self.elimination_age_months is None and not self.review.note:
            raise ValueError(
                "elimination_age_months is null: say why in review.note (never invent an age)"
            )
        return self


class SchedulerRef(_Frozen):
    id: NonEmptyStr
    config: dict[str, Any] = Field(default_factory=dict)  # validated by the scheduler's Config


class Approach(_Frozen):
    id: NonEmptyStr
    name: NonEmptyStr  # clinical name
    # Everyday name and description parents see by default (SPEC 5, terms setting). The plain
    # description is optional and falls back to `description`.
    plain_name: NonEmptyStr
    description: NonEmptyStr
    plain_description: NonEmptyStr | None = None
    activities: tuple[NonEmptyStr, ...] = Field(min_length=1)
    session_template: tuple[NonEmptyStr, ...] = Field(min_length=1)
    target_kinds: tuple[TargetKind, ...] = Field(min_length=1)
    scheduler: SchedulerRef
    source: NonEmptyStr
    review: Review


Syllable = Annotated[tuple[NonEmptyStr, ...], Field(min_length=1)]


class Word(_Frozen):
    id: NonEmptyStr
    word: NonEmptyStr
    ipa: tuple[Syllable, ...] = Field(min_length=1)  # syllables of phoneme ids
    picture_key: NonEmptyStr
    audio_key: str | None = None
    min_age_months: PositiveInt | None = None
    categories: tuple[NonEmptyStr, ...] = ()
    source: Literal["seed", "household"]

    @property
    def phonemes(self) -> tuple[str, ...]:
        return tuple(p for syllable in self.ipa for p in syllable)


class Contrast(_Frozen):
    from_: NonEmptyStr = Field(alias="from")
    to: str | None  # None = deletion pair


class PairSet(_Frozen):
    id: NonEmptyStr
    word_a: NonEmptyStr
    word_b: NonEmptyStr
    contrast: Contrast
    position: Position
    in_cluster: bool = False
    process_id: str | None
    source: Literal["derived", "manual"]


CARRIER_BLANK = "___"


class Carrier(_Frozen):
    """A phrase or sentence template (SPEC 5.4) with the target word at the blank.

    `ipa` transcribes the carrier's own words (the blank excluded), one list of phoneme ids per
    word, so the engine can skip carriers containing sounds that compete with the target.
    """

    id: NonEmptyStr
    level: Literal["phrase", "sentence"]
    template: NonEmptyStr
    ipa: tuple[Syllable, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _one_blank(self) -> "Carrier":
        if self.template.count(CARRIER_BLANK) != 1:
            raise ValueError(f"template must contain exactly one {CARRIER_BLANK!r}")
        return self

    @property
    def phonemes(self) -> frozenset[str]:
        return frozenset(p for word in self.ipa for p in word)


IntRange = tuple[PositiveInt, PositiveInt]


class AgeDefaultBand(_Frozen):
    """One age band of child setting defaults (SPEC 5.6). A product setting: no review block."""

    max_age_months: PositiveInt | None  # None = this age and up (the last band)
    session_minutes: IntRange
    attempt_goal: IntRange
    show_text: bool | Literal["optional"]
    reward_every: PositiveInt
    visual_complexity: Literal["simple", "game"]
    listening_items: PositiveInt  # words per listening slot (SPEC 9.3)

    @model_validator(mode="after")
    def _ranges_ordered(self) -> "AgeDefaultBand":
        for name in ("session_minutes", "attempt_goal"):
            low, high = getattr(self, name)
            if low > high:
                raise ValueError(f"{name} must be [low, high]")
        return self


class AnalysisConfig(_Frozen):
    """Confusion log analysis settings (SPEC 12), from `content/analysis.yaml`. A product
    setting, not clinical data: no source or review block. The file is optional; a missing
    file or key takes the default here."""

    # The inconsistency check: a meant word logged with at least this many different heard
    # forms (both normalised) adds the mention_to_slp suggestion.
    inconsistency_min_heard_forms: Annotated[int, Field(ge=2)] = 3
