"""Household words in the engine (SPEC 5.4, 5.5, TASK-15): a household word is a bank word like
any seed word, for pair derivation, word lists, interest theming and rounds. The API tests in
tests/api/test_household_words.py prove the same through the database-backed bank and check
that another household never sees it. Words are invented."""

from collections.abc import Callable

from app.engine.activities import get_activity
from app.engine.cmudict import DictLookup
from app.engine.goals import GoalPick, draft_target
from app.engine.inputs import ChildProfile
from app.engine.transcription import check_transcription, dictionary_transcription
from app.engine.wordbank import WordBank
from app.reference import Reference
from app.reference.models import Word

from .conftest import fake_child
from .test_activities import ctx_for, k_target


def test_a_household_word_pairs_with_a_seed_word(ref: Reference, word: Callable[..., Word]) -> None:
    tar = word("hw:7", [["t", "aa", "r"]])
    bank = WordBank(ref, [tar])
    pair = bank.pair("derived:fronting:car:hw:7")
    assert pair is not None and (pair.word_a, pair.word_b) == ("car", "hw:7")
    assert pair.contrast.from_ == "k" and pair.contrast.to == "t"
    # Without a picture it waits for one instead.
    nopic = WordBank(ref, [word("hw:7", [["t", "aa", "r"]], picture_key="none:")])
    assert "derived:fronting:car:hw:7" not in {p.id for p in nopic.pairs}
    assert any(p.word_b == "hw:7" for p in nopic.pairs_needing_picture)
    assert "hw:7" in {w.id for w in nopic.unpicturable}


def test_categories_theme_household_words_first(ref: Reference, word: Callable[..., Word]) -> None:
    kipper = word("hw:8", [["k", "ih"], ["p", "axr"]], categories=["pets"])
    bank = WordBank(ref, [kipper])
    pick = GoalPick(kind="sound_position", phoneme_id="k", position="initial")
    fan = draft_target(bank, pick, 52, interests=["pets"])
    assert fan.words[0].word_id == "hw:8"
    other = draft_target(bank, pick, 52, interests=["vehicles"])
    assert other.words[0].word_id != "hw:8" and "hw:8" in {w.word_id for w in other.words}


def test_say_it_and_listening_rounds_use_household_words(
    ref: Reference, word: Callable[..., Word]
) -> None:
    kipper = word("hw:8", [["k", "ih"], ["p", "axr"]], categories=["pets"])
    bank = WordBank(ref, [kipper])
    fan: ChildProfile = fake_child(ref, interests=["pets"])
    target = k_target("key", "cat", "hw:8")
    for activity in ("say_it", "listening"):
        rnd = get_activity(activity).build(ctx_for(bank, fan, target, item_count=1))
        assert [i.word_id for i in rnd.items] == ["hw:8"], activity


def test_transcription_checks(ref: Reference) -> None:
    assert check_transcription(ref, [["k", "ih"], ["p", "axr"]]) is None
    said = check_transcription(ref, [["k", "ih", "p"], ["r"]])
    assert said is not None and (said.code, said.params) == (
        "transcription_syllable_vowel",
        {"syllable": 2},
    )
    lookup = DictLookup({"teddy": ["T EH1 D IY0"], "bear": ["B EH1 R"]})
    assert dictionary_transcription("Teddy-Bear", lookup) == (
        ("t", "eh"),
        ("d", "iy"),
        ("b", "eh", "r"),
    )
    assert dictionary_transcription("teddy zib", lookup) is None
    assert dictionary_transcription("teddy", None) is None
