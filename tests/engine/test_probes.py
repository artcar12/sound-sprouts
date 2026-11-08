"""Picture-naming items and the intelligibility metric (SPEC 13, TASK-16). Words invented where
they are household words; seed words come from the shipped bank."""

import random
from collections.abc import Callable

import pytest

from app.engine.probes import (
    ProbeItem,
    TooFewWords,
    naming_items,
    percent,
    typed_items,
    understood_counts,
)
from app.engine.wordbank import WordBank
from app.reference import Reference
from app.reference.models import Word


def test_naming_items_are_picturable_single_seed_words(ref: Reference) -> None:
    bank = WordBank(ref)
    items = naming_items(bank, 52, [], 15, random.Random(1))
    assert len(items) == 15
    assert len({i.word_id for i in items}) == 15
    for item in items:
        word = bank.get(item.word_id or "")
        assert word is not None and word.source == "seed"
        assert bank.is_picturable(word)
        assert " " not in word.word and item.word == word.word


@pytest.mark.parametrize("count", [9, 21])
def test_naming_items_count_is_ten_to_twenty(ref: Reference, count: int) -> None:
    with pytest.raises(ValueError):
        naming_items(WordBank(ref), 52, [], count)


def test_interest_words_come_first_but_fill_at_most_half(ref: Reference) -> None:
    bank = WordBank(ref)
    animals = {w.id for w in bank.words.values() if "animals" in w.categories}
    items = naming_items(bank, 52, ["animals"], 15, random.Random(3))
    flags = [i.word_id in animals for i in items]
    assert flags[:8] == [True] * 8  # (15 + 1) // 2 interest words lead
    assert not any(flags[8:])  # the rest sample the bank, not more animals
    # Without interests nothing is put first.
    plain = naming_items(bank, 52, [], 15, random.Random(3))
    assert sum(i.word_id in animals for i in plain) < 15


def test_household_words_and_age_limits_are_left_out(
    ref: Reference, word: Callable[..., Word]
) -> None:
    pet = word("hw:9", [["z", "ih", "b"]], categories=["animals"])
    bank = WordBank(ref, [pet])
    for seed in range(20):
        items = naming_items(bank, 52, ["animals"], 20, random.Random(seed))
        assert "hw:9" not in {i.word_id for i in items}
    old = {w.id for w in bank.words.values() if (w.min_age_months or 0) > 30}
    young = naming_items(bank, 30, [], 10, random.Random(5))
    assert old.isdisjoint({i.word_id for i in young})


def test_too_few_picturable_words(ref: Reference) -> None:
    class NoPictures:
        def resolve(self, picture_key: str, *, word_id: str | None = None) -> None:
            return None

    with pytest.raises(TooFewWords) as e:
        naming_items(WordBank(ref, pictures=NoPictures()), 52, [], 10)
    assert e.value.available == 0


def test_typed_items_split_words_and_drop_punctuation() -> None:
    assert typed_items("  I want the big “red” truck, please!  ") == [
        ProbeItem(word=w) for w in ["I", "want", "the", "big", "red", "truck", "please"]
    ]
    assert typed_items("don't -- go") == [ProbeItem(word="don't"), ProbeItem(word="go")]
    assert typed_items(" ... ") == []


def test_percent_counts_the_verdicts() -> None:
    items = [
        {"word": "cat", "understood": True},
        {"word": "dog", "understood": False},
        {"word": "sun", "understood": True},
        "junk",
    ]
    assert understood_counts(items) == (2, 4)
    assert percent(2, 4) == 50.0
    assert percent(1, 3) == 33.3
    assert percent(0, 0) is None
