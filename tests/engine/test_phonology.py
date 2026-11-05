"""Position detection and pair derivation (SPEC 5.5, section 20; AC1, AC2, AC4)."""

from collections.abc import Callable

import pytest

from app.config import REPO_ROOT
from app.engine.phonology import (
    competing_sounds,
    derive_pairs,
    has_sound,
    occurrences,
    pair_id,
)
from app.engine.wordbank import WordBank
from app.pictures import Picture
from app.reference import Reference, load_reference
from app.reference.models import Contrast, PairSet, Word


def occ(ref: Reference, word: Word, sound: str):
    return [o for o in occurrences(word, ref) if o.sound == sound]


# --- Position detection (AC1) ----------------------------------------------------------------


def test_s_in_stop_and_sun_are_distinct(ref: Reference) -> None:
    star, sun = ref.words["star"], ref.words["sun"]
    (s_star,) = occ(ref, star, "s")
    (s_sun,) = occ(ref, sun, "s")
    assert (s_star.position, s_star.in_cluster) == ("initial", True)
    assert (s_sun.position, s_sun.in_cluster) == ("initial", False)
    assert has_sound(star, ref, "s", "initial", in_cluster=True)
    assert not has_sound(sun, ref, "s", "initial", in_cluster=True)
    assert has_sound(sun, ref, "s", "initial", in_cluster=False)


def test_medial_and_final(ref: Reference) -> None:
    # monkey [m ah ng][k iy]: k after the first vowel and before the last is medial; ng is a
    # coda singleton (consonants meeting across a syllable boundary aren't a cluster).
    monkey = ref.words["monkey"]
    (k,) = occ(ref, monkey, "k")
    (ng,) = occ(ref, monkey, "ng")
    assert (k.position, k.in_cluster) == ("medial", False)
    assert (ng.position, ng.in_cluster) == ("medial", False)
    (t,) = occ(ref, ref.words["boat"], "t")
    assert (t.position, t.in_cluster) == ("final", False)
    s, t = occ(ref, ref.words["nest"], "s")[0], occ(ref, ref.words["nest"], "t")[0]
    assert (s.position, s.in_cluster, t.position, t.in_cluster) == ("final", True, "final", True)


@pytest.mark.parametrize(
    ("word_id", "position"),
    [("bird", "medial"), ("tiger", "final"), ("turtle", "medial")],
)
def test_vocalic_r_counts_as_r(ref: Reference, word_id: str, position: str) -> None:
    (r,) = occ(ref, ref.words[word_id], "r")
    assert r.vocalic and not r.in_cluster
    assert r.position == position
    assert has_sound(ref.words[word_id], ref, "r", position)


def test_vocalic_r_initial(ref: Reference, word: Callable[..., Word]) -> None:
    earth = word("hw:earth", [["er", "th_voiceless"]])
    (r,) = occ(ref, earth, "r")
    assert (r.position, r.vocalic) == ("initial", True)


def test_consonantal_r_is_not_vocalic(ref: Reference) -> None:
    (r,) = occ(ref, ref.words["car"], "r")
    assert (r.position, r.vocalic) == ("final", False)


def test_vowels_are_not_occurrences(ref: Reference) -> None:
    assert {o.sound for o in occurrences(ref.words["key"], ref)} == {"k"}


# --- Pair derivation (AC2) --------------------------------------------------------------------


def _pairs(bank: WordBank) -> dict[tuple[str, str, str | None], PairSet]:
    return {(p.word_a, p.word_b, p.process_id): p for p in bank.pairs}


def test_swap_pair_fronting_key_tea(bank: WordBank) -> None:
    pair = _pairs(bank)[("key", "tea", "fronting")]
    assert pair.contrast == Contrast.model_validate({"from": "k", "to": "t"})
    assert (pair.position, pair.in_cluster, pair.source) == ("initial", False, "derived")
    assert pair.id == pair_id("fronting", "key", "tea")
    # The same two words the other way round are backing.
    assert ("tea", "key", "backing") in _pairs(bank)


def test_class_expansion_velar() -> None:
    # The fake fixture's process lists `from: velar, to: t`; velar expands to k (and g, ng).
    from app.engine.phonology import expand

    fixture = load_reference(REPO_ROOT / "tests" / "fixtures" / "reference" / "minimal")
    assert expand(fixture, "velar") == {"k"}  # the fixture only has /k/
    result = derive_pairs(fixture, fixture.words.values(), lambda w: True)
    (pair,) = result.pairs
    assert (pair.word_a, pair.word_b, pair.process_id) == ("fakekee", "faketee", "fake_fronting")
    assert (pair.contrast.from_, pair.contrast.to) == ("k", "t")


def test_class_expansion_shipped(ref: Reference) -> None:
    from app.engine.phonology import expand

    assert expand(ref, "velar") == {"k", "g", "ng"}
    assert expand(ref, "k") == {"k"}


def test_deletion_pair_final_consonant_deletion(bank: WordBank) -> None:
    pair = _pairs(bank)[("boat", "bow", "final_consonant_deletion")]
    assert pair.contrast.to is None
    assert (pair.contrast.from_, pair.position, pair.in_cluster) == ("t", "final", False)


def test_deletion_pair_cluster_reduction_snow_no(ref: Reference, word: Callable[..., Word]) -> None:
    no = word("hw:no", [["n", "ow"]])
    bank = WordBank(ref, [no])
    found = _pairs(bank)
    pair = found[("snow", "hw:no", "cluster_reduction")]
    assert (pair.contrast.from_, pair.contrast.to) == ("s", None)
    assert (pair.position, pair.in_cluster) == ("initial", True)
    # in_cluster: false on initial consonant deletion keeps the cluster out of it.
    assert ("snow", "hw:no", "initial_consonant_deletion") not in found


def test_in_cluster_true_needs_a_cluster(ref: Reference, word: Callable[..., Word]) -> None:
    # Cluster reduction deletes /s/ only in clusters: sun/un is not cluster reduction.
    un = word("hw:un", [["ah", "n"]])
    found = _pairs(WordBank(ref, [un]))
    assert ("sun", "hw:un", "cluster_reduction") not in found
    assert ("sun", "hw:un", "initial_consonant_deletion") in found


def test_in_cluster_false_skips_clusters(ref: Reference) -> None:
    found = _pairs(WordBank(ref))
    # tree -> tea drops /r/ from a cluster: cluster reduction, not initial consonant deletion.
    assert ("tree", "tea", "cluster_reduction") in found
    assert not any(
        p.process_id == "initial_consonant_deletion" and p.in_cluster for p in found.values()
    )


def test_position_restriction(ref: Reference, word: Callable[..., Word]) -> None:
    # Prevocalic voicing is initial only: pig/big yes, a medial p/b swap no.
    big = ref.words.get("big") or word("hw:big", [["b", "ih", "g"]])
    found = _pairs(WordBank(ref, [] if "big" in ref.words else [big]))
    assert ("pig", big.id, "prevocalic_voicing") in found


def test_processes_without_substitutions_derive_nothing(bank: WordBank) -> None:
    assert not any(
        p.process_id in ("consonant_harmony", "weak_syllable_deletion") for p in bank.pairs
    )


def test_pairs_yaml_overrides_and_adds(ref: Reference, word: Callable[..., Word]) -> None:
    override = PairSet.model_validate(
        {
            "id": "key_tea_manual",
            "word_a": "key",
            "word_b": "tea",
            "contrast": {"from": "k", "to": "t"},
            "position": "initial",
            "process_id": "fronting",
            "source": "manual",
        }
    )
    added = PairSet.model_validate(
        {
            "id": "cat_hat_manual",
            "word_a": "cat",
            "word_b": "hat",
            "contrast": {"from": "k", "to": "h"},
            "position": "initial",
            "process_id": None,
            "source": "manual",
        }
    )
    words = list(ref.words.values())
    result = derive_pairs(ref, words, lambda w: True, manual=[override, added])
    ids = {p.id for p in result.pairs}
    assert "key_tea_manual" in ids
    assert pair_id("fronting", "key", "tea") not in ids
    assert "cat_hat_manual" in ids
    # The backing pair (different process) is still derived.
    assert pair_id("backing", "tea", "key") in ids


def test_unpicturable_pairs_are_reported_not_used(
    ref: Reference, word: Callable[..., Word]
) -> None:
    no = word("hw:no", [["n", "ow"]], picture_key="upload:zz-missing")
    bank = WordBank(ref, [no])
    assert no in bank.unpicturable
    assert no not in bank.picturable
    assert not any("hw:no" in (p.word_a, p.word_b) for p in bank.pairs)
    needing = {(p.word_a, p.word_b) for p in bank.pairs_needing_picture}
    assert ("snow", "hw:no") in needing


def test_upload_provider_in_the_chain_makes_a_word_picturable(
    ref: Reference, word: Callable[..., Word]
) -> None:
    from app.pictures import default_chain

    class FakeUploads:
        def resolve(self, picture_key: str, *, word_id: str | None = None) -> Picture | None:
            if picture_key == "upload:zz-photo" or word_id == "key":
                return Picture(kind="upload", value="zz-media-key")
            return None

    no = word("hw:no", [["n", "ow"]], picture_key="upload:zz-photo")
    bank = WordBank(ref, [no], pictures=default_chain(FakeUploads()))
    assert ("snow", "hw:no", "cluster_reduction") in _pairs(bank)
    # Uploads come first: a parent's picture for a seed word overrides its emoji.
    assert bank.picture(ref.words["key"]) == Picture(kind="upload", value="zz-media-key")
    assert bank.picture(ref.words["tea"]).kind == "emoji"


def test_emoji_provider_rejects_bad_keys() -> None:
    from app.pictures import EmojiPictureProvider

    p = EmojiPictureProvider()
    assert p.resolve("emoji:🔑") == Picture(kind="emoji", value="🔑")
    assert p.resolve("emoji:") is None
    assert p.resolve("emoji:key") is None
    assert p.resolve("upload:x") is None


def test_shipped_words_are_all_picturable(bank: WordBank) -> None:
    assert bank.unpicturable == ()


# --- Competing sounds --------------------------------------------------------------------------


def test_competing_sounds(ref: Reference) -> None:
    assert {"k", "t", "g"} <= competing_sounds(ref, None, "k")
    assert {"r", "w", "er", "axr"} <= competing_sounds(ref, None, "r")
    assert competing_sounds(ref, "fronting", None) == {"k", "g", "ng", "t", "d", "n"}


# --- Review round 1 ----------------------------------------------------------------------------


def test_override_keeps_the_derived_id_resolving(ref: Reference) -> None:
    override = PairSet.model_validate(
        {
            "id": "key_tea_manual",
            "word_a": "tea",  # either order overrides
            "word_b": "key",
            "contrast": {"from": "t", "to": "k"},
            "position": "initial",
            "process_id": "fronting",
            "source": "manual",
        }
    )
    result = derive_pairs(ref, ref.words.values(), lambda w: True, manual=[override])
    assert result.by_id[pair_id("fronting", "key", "tea")] == override
    assert result.by_id["key_tea_manual"] == override
    assert pair_id("fronting", "key", "tea") not in {p.id for p in result.pairs}


def test_prevocalic_voicing_skips_clusters(ref: Reference, word: Callable[..., Word]) -> None:
    crane = word("hw:crane", [["k", "r", "ey", "n"]])
    grain = word("hw:grain", [["g", "r", "ey", "n"]])
    big = word("hw:big", [["b", "ih", "g"]])
    found = _pairs(WordBank(ref, [crane, grain, big]))
    assert ("hw:crane", "hw:grain", "prevocalic_voicing") not in found
    assert ("pig", "hw:big", "prevocalic_voicing") in found


def test_vowel_outputs_do_not_compete(ref: Reference) -> None:
    # Vocalization turns r into ax and l into ow; those vowels in a carrier don't compete.
    assert "ax" not in competing_sounds(ref, None, "r")
    assert "ow" not in competing_sounds(ref, None, "l")
    assert "axr" in competing_sounds(ref, None, "r")  # vocalic r is still /r/
