"""Shared fixtures for engine tests. Children here are obviously fake ("Testy McTestface")."""

import random
from collections.abc import Callable, Iterable

import pytest

from app.config import REPO_ROOT
from app.engine.inputs import ChildProfile, ChildSettings
from app.engine.wordbank import WordBank
from app.reference import Reference, load_reference
from app.reference.models import Word


@pytest.fixture(scope="session")
def ref() -> Reference:
    return load_reference(REPO_ROOT / "content")


@pytest.fixture(scope="session")
def bank(ref: Reference) -> WordBank:
    return WordBank(ref)


def make_word(
    word_id: str,
    ipa: list[list[str]],
    *,
    picture_key: str = "emoji:🧪",
    categories: Iterable[str] = (),
) -> Word:
    """A test-only household word (ids start with hw:)."""
    return Word(
        id=word_id,
        word=word_id.removeprefix("hw:"),
        ipa=tuple(tuple(s) for s in ipa),
        picture_key=picture_key,
        categories=tuple(categories),
        source="household",
    )


@pytest.fixture
def word() -> Callable[..., Word]:
    return make_word


def fake_child(
    ref: Reference,
    age_months: int = 52,
    interests: Iterable[str] = (),
    approach_id: str = "traditional",
) -> ChildProfile:
    """Testy McTestface, a fake child of the given age. Settings from the shipped age band."""
    from app.engine.inputs import band_for_age

    return ChildProfile(
        age_months=age_months,
        interests=tuple(interests),
        approach_id=approach_id,
        settings=ChildSettings.from_band(band_for_age(ref.age_defaults, age_months)),
    )


@pytest.fixture
def child(ref: Reference) -> ChildProfile:
    return fake_child(ref)


@pytest.fixture
def rng() -> random.Random:
    return random.Random(1234)
