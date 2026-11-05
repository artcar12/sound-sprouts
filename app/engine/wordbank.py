"""The words a household can practice: seed words plus household words, with pictures.

Pictures decide what is usable (SPEC 5.5, 17): a word whose picture key no provider resolves is
unpicturable, left out of word lists and pairs, and listed for the parent.
"""

from collections.abc import Iterable
from functools import cached_property

from app.engine.phonology import PairDerivation, derive_pairs
from app.pictures import Picture, PictureProvider, default_chain
from app.reference import Reference
from app.reference.models import PairSet, Word


class WordBank:
    def __init__(
        self,
        ref: Reference,
        household_words: Iterable[Word] = (),
        pictures: PictureProvider | None = None,
    ) -> None:
        self.ref = ref
        self.pictures = pictures or default_chain()
        self.words: dict[str, Word] = dict(ref.words)
        for w in household_words:
            self.words[w.id] = w

    def get(self, word_id: str) -> Word | None:
        return self.words.get(word_id)

    def picture(self, word: Word) -> Picture | None:
        return self.pictures.resolve(word.picture_key, word_id=word.id)

    def is_picturable(self, word: Word) -> bool:
        return self.picture(word) is not None

    @cached_property
    def picturable(self) -> tuple[Word, ...]:
        return tuple(w for w in self.words.values() if self.is_picturable(w))

    @cached_property
    def unpicturable(self) -> tuple[Word, ...]:
        """Words to list in the parent UI as needing a picture."""
        return tuple(w for w in self.words.values() if not self.is_picturable(w))

    @cached_property
    def pair_derivation(self) -> PairDerivation:
        return derive_pairs(self.ref, self.words.values(), self.is_picturable)

    @property
    def pairs(self) -> tuple[PairSet, ...]:
        return self.pair_derivation.pairs

    @property
    def pairs_needing_picture(self) -> tuple[PairSet, ...]:
        return self.pair_derivation.needs_picture

    def pair(self, pair_set_id: str) -> PairSet | None:
        return self.pair_derivation.by_id.get(pair_set_id)
