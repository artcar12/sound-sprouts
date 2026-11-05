"""ARPAbet (CMUdict) to phoneme ids, and syllabification (SPEC.md 5.4).

CMUdict itself is not shipped. `transcribe` turns one CMUdict pronunciation (ARPAbet symbols with
stress digits, e.g. "K AE1 T") into the syllabified phoneme-id transcription that
`content/words/*.yaml` and household words use. Looking a word up is behind the `Lookup`
protocol, so TASK-4/TASK-5 can back it with the real dictionary for household words.

Mapping (matches the id scheme in content/phonemes.yaml):
- consonants map one to one, with HH -> h, TH -> th_voiceless, DH -> th_voiced;
- vowels use the lower-case ARPAbet id, except unstressed AH0 -> ax and ER0 -> axr.

Syllabification is maximal onset: each vowel is a nucleus, and the consonants between two
nuclei go to the following syllable as long as they form a legal English onset (`ONSETS`); the
rest close the syllable before. This reproduces every hand-syllabified seed word.
"""

import itertools
import re
from collections.abc import Mapping, Sequence
from typing import Protocol

CONSONANTS: Mapping[str, str] = {
    "P": "p",
    "B": "b",
    "T": "t",
    "D": "d",
    "K": "k",
    "G": "g",
    "M": "m",
    "N": "n",
    "NG": "ng",
    "F": "f",
    "V": "v",
    "TH": "th_voiceless",
    "DH": "th_voiced",
    "S": "s",
    "Z": "z",
    "SH": "sh",
    "ZH": "zh",
    "HH": "h",
    "CH": "ch",
    "JH": "jh",
    "L": "l",
    "R": "r",
    "W": "w",
    "Y": "y",
}
VOWELS: frozenset[str] = frozenset(
    {"AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"}
)
# Unstressed (stress 0) variants with their own phoneme id.
UNSTRESSED: Mapping[str, str] = {"AH": "ax", "ER": "axr"}

# Legal English word onsets of two or three consonants (phoneme ids); any single consonant
# except ng is legal.
ONSETS: frozenset[tuple[str, ...]] = frozenset(
    tuple(o.split())
    for o in [
        # stop / fricative + liquid
        "p l", "p r", "b l", "b r", "t r", "d r", "k l", "k r", "g l", "g r",
        "f l", "f r", "th_voiceless r", "sh r",
        # + glide
        "t w", "d w", "k w", "g w", "s w", "th_voiceless w",
        "p y", "b y", "k y", "g y", "f y", "v y", "m y", "h y", "n y",
        # s + consonant
        "s p", "s t", "s k", "s m", "s n", "s l", "s f",
        "s p l", "s p r", "s t r", "s k r", "s k w", "s k y", "s p y",
    ]
)  # fmt: skip

_SYMBOL = re.compile(r"^([A-Z]+)([012])?$")


class ArpabetError(ValueError):
    """A pronunciation with a symbol that isn't ARPAbet, or with no vowel."""


class Lookup(Protocol):
    """Finds a word's CMUdict pronunciation(s), e.g. ["K AE1 T"]; empty if unknown."""

    def __call__(self, word: str) -> Sequence[str]: ...


class DictLookup:
    """A `Lookup` over an in-memory mapping of lower-case word -> pronunciations.

    `from_cmudict_lines` reads the CMUdict text format ("CAT  K AE1 T", "READ(2)  R EH1 D").
    """

    def __init__(self, entries: Mapping[str, Sequence[str]]) -> None:
        self._entries = {k.lower(): list(v) for k, v in entries.items()}

    @classmethod
    def from_cmudict_lines(cls, lines: Sequence[str]) -> "DictLookup":
        entries: dict[str, list[str]] = {}
        for line in lines:
            line = line.split("#", 1)[0].strip()
            if not line or line.startswith(";;;"):
                continue
            word, _, pron = line.partition(" ")
            word = re.sub(r"\(\d+\)$", "", word).lower()
            entries.setdefault(word, []).append(pron.strip())
        return cls(entries)

    def __call__(self, word: str) -> Sequence[str]:
        return self._entries.get(word.strip().lower(), [])


def map_symbol(symbol: str) -> str:
    """One ARPAbet symbol (with or without a stress digit) to a phoneme id."""
    match = _SYMBOL.match(symbol.strip().upper())
    if not match:
        raise ArpabetError(f"not an ARPAbet symbol: {symbol!r}")
    base, stress = match.groups()
    if base in CONSONANTS:
        if stress is not None:
            raise ArpabetError(f"consonant with a stress digit: {symbol!r}")
        return CONSONANTS[base]
    if base in VOWELS:
        if stress == "0" and base in UNSTRESSED:
            return UNSTRESSED[base]
        return base.lower()
    raise ArpabetError(f"not an ARPAbet symbol: {symbol!r}")


def to_phonemes(pronunciation: str | Sequence[str]) -> list[str]:
    """ARPAbet ("K AE1 T" or ["K", "AE1", "T"]) to a flat list of phoneme ids."""
    symbols = pronunciation.split() if isinstance(pronunciation, str) else list(pronunciation)
    return [map_symbol(s) for s in symbols]


VOWEL_IDS: frozenset[str] = frozenset({v.lower() for v in VOWELS} | set(UNSTRESSED.values()))


def syllabify(phonemes: Sequence[str]) -> tuple[tuple[str, ...], ...]:
    """Split phoneme ids into syllables by maximal onset (one vowel per syllable)."""
    nuclei = [i for i, p in enumerate(phonemes) if p in VOWEL_IDS]
    if not nuclei:
        raise ArpabetError(f"no vowel in {list(phonemes)}")
    # Index where each syllable after the first starts.
    starts = [0]
    for prev, nxt in itertools.pairwise(nuclei):
        cluster = list(phonemes[prev + 1 : nxt])
        split = len(cluster)  # default: every consonant closes the syllable before
        for k in range(len(cluster) + 1):
            onset = tuple(cluster[k:])
            if _legal_onset(onset):
                split = k
                break
        starts.append(prev + 1 + split)
    bounds = [*starts, len(phonemes)]
    return tuple(tuple(phonemes[a:b]) for a, b in itertools.pairwise(bounds))


def _legal_onset(onset: tuple[str, ...]) -> bool:
    if not onset:
        return True
    if len(onset) == 1:
        return onset[0] != "ng"
    return onset in ONSETS


def transcribe(pronunciation: str | Sequence[str]) -> tuple[tuple[str, ...], ...]:
    """CMUdict pronunciation -> syllabified phoneme ids, as `Word.ipa` takes them."""
    return syllabify(to_phonemes(pronunciation))


def lookup_transcription(word: str, lookup: Lookup) -> tuple[tuple[str, ...], ...] | None:
    """The first dictionary pronunciation of `word`, transcribed; None if not in the dictionary.

    Multi-word entries ("teddy bear") are looked up word by word and joined; any unknown part
    gives None (then the LLM or manual fallback in SPEC 5.4 applies).
    """
    syllables: list[tuple[str, ...]] = []
    for part in word.split():
        prons = lookup(part)
        if not prons:
            return None
        syllables.extend(transcribe(prons[0]))
    return tuple(syllables) if syllables else None
