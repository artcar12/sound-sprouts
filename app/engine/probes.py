"""Intelligibility probes (SPEC 13, TASK-16): the picture-naming items and the metric.

Picture naming: 10 to 20 seed words with a picture, old enough for the child, one word each
(no phrases). Household words are left out: a pet's or a cousin's name is household data, and
the item list is what a rater outside the household sees (SPEC 18). Interest words come first
but fill at most half the list, so a dinosaur fan's probe still samples the whole bank; the
rest is a shuffle, so weekly probes don't repeat the same words.

The metric is the share of items a rater understood, always counted from the stored per-item
verdicts (the stored totals are kept in step but never trusted on their own).
"""

import random
from collections.abc import Iterable, Sequence

from pydantic import BaseModel, ConfigDict

from app.engine.selection import interest_rank
from app.engine.wordbank import WordBank
from app.reference.models import Word

MIN_ITEMS = 10
MAX_ITEMS = 20
DEFAULT_ITEMS = 15


class ProbeItem(BaseModel):
    """One word the child is asked to say. `word_id` is null for a free-talk item (a word the
    parent typed); a picture-naming item names its bank word."""

    model_config = ConfigDict(frozen=True)

    word_id: str | None = None
    word: str


class TooFewWords(Exception):
    def __init__(self, available: int) -> None:
        self.available = available
        super().__init__(f"only {available} words can be pictured for a naming probe")


def _usable(word: Word, bank: WordBank, age_months: int) -> bool:
    return (
        word.source == "seed"
        and " " not in word.word.strip()
        and (word.min_age_months is None or age_months >= word.min_age_months)
        and bank.is_picturable(word)
    )


def naming_items(
    bank: WordBank,
    age_months: int,
    interests: Iterable[str],
    count: int = DEFAULT_ITEMS,
    rng: random.Random | None = None,
) -> list[ProbeItem]:
    """`count` picture-naming items: interest words first (at most half), then the rest,
    each group shuffled. Raises `TooFewWords` when fewer than `count` words qualify."""
    if not MIN_ITEMS <= count <= MAX_ITEMS:
        raise ValueError(f"count must be {MIN_ITEMS} to {MAX_ITEMS}")
    rng = rng or random.Random()
    interests = tuple(interests)
    usable = sorted(
        (w for w in bank.words.values() if _usable(w, bank, age_months)), key=lambda w: w.id
    )
    if len(usable) < count:
        raise TooFewWords(len(usable))
    liked = [w for w in usable if interests and interest_rank(w, interests) == 0]
    rest = [w for w in usable if w not in liked]
    rng.shuffle(liked)
    rng.shuffle(rest)
    first = liked[: (count + 1) // 2]
    # Interest words past the half only fill in when the rest of the bank runs short.
    chosen = first + (rest + liked[len(first) :])[: count - len(first)]
    return [ProbeItem(word_id=w.id, word=w.word) for w in chosen]


MAX_TYPED_WORDS = 100
# Dropped from either end of a typed word: ASCII punctuation, curly quotes, ellipsis, dashes.
_EDGE_PUNCTUATION = '.,!?;:"()[]{}-' + "\u201c\u201d\u2018\u2019\u2026\u2013\u2014"


def typed_items(text: str) -> list[ProbeItem]:
    """Free talk: the words the parent typed (what the child said), one item per word, in
    order. Punctuation around a word is dropped; an apostrophe inside one stays."""
    out = []
    for raw in text.split():
        word = raw.strip(_EDGE_PUNCTUATION).strip("'")
        if word:
            out.append(ProbeItem(word=word))
    return out


class Verdict(BaseModel):
    model_config = ConfigDict(frozen=True)

    word: str
    understood: bool
    heard: str | None = None


def understood_counts(items: Sequence[object]) -> tuple[int, int]:
    """(words understood, words total) counted from stored per-item verdicts. Items that are
    not verdicts (a malformed row) count as not understood."""
    total = len(items)
    understood = sum(1 for i in items if isinstance(i, dict) and i.get("understood") is True)
    return understood, total


def percent(understood: int, total: int) -> float | None:
    """Percent of words understood, one decimal; None when nothing was rated."""
    return round(100 * understood / total, 1) if total else None
