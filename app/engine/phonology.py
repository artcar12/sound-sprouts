"""Phoneme positions and minimal-pair derivation (SPEC.md 5.4, 5.5 and section 6 `Position`).

Positions are computed from a word's syllabified transcription, nothing is hand-tagged:

- A consonant before the word's first vowel is `initial`, after its last vowel `final`, and
  anything in between `medial` (so the /k/ in "monkey" is medial).
- `in_cluster` is separate: a consonant is in a cluster when another consonant sits next to it
  in the same syllable (its onset or coda). /s/ in "stop" is initial and in a cluster, /s/ in
  "sun" initial and a singleton. Consonants that only meet across a syllable boundary
  ("mon.key") are not a cluster.
- Vocalic r (`er`, `axr`) counts as the /r/ sound (SPEC 5.1). It is a vowel, so its position
  is taken from the whole word: `initial` when the word starts with it ("earth"), `final` when
  it ends the word ("tiger", "her"), otherwise `medial` ("bird", "turtle"). It is never in a
  cluster. Occurrences carry `vocalic=True` so callers can tell /r/ in "red" from "bird".

Pair derivation only uses literal phonemes, so vocalic r takes part in no derived pair.
"""

from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field

from pydantic import BaseModel, ConfigDict

from app.reference import Reference
from app.reference.models import Contrast, PairSet, Position, Process, Substitution, Word

VOCALIC_R: dict[str, str] = {"er": "r", "axr": "r"}


class Occurrence(BaseModel):
    """One target-able sound in a word."""

    model_config = ConfigDict(frozen=True)

    sound: str  # the sound it counts as ("r" for vocalic r)
    phoneme: str  # the phoneme id in the transcription ("er")
    index: int  # index in the flat phoneme list
    syllable: int
    position: Position
    in_cluster: bool
    vocalic: bool = False


def _vowels(ref: Reference) -> frozenset[str]:
    return frozenset(p.id for p in ref.phonemes.values() if p.kind == "vowel")


def occurrences(word: Word, ref: Reference) -> list[Occurrence]:
    """Every consonant (and vocalic r) in the word with its position and cluster flag."""
    vowels = _vowels(ref)
    flat: list[tuple[str, int, int]] = []  # (phoneme, syllable index, index within syllable)
    for s, syllable in enumerate(word.ipa):
        for j, p in enumerate(syllable):
            flat.append((p, s, j))
    vowel_idx = [i for i, (p, _, _) in enumerate(flat) if p in vowels]
    first_v, last_v = vowel_idx[0], vowel_idx[-1]
    out: list[Occurrence] = []
    for i, (p, s, j) in enumerate(flat):
        if p in vowels:
            if p in VOCALIC_R:
                pos: Position = "initial" if i == 0 else "final" if i == len(flat) - 1 else "medial"
                out.append(
                    Occurrence(
                        sound=VOCALIC_R[p],
                        phoneme=p,
                        index=i,
                        syllable=s,
                        position=pos,
                        in_cluster=False,
                        vocalic=True,
                    )
                )
            continue
        pos = "initial" if i < first_v else "final" if i > last_v else "medial"
        syllable = word.ipa[s]
        neighbours = [syllable[k] for k in (j - 1, j + 1) if 0 <= k < len(syllable)]
        in_cluster = any(n not in vowels for n in neighbours)
        out.append(
            Occurrence(sound=p, phoneme=p, index=i, syllable=s, position=pos, in_cluster=in_cluster)
        )
    return out


def has_sound(
    word: Word,
    ref: Reference,
    sound: str,
    position: Position | None = None,
    in_cluster: bool | None = None,
) -> bool:
    """Whether the word has `sound` (vocalic r counts as r), optionally at a position/cluster."""
    return any(
        o.sound == sound
        and (position is None or o.position == position)
        and (in_cluster is None or o.in_cluster == in_cluster)
        for o in occurrences(word, ref)
    )


def expand(ref: Reference, phoneme_or_class: str) -> frozenset[str]:
    """A phoneme id as itself; a place/manner class ("velar") as its member phonemes."""
    if ref.is_class(phoneme_or_class):
        return ref.class_members(phoneme_or_class)
    return frozenset({phoneme_or_class})


def substitution_matches(
    ref: Reference, sub: Substitution, occurrence: Occurrence, to: str | None
) -> bool:
    """Whether changing `occurrence` to `to` (None = deleting it) is this substitution."""
    if occurrence.vocalic or occurrence.phoneme not in expand(ref, sub.from_):
        return False
    if sub.to != to:
        return False
    if sub.positions is not None and occurrence.position not in sub.positions:
        return False
    return sub.in_cluster is None or sub.in_cluster == occurrence.in_cluster


def process_applies(ref: Reference, process: Process, word: Word) -> bool:
    """Whether some substitution of the process could apply to a sound in this word."""
    for o in occurrences(word, ref):
        for sub in process.substitutions:
            if o.vocalic or o.phoneme not in expand(ref, sub.from_):
                continue
            if sub.positions is not None and o.position not in sub.positions:
                continue
            if sub.in_cluster is None or sub.in_cluster == o.in_cluster:
                return True
    return False


# --- Pair derivation (SPEC 5.5) --------------------------------------------------------------


def pair_id(process_id: str | None, word_a: str, word_b: str) -> str:
    """Stable id of a derived pair, so TARGET_WORD.pair_set_id can point at it."""
    return f"derived:{process_id}:{word_a}:{word_b}"


@dataclass(frozen=True)
class PairDerivation:
    """Pairs ready to use, and pairs that need a picture for one or both words."""

    pairs: tuple[PairSet, ...]
    needs_picture: tuple[PairSet, ...]
    by_id: dict[str, PairSet] = field(default_factory=dict, compare=False)


def derive_pairs(
    ref: Reference,
    words: Iterable[Word],
    is_picturable: Callable[[Word], bool],
    manual: Iterable[PairSet] | None = None,
) -> PairDerivation:
    """Derive minimal pairs from `words`, merge hand-authored pairs, split by picturability.

    A derived pair has `word_a` = the word with the target sound and `word_b` = the word the
    process turns it into (key/tea for fronting, boat/bow for final consonant deletion).
    One word pair can be derived for several processes (key/tea is fronting, tea/key backing).

    Hand-authored pairs (`manual`, default `ref.pairs`) override a derived pair with the same
    two words and process, in either order, and are added otherwise. An override is also
    reachable under the derived pair's id, so a stored `derived:...` pair_set_id keeps resolving
    when a pairs.yaml entry later replaces that pair.
    """
    word_list = list(words)
    by_word = {w.id: w for w in word_list}
    derived = _derive(ref, word_list)
    merged: dict[tuple[frozenset[str], str | None], PairSet] = {
        (frozenset({p.word_a, p.word_b}), p.process_id): p for p in derived
    }
    aliases: dict[str, PairSet] = {}
    for p in ref.pairs.values() if manual is None else manual:
        key = (frozenset({p.word_a, p.word_b}), p.process_id)
        if (replaced := merged.get(key)) is not None and replaced.source == "derived":
            aliases[replaced.id] = p
        merged[key] = p

    usable: list[PairSet] = []
    needs: list[PairSet] = []
    for p in sorted(merged.values(), key=lambda p: p.id):
        a, b = by_word.get(p.word_a), by_word.get(p.word_b)
        if a is not None and b is not None and is_picturable(a) and is_picturable(b):
            usable.append(p)
        else:
            needs.append(p)
    return PairDerivation(
        pairs=tuple(usable),
        needs_picture=tuple(needs),
        by_id={**aliases, **{p.id: p for p in (*usable, *needs)}},
    )


def _derive(ref: Reference, words: Sequence[Word]) -> list[PairSet]:
    seqs = {w.id: w.phonemes for w in words}
    # Index each word by every one-slot wildcard and every one-phoneme deletion of it.
    by_slot: dict[tuple[int, tuple[str, ...]], list[str]] = defaultdict(list)
    by_seq: dict[tuple[str, ...], list[str]] = defaultdict(list)
    for w in words:
        seq = seqs[w.id]
        by_seq[seq].append(w.id)
        for i in range(len(seq)):
            by_slot[(i, (*seq[:i], "*", *seq[i + 1 :]))].append(w.id)

    occ_cache = {w.id: {o.index: o for o in occurrences(w, ref)} for w in words}
    found: dict[str, PairSet] = {}

    def add(a: Word, b_id: str, i: int, to: str | None) -> None:
        occ = occ_cache[a.id].get(i)
        if occ is None:
            return
        for process in ref.processes.values():
            if any(substitution_matches(ref, s, occ, to) for s in process.substitutions):
                pid = pair_id(process.id, a.id, b_id)
                found[pid] = PairSet(
                    id=pid,
                    word_a=a.id,
                    word_b=b_id,
                    contrast=Contrast.model_validate({"from": occ.phoneme, "to": to}),
                    position=occ.position,
                    in_cluster=occ.in_cluster,
                    process_id=process.id,
                    source="derived",
                )

    for a in words:
        seq = seqs[a.id]
        for i in range(len(seq)):
            # Substitution: same length, differs only at i.
            for b_id in by_slot[(i, (*seq[:i], "*", *seq[i + 1 :]))]:
                if b_id != a.id and seqs[b_id] != seq:
                    add(a, b_id, i, seqs[b_id][i])
            # Deletion: dropping a[i] gives b (b is the insertion-less form).
            for b_id in by_seq.get(seq[:i] + seq[i + 1 :], ()):
                if b_id != a.id:
                    add(a, b_id, i, None)
    return list(found.values())


# --- Target sounds and competing sounds ------------------------------------------------------


def target_sounds(ref: Reference, process_id: str | None, phoneme_id: str | None) -> frozenset[str]:
    """The sounds a target practices: its phoneme, or every `from` sound of its process."""
    if phoneme_id:
        return frozenset({phoneme_id})
    if process_id and process_id in ref.processes:
        return frozenset(
            p for sub in ref.processes[process_id].substitutions for p in expand(ref, sub.from_)
        )
    return frozenset()


def competing_sounds(
    ref: Reference, process_id: str | None, phoneme_id: str | None
) -> frozenset[str]:
    """Sounds a carrier must avoid for this target (SPEC 5.4).

    The target sounds themselves, plus what they turn into: for a pattern target the `to` of
    that process's substitutions, for a sound target the `to` of every process substitution
    whose `from` covers the sound (/k/ competes with /t/ and /g/). /r/ also covers vocalic r.
    """
    sounds = set(target_sounds(ref, process_id, phoneme_id))
    processes = (
        [ref.processes[process_id]]
        if process_id and process_id in ref.processes
        else list(ref.processes.values())
    )
    for process in processes:
        for sub in process.substitutions:
            # Only consonant outputs compete: a vowel such as vocalization's schwa or /o/ in a
            # carrier is not a competing sound.
            if (
                sub.to is not None
                and ref.phonemes[sub.to].kind == "consonant"
                and expand(ref, sub.from_) & set(target_sounds(ref, process_id, phoneme_id))
            ):
                sounds.add(sub.to)
    if "r" in sounds:
        sounds.update(VOCALIC_R)
    return frozenset(sounds)
