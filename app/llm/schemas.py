"""LLM output schemas built at runtime from the loaded reference ids (SPEC 8 rules).

The LLM can only name ids the reference data has: `phoneme_id` is a `Literal` of the consonant
ids, `process_id` of the process ids, `suggested_approach_id` of the approach ids, and positions
and levels come from the reference models. A reply naming anything else fails validation and
instructor retries with the errors (at most twice). Anything the LLM can't map goes into
`unmapped` with the original wording, never dropped.

The schemas are cached per `Reference` object; reference data is loaded once at startup.
"""

from collections.abc import Callable
from typing import Any, ClassVar, Literal, Protocol

from pydantic import BaseModel, Field, create_model, model_validator

from app.engine.goals import GoalPick
from app.reference import Reference
from app.reference.models import Level, Position, TargetKind


def _per_reference(build: Callable[[Reference], type[BaseModel]]) -> Callable[..., Any]:
    """Cache a schema per loaded `Reference` (it holds dicts, so it can't be a cache key)."""
    built: dict[int, tuple[Reference, type[BaseModel]]] = {}

    def get(ref: Reference) -> type[BaseModel]:
        hit = built.get(id(ref))
        if hit is None or hit[0] is not ref:
            hit = built[id(ref)] = (ref, build(ref))
        return hit[1]

    return get


def _literal(values: tuple[str, ...]) -> Any:
    if not values:  # pragma: no cover - the reference checks guarantee non-empty sets
        raise ValueError("a reference id set is empty")
    return Literal[values]  # type: ignore[valid-type]


class UnmappedItem(BaseModel):
    """Part of the input the LLM couldn't map onto reference ids, shown to the parent."""

    text: str = Field(min_length=1, description="The original wording, copied from the input.")
    reason: str | None = Field(default=None, description="Why it could not be mapped.")


class ProposedTargetBase(BaseModel):
    """Fields and rules shared by every runtime target schema; ids are narrowed per reference."""

    kind: TargetKind
    position: Position | None = None
    in_cluster: bool | None = None
    level: Level = "word"
    source_text: str = Field(
        default="", description="The words of the goal this target comes from."
    )
    suggested_words: list[str] = Field(
        default_factory=list,
        max_length=20,
        description="Simple, picturable words a young child knows that practise this target.",
    )

    @model_validator(mode="after")
    def _fields_for_kind(self) -> "ProposedTargetBase":
        # The same rules as a pick from the lists, so instructor retries on a bad combination.
        self.pick()
        return self

    def pick(self) -> GoalPick:
        data = self.model_dump(include={"kind", "position", "in_cluster", "level"})
        return GoalPick(
            **data,
            process_id=getattr(self, "process_id", None),
            phoneme_id=getattr(self, "phoneme_id", None),
        )


class GoalProposalShape(Protocol):
    targets: list[ProposedTargetBase]
    unmapped: list[UnmappedItem]
    suggested_approach_id: str | None


@_per_reference
def goal_proposal_model(ref: Reference) -> type[BaseModel]:
    """The goals-task reply schema for this reference data."""
    consonants = tuple(p.id for p in ref.phonemes.values() if p.kind == "consonant")
    target = create_model(
        "ProposedTarget",
        __base__=ProposedTargetBase,
        process_id=(
            _literal(tuple(ref.processes)) | None,
            Field(default=None, description="pattern targets only"),
        ),
        phoneme_id=(
            _literal(consonants) | None,
            Field(default=None, description="sound and sound_position targets only"),
        ),
    )
    return create_model(
        "GoalProposal",
        # Both required, even when empty, so a reply that skips the input fails and is retried.
        targets=(list[target], ...),  # type: ignore[valid-type]
        unmapped=(list[UnmappedItem], ...),
        suggested_approach_id=(_literal(tuple(ref.approaches)) | None, None),
    )


@_per_reference
def confusion_labels_model(ref: Reference) -> type[BaseModel]:
    """The analysis-task reply schema: per confusion entry, substitutions and process ids
    (SPEC 12 step 2). TASK-10 builds counting and ranking on top of it."""
    phonemes = _literal(tuple(ref.phonemes))
    substitution = create_model(
        "Substitution",
        from_phoneme=(phonemes, ...),
        to_phoneme=(phonemes | None, Field(default=None, description="null for a deletion")),
    )
    label = create_model(
        "EntryLabel",
        entry=(int, Field(ge=0, description="The entry's index in the input list.")),
        substitutions=(list[substitution], Field(default_factory=list)),  # type: ignore[valid-type]
        process_ids=(list[_literal(tuple(ref.processes))], Field(default_factory=list)),  # type: ignore[misc]
        unmapped=(
            str | None,
            Field(default=None, description="What could not be labelled, in plain words."),
        ),
    )
    return create_model("ConfusionLabels", entries=(list[label], ...))  # type: ignore[valid-type]


class TranscriptionReplyBase(BaseModel):
    """Shared rule of the transcription reply: one vowel per syllable, as the word bank's
    syllabification has it (SPEC 5.4). `vowels` is set per reference on the built class."""

    vowels: ClassVar[frozenset[str]] = frozenset()
    syllables: list[list[str]]

    @model_validator(mode="after")
    def _one_vowel_per_syllable(self) -> "TranscriptionReplyBase":
        for i, syllable in enumerate(self.syllables, 1):
            if sum(p in self.vowels for p in syllable) != 1:
                raise ValueError(f"syllable {i} must hold exactly one vowel id")
        return self


@_per_reference
def transcription_model(ref: Reference) -> type[BaseModel]:
    """The transcription-task reply schema (SPEC 5.4, 16): syllables of reference phoneme ids."""
    phonemes = _literal(tuple(ref.phonemes))
    model = create_model(
        "Transcription",
        __base__=TranscriptionReplyBase,
        syllables=(
            list[list[phonemes]],  # type: ignore[valid-type]
            Field(
                min_length=1,
                max_length=10,
                description="The word's syllables in order, each a list of phoneme ids.",
            ),
        ),
    )
    model.vowels = frozenset(p.id for p in ref.phonemes.values() if p.kind == "vowel")
    return model


@_per_reference
def intelligibility_proposal_model(ref: Reference) -> type[BaseModel]:
    """The intelligibility-task reply schema (SPEC 8 source 4): the goals reply's targets, each
    with the reason the LLM gives for it (which words it would make clearer)."""
    goal = goal_proposal_model(ref)
    base = goal.model_fields["targets"].annotation.__args__[0]  # type: ignore[union-attr]
    target = create_model(
        "IntelligibilityTarget",
        __base__=base,
        reason=(
            str,
            Field(
                min_length=1,
                max_length=300,
                description="Which of the listed words this target would make clearer, and why.",
            ),
        ),
    )
    return create_model(
        "IntelligibilityProposal",
        targets=(list[target], Field(max_length=5)),  # type: ignore[valid-type]
        unmapped=(list[UnmappedItem], ...),
        suggested_approach_id=(_literal(tuple(ref.approaches)) | None, None),
    )
