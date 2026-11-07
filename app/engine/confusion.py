"""Confusion log analysis, the deterministic parts (SPEC 12 steps 1, 3 and 4).

The LLM only labels each entry with phoneme substitutions and process ids (step 2, in
app.llm.tasks). Everything here is pure: normalising what the parent typed, finding the meant
word's transcription (step 1), counting and ranking the labels (step 3), the inconsistency check
(step 4) and turning the ranking into target suggestions for the child's approach.

Normalising: `meant` and `heard` are free text (a word or a short phrase, any case). Lookup
uses `normalise` (lower case, hyphens to spaces, punctuation dropped except apostrophes inside
words, spaces collapsed), so "Cookie!" finds "cookie" and "don't" keeps the apostrophe CMUdict
uses. The inconsistency check groups by `word_key`, which also drops apostrophes, so "dont" and
"don't" count as the same word and the same heard form.
"""

import re
from collections import Counter
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass

from pydantic import BaseModel

from app.engine.cmudict import ArpabetError, Lookup, lookup_transcription
from app.reference.models import TargetKind

Transcription = tuple[tuple[str, ...], ...]

_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "`": "'"})
_NOT_WORD = re.compile(r"[^\w' ]+")


def normalise(text: str) -> str:
    """What the parent typed, ready for lookup: "Cookie!" -> "cookie", "Teddy-bear" ->
    "teddy bear"."""
    text = text.translate(_APOSTROPHES).casefold().replace("-", " ").replace("_", " ")
    text = _NOT_WORD.sub(" ", text)
    words = [w.strip("'") for w in text.split()]
    return " ".join(w for w in words if w)


def word_key(text: str) -> str:
    """The grouping key for the inconsistency check: `normalise` without apostrophes."""
    return " ".join(w for w in normalise(text).replace("'", "").split() if w)


def meant_transcription(
    meant: str, bank: Mapping[str, Transcription], lookup: Lookup | None
) -> Transcription | None:
    """Step 1: the meant word's syllabified phoneme ids, or None when neither the word bank
    (`bank`: normalised word -> transcription; seed and household words are CMUdict-transcribed
    and hand-checked) nor the CMUdict `lookup` knows it. A phrase is looked up whole in the
    bank, then word by word in CMUdict (every word must be known)."""
    key = normalise(meant)
    if not key:
        return None
    if key in bank:
        return bank[key]
    if lookup is None:
        return None
    try:
        return lookup_transcription(key, lookup)
    except ArpabetError:  # a malformed dictionary line: treat the word as unknown
        return None


@dataclass(frozen=True)
class EntryLabels:
    """The LLM's labels for one entry, as the engine counts them."""

    entry_id: int
    substitutions: tuple[tuple[str, str | None], ...]  # (from, to); to None = deletion
    process_ids: tuple[str, ...]


class SubstitutionCount(BaseModel):
    from_phoneme: str
    to_phoneme: str | None  # None: the sound was left out
    entries: int  # entries with this substitution
    instances: int  # times it occurs, counting repeats within an entry (cookie/tootie: 2)


class ProcessCount(BaseModel):
    process_id: str
    entries: int  # entries this process explains
    entry_ids: list[int]
    instances: int  # substitutions in those entries
    substitutions: list[SubstitutionCount]  # within those entries, most common first


def _rank_substitutions(labels: Iterable[EntryLabels]) -> list[SubstitutionCount]:
    entries: Counter[tuple[str, str | None]] = Counter()
    instances: Counter[tuple[str, str | None]] = Counter()
    for lab in labels:
        instances.update(lab.substitutions)
        entries.update(set(lab.substitutions))
    ranked = sorted(entries, key=lambda s: (-entries[s], -instances[s], s[0], s[1] or ""))
    return [
        SubstitutionCount(
            from_phoneme=f, to_phoneme=t, entries=entries[(f, t)], instances=instances[(f, t)]
        )
        for f, t in ranked
    ]


def count_patterns(
    labels: Sequence[EntryLabels], process_order: Sequence[str]
) -> tuple[list[ProcessCount], list[SubstitutionCount]]:
    """Step 3: instances per process and per substitution, ranked by how many entries each
    explains (then by substitution instances, then by reference order or phoneme id), so the
    same labels always give the same ranking."""
    order = {pid: i for i, pid in enumerate(process_order)}
    by_process: dict[str, list[EntryLabels]] = {}
    for lab in labels:
        for pid in dict.fromkeys(lab.process_ids):  # an id repeated in one entry counts once
            by_process.setdefault(pid, []).append(lab)
    processes = [
        ProcessCount(
            process_id=pid,
            entries=len(labs),
            entry_ids=[lab.entry_id for lab in labs],
            instances=sum(len(lab.substitutions) for lab in labs),
            substitutions=_rank_substitutions(labs),
        )
        for pid, labs in by_process.items()
    ]
    processes.sort(key=lambda p: (-p.entries, -p.instances, order.get(p.process_id, len(order))))
    return processes, _rank_substitutions(labels)


class InconsistentWord(BaseModel):
    meant: str  # the grouping key (normalised)
    heard_forms: list[str]  # the different heard forms, normalised, sorted
    entries: int


def inconsistent_words(
    entries: Iterable[tuple[str, str]], min_heard_forms: int
) -> list[InconsistentWord]:
    """Step 4: meant words logged with at least `min_heard_forms` different heard forms.
    `entries` are (meant, heard) as typed; both are compared by `word_key`."""
    forms: dict[str, set[str]] = {}
    counts: Counter[str] = Counter()
    for meant, heard in entries:
        key = word_key(meant)
        if not key:
            continue
        counts[key] += 1
        forms.setdefault(key, set()).add(word_key(heard))
    found = [
        InconsistentWord(meant=k, heard_forms=sorted(f), entries=counts[k])
        for k, f in forms.items()
        if len(f) >= min_heard_forms
    ]
    return sorted(found, key=lambda w: (-len(w.heard_forms), w.meant))


class SuggestedPick(BaseModel):
    """The target a ranked pattern turns into for the child's approach (at word level)."""

    kind: TargetKind
    process_id: str | None = None
    phoneme_id: str | None = None


class Suggestion(BaseModel):
    rank: int  # 1 = explains the most entries
    process_id: str
    entries: int
    pick: SuggestedPick | None  # None: nothing this approach can practise (see app.api)


def suggest_targets(
    processes: Sequence[ProcessCount],
    approach_kinds: Collection[str],
    consonants: Collection[str],
) -> list[Suggestion]:
    """Targets in ranking order. An approach that practises patterns gets the process itself;
    one that practises sounds only (traditional) gets the sound the pattern changes most often
    in these entries, when that is a consonant. Duplicates are left in: the goal draft merges
    them and says so (SPEC 8 rules)."""
    out = []
    for rank, p in enumerate(processes, start=1):
        pick: SuggestedPick | None = None
        if "pattern" in approach_kinds:
            pick = SuggestedPick(kind="pattern", process_id=p.process_id)
        elif "sound" in approach_kinds:
            sound = next(
                (s.from_phoneme for s in p.substitutions if s.from_phoneme in consonants), None
            )
            if sound is not None:
                pick = SuggestedPick(kind="sound", phoneme_id=sound)
        out.append(Suggestion(rank=rank, process_id=p.process_id, entries=p.entries, pick=pick))
    return out
