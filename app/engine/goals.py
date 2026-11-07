"""Goals to draft targets, and age-norm flags (SPEC.md section 8).

Pick-from-lists path: the parent picks a process, a sound, or a sound + position; the engine
builds draft targets with word lists (and pair sets) from the word bank, with no LLM. TASK-5
validates LLM proposals against the same `GoalPick` shape and runs them through `draft_target`.

Age-norm flags are computed on every call from the child's age in months and never stored.
"""

from collections.abc import Iterable
from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator

from app.engine.inputs import TargetWord
from app.engine.phonology import has_sound, process_applies
from app.engine.selection import interest_rank
from app.engine.wordbank import WordBank
from app.messages import Said, say
from app.reference import Reference
from app.reference.models import (
    Level,
    PairSet,
    Phoneme,
    Position,
    Process,
    ReviewStatus,
    TargetKind,
    Word,
)

# Vowels whose syllables count as weak for weak syllable deletion (unstressed AH0, ER0).
WEAK_VOWELS = frozenset({"ax", "axr"})


class GoalError(ValueError):
    """A goal pick that doesn't fit the reference data; `said` is its parent-facing text."""

    def __init__(self, said: Said) -> None:
        super().__init__(said.text)
        self.said = said


# --- Age-norm flags --------------------------------------------------------------------------


class AgeNormFlag(BaseModel):
    model_config = ConfigDict(frozen=True)

    kind: Literal["typical_for_age", "beyond_typical"]
    norm: Literal["mastery", "elimination"]
    source_id: str  # phoneme or process id
    norm_age_months: int
    child_age_months: int
    review_status: ReviewStatus  # so unreviewed norms can be labeled in the UI
    review_note: str | None = None


def _flag(
    norm: Literal["mastery", "elimination"],
    source_id: str,
    norm_age: int | None,
    age_months: int,
    review_status: ReviewStatus,
    review_note: str | None,
) -> AgeNormFlag | None:
    if norm_age is None:
        return None  # no sourced age, no flag (SPEC 8)
    return AgeNormFlag(
        kind="beyond_typical" if age_months >= norm_age else "typical_for_age",
        norm=norm,
        source_id=source_id,
        norm_age_months=norm_age,
        child_age_months=age_months,
        review_status=review_status,
        review_note=review_note,
    )


def phoneme_flag(phoneme: Phoneme, age_months: int) -> AgeNormFlag | None:
    """`beyond_typical` at or past the mastery age, `typical_for_age` before it."""
    return _flag(
        "mastery",
        phoneme.id,
        phoneme.mastery_age_months,
        age_months,
        phoneme.review.status,
        phoneme.review.note,
    )


def process_flag(process: Process, age_months: int) -> AgeNormFlag | None:
    """`beyond_typical` at or past the elimination age, `typical_for_age` before it."""
    return _flag(
        "elimination",
        process.id,
        process.elimination_age_months,
        age_months,
        process.review.status,
        process.review.note,
    )


# --- Picks and draft targets -----------------------------------------------------------------


class GoalPick(BaseModel):
    """One pick from the lists: a process, a sound, or a sound at a position."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    kind: TargetKind
    process_id: str | None = None
    phoneme_id: str | None = None
    position: Position | None = None
    in_cluster: bool | None = None  # True clusters only, False singletons only, None either
    level: Level = "word"

    @model_validator(mode="after")
    def _fields_for_kind(self) -> "GoalPick":
        if self.kind == "pattern":
            if not self.process_id or self.phoneme_id or self.position:
                raise ValueError("a pattern pick names a process_id only")
        else:
            if not self.phoneme_id or self.process_id:
                raise ValueError(f"a {self.kind} pick names a phoneme_id, not a process")
            if (self.kind == "sound_position") != (self.position is not None):
                raise ValueError("position is required for sound_position and only there")
        return self


class DraftTarget(BaseModel):
    """A target for the parent to review. `words` and `pair_sets` map to TARGET_WORD rows."""

    kind: TargetKind
    process_id: str | None
    phoneme_id: str | None
    position: Position | None
    in_cluster: bool | None
    level: Level
    words: tuple[TargetWord, ...]
    pair_sets: tuple[PairSet, ...]
    flags: tuple[AgeNormFlag, ...]
    pairs_needing_picture: tuple[PairSet, ...]


class DraftGoal(BaseModel):
    targets: tuple[DraftTarget, ...]
    unpicturable_words: tuple[str, ...]  # word ids the parent could add pictures for
    unmapped: tuple[str, ...] = ()  # filled by the LLM path (TASK-5)


def check_pick(ref: Reference, pick: GoalPick) -> None:
    if pick.process_id is not None and pick.process_id not in ref.processes:
        raise GoalError(
            say(
                "unknown_process",
                f"unknown process id {pick.process_id!r}",
                process_id=pick.process_id,
            )
        )
    if pick.phoneme_id is not None:
        phoneme = ref.phonemes.get(pick.phoneme_id)
        if phoneme is None:
            raise GoalError(
                say(
                    "unknown_phoneme",
                    f"unknown phoneme id {pick.phoneme_id!r}",
                    phoneme_id=pick.phoneme_id,
                )
            )
        if phoneme.kind != "consonant":
            raise GoalError(
                say(
                    "vowel_target",
                    f"{pick.phoneme_id!r} is a vowel; vowels are not targets (SPEC 5.1)",
                    phoneme_id=pick.phoneme_id,
                )
            )


def target_flags(ref: Reference, pick: GoalPick, age_months: int) -> tuple[AgeNormFlag, ...]:
    if pick.process_id:
        flag = process_flag(ref.processes[pick.process_id], age_months)
    else:
        flag = phoneme_flag(ref.phonemes[pick.phoneme_id or ""], age_months)
    return (flag,) if flag else ()


def word_matches(ref: Reference, pick: GoalPick, word: Word) -> bool:
    """Whether a word practices this pick."""
    if pick.kind == "pattern":
        process = ref.processes[pick.process_id or ""]
        if process.substitutions:
            return process_applies(ref, process, word)
        return _matches_by_structure(ref, process, word)
    return has_sound(word, ref, pick.phoneme_id or "", pick.position, pick.in_cluster)


def _matches_by_structure(ref: Reference, process: Process, word: Word) -> bool:
    """Word lists for processes with no substitutions (weak syllable deletion, harmony).

    Weak syllable deletion: words of two or more syllables with a weak (schwa) syllable.
    Consonant harmony: words with two stops or nasals at different places (dog, top, cup),
    where one could assimilate to the other.
    """
    if process.id == "weak_syllable_deletion":
        return len(word.ipa) >= 2 and any(p in WEAK_VOWELS for p in word.phonemes)
    if process.id == "consonant_harmony":
        places = {
            ph.place
            for p in word.phonemes
            if (ph := ref.phonemes[p]).kind == "consonant" and ph.manner in ("stop", "nasal")
        }
        return len(places) >= 2
    return False


def age_ok(word: Word, age_months: int) -> bool:
    return word.min_age_months is None or age_months >= word.min_age_months


def _pair_matches(pick: GoalPick, pair: PairSet) -> bool:
    if pick.kind == "pattern":
        return pair.process_id == pick.process_id
    if pair.contrast.from_ != pick.phoneme_id:
        return False
    if pick.position is not None and pair.position != pick.position:
        return False
    return pick.in_cluster is None or pair.in_cluster == pick.in_cluster


def draft_target(
    bank: WordBank, pick: GoalPick, age_months: int, interests: Iterable[str] = ()
) -> DraftTarget:
    """Build one draft target: word list, pair sets and age-norm flags. No LLM."""
    ref = bank.ref
    check_pick(ref, pick)
    interests = tuple(interests)
    words = [w for w in bank.picturable if age_ok(w, age_months) and word_matches(ref, pick, w)]
    words.sort(key=lambda w: (interest_rank(w, interests), w.word))
    allowed = {w.id for w in bank.picturable if age_ok(w, age_months)}
    pairs = tuple(
        p
        for p in bank.pairs
        if _pair_matches(pick, p) and p.word_a in allowed and p.word_b in allowed
    )
    needing = tuple(p for p in bank.pairs_needing_picture if _pair_matches(pick, p))
    target_words = [TargetWord(word_id=w.id, role="target") for w in words]
    for p in pairs:
        target_words.append(TargetWord(word_id=p.word_b, role="contrast", pair_set_id=p.id))
    return DraftTarget(
        kind=pick.kind,
        process_id=pick.process_id,
        phoneme_id=pick.phoneme_id,
        position=pick.position,
        in_cluster=pick.in_cluster,
        level=pick.level,
        words=tuple(target_words),
        pair_sets=pairs,
        flags=target_flags(ref, pick, age_months),
        pairs_needing_picture=needing,
    )


def draft_goal_from_lists(
    bank: WordBank,
    picks: Iterable[GoalPick],
    age_months: int,
    interests: Iterable[str] = (),
) -> DraftGoal:
    """The pick-from-lists goal source (SPEC 8, source 1)."""
    interests = tuple(interests)
    targets = tuple(draft_target(bank, p, age_months, interests) for p in picks)
    return DraftGoal(
        targets=targets,
        unpicturable_words=tuple(sorted(w.id for w in bank.unpicturable)),
    )
