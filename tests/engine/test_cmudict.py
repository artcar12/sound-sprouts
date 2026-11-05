"""cmudict.py: ARPAbet mapping and syllabification (AC3), checked against the seed bank."""

import re
import shutil
from pathlib import Path

import pytest
import yaml

from app.config import REPO_ROOT
from app.engine.cmudict import (
    ArpabetError,
    DictLookup,
    lookup_transcription,
    map_symbol,
    syllabify,
    to_phonemes,
    transcribe,
)
from app.reference import Reference, load_reference

WORD_LINE = re.compile(r"^- id: (?P<id>\S+)$|^\s+ipa: (?P<ipa>\[.*\])\s+# (?P<arpa>[A-Z0-9 ]+)$")


@pytest.mark.parametrize(
    ("symbol", "phoneme"),
    [
        ("K", "k"),
        ("HH", "h"),
        ("TH", "th_voiceless"),
        ("DH", "th_voiced"),
        ("NG", "ng"),
        ("JH", "jh"),
        ("AH1", "ah"),
        ("AH2", "ah"),
        ("AH0", "ax"),
        ("ER1", "er"),
        ("ER0", "axr"),
        ("IY0", "iy"),
        ("ow1", "ow"),
    ],
)
def test_map_symbol(symbol: str, phoneme: str) -> None:
    assert map_symbol(symbol) == phoneme


@pytest.mark.parametrize("bad", ["Q", "K1", "AE3", ""])
def test_map_symbol_rejects_non_arpabet(bad: str) -> None:
    with pytest.raises(ArpabetError):
        map_symbol(bad)


def test_every_mapped_id_is_a_shipped_phoneme(ref: Reference) -> None:
    from app.engine.cmudict import CONSONANTS, VOWEL_IDS

    assert set(CONSONANTS.values()) | VOWEL_IDS == set(ref.phonemes)


@pytest.mark.parametrize(
    ("arpabet", "syllables"),
    [
        ("K AE1 T", [["k", "ae", "t"]]),
        ("T AY1 G ER0", [["t", "ay"], ["g", "axr"]]),
        ("M AH1 NG K IY0", [["m", "ah", "ng"], ["k", "iy"]]),  # ng never starts a syllable
        ("P IY1 T S AH0", [["p", "iy", "t"], ["s", "ax"]]),  # ts is not an onset
        ("S T R AO1 B EH2 R IY0", [["s", "t", "r", "ao"], ["b", "eh"], ["r", "iy"]]),
        ("AE1 M B Y AH0 L AH0 N S", [["ae", "m"], ["b", "y", "ax"], ["l", "ax", "n", "s"]]),
        ("JH ER0 AE1 F", [["jh", "axr"], ["ae", "f"]]),  # vowel next to vowel
    ],
)
def test_transcribe_syllabifies_by_maximal_onset(arpabet: str, syllables: list[list[str]]) -> None:
    assert transcribe(arpabet) == tuple(tuple(s) for s in syllables)


def test_syllabify_needs_a_vowel() -> None:
    with pytest.raises(ArpabetError):
        syllabify(["s", "t"])


def _seed_entries() -> list[tuple[str, str, list[list[str]], str]]:
    out = []
    for path in sorted((REPO_ROOT / "content" / "words").glob("*.yaml")):
        current = None
        for line in path.read_text(encoding="utf-8").splitlines():
            m = WORD_LINE.match(line)
            if not m:
                continue
            if m["id"]:
                current = m["id"].strip("\"'")
            elif current:
                out.append((path.name, current, yaml.safe_load(m["ipa"]), m["arpa"]))
                current = None
    return out


SEED = _seed_entries()


def test_every_seed_word_has_an_arpabet_comment(ref: Reference) -> None:
    assert {word_id for _, word_id, _, _ in SEED} == set(ref.words)


@pytest.mark.parametrize(("file", "word_id", "ipa", "arpabet"), SEED, ids=[s[1] for s in SEED])
def test_seed_transcription_matches_its_arpabet(
    file: str, word_id: str, ipa: list[list[str]], arpabet: str
) -> None:
    """The hand transcription equals the mapped and syllabified CMUdict comment."""
    assert [p for s in ipa for p in s] == to_phonemes(arpabet), f"{file}: {word_id}"
    assert transcribe(arpabet) == tuple(tuple(s) for s in ipa), f"{file}: {word_id}"


def test_lookup_hook_and_cmudict_lines() -> None:
    lookup = DictLookup.from_cmudict_lines(
        [";;; comment", "BISCUIT  B IH1 S K AH0 T", "READ  R IY1 D", "READ(2)  R EH1 D"]
    )
    assert lookup("Biscuit") == ["B IH1 S K AH0 T"]
    assert lookup("read") == ["R IY1 D", "R EH1 D"]
    assert lookup_transcription("biscuit", lookup) == (("b", "ih"), ("s", "k", "ax", "t"))
    assert lookup_transcription("zzfakeword", lookup) is None


def test_a_new_word_gets_a_transcription_the_loader_accepts(tmp_path: Path) -> None:
    content = tmp_path / "content"
    shutil.copytree(REPO_ROOT / "content", content)
    lookup = DictLookup({"biscuit": ["B IH1 S K AH0 T"]})
    ipa = lookup_transcription("biscuit", lookup)
    assert ipa is not None
    entry = {
        "id": "biscuit",
        "word": "biscuit",
        "ipa": [list(s) for s in ipa],
        "picture_key": "emoji:🍪",
        "source": "seed",
    }
    (content / "words" / "zz_test.yaml").write_text(
        yaml.safe_dump([entry], allow_unicode=True), encoding="utf-8"
    )
    ref = load_reference(content)
    assert ref.words["biscuit"].ipa == (("b", "ih"), ("s", "k", "ax", "t"))
