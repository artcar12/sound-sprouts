"""Household word transcriptions (SPEC 5.4, TASK-15): the checks every transcription passes,
whichever route produced it, and the dictionary lookup.

A transcription is a list of syllables, each a list of phoneme ids from `phonemes.yaml` with
exactly one vowel, the shape `content/words/*.yaml` uses and the CMUdict syllabifier produces.
"""

from collections.abc import Sequence

from app.engine.cmudict import Lookup
from app.engine.confusion import Transcription, meant_transcription, normalise
from app.messages import Said, say
from app.reference import Reference


def check_transcription(ref: Reference, ipa: Sequence[Sequence[str]]) -> Said | None:
    """Why `ipa` can't be a word's transcription, or None when it can."""
    if not ipa:
        return say("transcription_empty", "a word needs at least one syllable")
    for p in (p for syllable in ipa for p in syllable):
        if p not in ref.phonemes:
            return say("transcription_unknown_phoneme", f"unknown sound {p!r}", phoneme_id=p)
    for i, syllable in enumerate(ipa, 1):
        vowels = sum(ref.phonemes[p].kind == "vowel" for p in syllable)
        if vowels != 1:
            return say(
                "transcription_syllable_vowel",
                f"syllable {i} needs exactly one vowel",
                syllable=i,
            )
    return None


def dictionary_transcription(word: str, lookup: Lookup | None) -> Transcription | None:
    """The CMUdict transcription of `word` (a phrase word by word), or None."""
    return meant_transcription(word, {}, lookup)


def spelling_key(word: str) -> str:
    """What two spellings share when they are the same word ("Key!" and "key")."""
    return normalise(word)
