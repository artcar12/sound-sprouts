"""Activity registry, say_it, minimal_pairs and word selection (AC7, AC8, AC9)."""

import random
import shutil
from pathlib import Path

import pytest
import yaml
from pydantic import TypeAdapter

from app.config import REPO_ROOT, Settings
from app.engine.activities import (
    NOT_YET_IMPLEMENTED,
    ActivityError,
    ActivityRegistryError,
    Round,
    RoundContext,
    activities,
    check_activity_ids,
    get_activity,
    register_activity,
)
from app.engine.activities.say_it import SayItBuilder, carriers_for
from app.engine.inputs import ChildProfile, RecentAttempt, RecordedModel, TargetSpec, TargetWord
from app.engine.wordbank import WordBank
from app.main import create_app
from app.reference import Reference, load_reference
from app.reference.models import Level

from .conftest import fake_child


def ctx_for(
    bank: WordBank,
    child: ChildProfile,
    target: TargetSpec,
    *,
    level: Level | None = None,
    item_count: int = 6,
    recent: tuple[RecentAttempt, ...] = (),
    models: tuple[RecordedModel, ...] = (),
    seed: int = 7,
) -> RoundContext:
    return RoundContext(
        target=target,
        level=level or target.level,
        words=tuple(w for wid in target.word_ids if (w := bank.get(wid))),
        pair_sets=tuple(p for pid in target.pair_set_ids if (p := bank.pair(pid))),
        settings=child.settings,
        interests=child.interests,
        recent_attempts=recent,
        bank=bank,
        item_count=item_count,
        recorded_models=models,
        rng=random.Random(seed),
    )


def k_target(*word_ids: str, level: Level = "word") -> TargetSpec:
    return TargetSpec(
        id="t-k",
        kind="sound",
        phoneme_id="k",
        level=level,
        words=tuple(TargetWord(word_id=w) for w in word_ids),
    )


# --- Registry and the startup check (AC7, AC8) --------------------------------------------------


def test_registry_has_stage1_activities() -> None:
    assert set(activities()) == {"say_it", "minimal_pairs"}
    assert {"listening"} == NOT_YET_IMPLEMENTED
    assert get_activity("say_it").levels == {"isolation", "syllable", "word", "phrase", "sentence"}
    assert get_activity("minimal_pairs").levels == {"word"}
    assert all(b.scored for b in activities().values())


def test_register_twice_fails() -> None:
    with pytest.raises(ValueError, match="already registered"):
        register_activity(SayItBuilder)


def test_shipped_approaches_pass_the_startup_check(ref: Reference) -> None:
    check_activity_ids(ref)


def _content_with_activity(tmp_path: Path, activity: str) -> Path:
    content = tmp_path / "content"
    shutil.copytree(REPO_ROOT / "content", content)
    path = content / "approaches.yaml"
    entries = yaml.safe_load(path.read_text(encoding="utf-8"))
    entries[0]["activities"].append(activity)
    path.write_text(yaml.safe_dump(entries, allow_unicode=True, sort_keys=False))
    return content


def test_unregistered_activity_fails_startup_loudly(tmp_path: Path) -> None:
    content = _content_with_activity(tmp_path, "zz_fake_activity")
    with pytest.raises(ActivityRegistryError, match=r"traditional.*zz_fake_activity"):
        check_activity_ids(load_reference(content))
    settings = Settings(_env_file=None, content_dir=content, web_dist_dir=tmp_path / "no-dist")
    with pytest.raises(ActivityRegistryError, match="zz_fake_activity"):
        create_app(settings)


def test_listening_is_allowed_while_not_implemented(ref: Reference) -> None:
    assert any("listening" in a.activities for a in ref.approaches.values())
    assert get_activity("listening") is None
    check_activity_ids(ref)


# --- Say it ---------------------------------------------------------------------------------------


def test_say_it_word_level(bank: WordBank, child: ChildProfile) -> None:
    rnd = get_activity("say_it").build(ctx_for(bank, child, k_target("key", "cat", "cup")))
    assert rnd.activity_id == "say_it"
    assert len(rnd.items) == 6
    assert {i.word_id for i in rnd.items} == {"key", "cat", "cup"}
    assert all(i.text == i.label and i.picture and i.carrier_id is None for i in rnd.items)


@pytest.mark.parametrize("level", ["phrase", "sentence"])
def test_say_it_carriers_avoid_competing_sounds(
    ref: Reference, bank: WordBank, child: ChildProfile, level: Level
) -> None:
    ctx = ctx_for(bank, child, k_target("key", "cat", "cup"), level=level)
    allowed = carriers_for(ctx, level)
    assert allowed
    for c in allowed:
        assert not c.phonemes & {"k", "t", "g"}, c.id
    assert "big" not in {c.id for c in allowed}  # /g/ competes with /k/
    rnd = get_activity("say_it").build(ctx)
    for item in rnd.items:
        carrier = ref.carriers[item.carrier_id]
        assert carrier.level == level and carrier in allowed
        assert item.text == carrier.template.replace("___", item.label)


def test_say_it_carriers_for_r_skip_vocalic_r(bank: WordBank, child: ChildProfile) -> None:
    target = TargetSpec(id="t-r", kind="sound", phoneme_id="r", level="phrase")
    ids = {c.id for c in carriers_for(ctx_for(bank, child, target), "phrase")}
    assert "more" not in ids and "one" not in ids  # r, and w (gliding)
    assert {"my", "the"} <= ids  # the schwa in "the" is not a competing sound


def test_isolation_and_syllable_only_with_a_recorded_model(
    bank: WordBank, child: ChildProfile
) -> None:
    say_it = get_activity("say_it")
    target = k_target("key", level="isolation")
    ctx = ctx_for(bank, child, target)
    assert "isolation" not in say_it.available_levels(ctx)
    assert "syllable" not in say_it.available_levels(ctx)
    assert say_it.why_not(ctx)
    with pytest.raises(ActivityError):
        say_it.build(ctx)

    model = RecordedModel(recording_key="zz-rec-1", level="isolation", phoneme_id="k", label="k")
    other = RecordedModel(recording_key="zz-rec-2", level="isolation", phoneme_id="s", label="s")
    ctx = ctx_for(bank, child, target, models=(model, other), item_count=3)
    assert "isolation" in say_it.available_levels(ctx)
    assert "syllable" not in say_it.available_levels(ctx)
    rnd = say_it.build(ctx)
    assert [i.model_recording_key for i in rnd.items] == ["zz-rec-1"] * 3
    assert rnd.items[0].word_id == model.model_id


def test_say_it_uses_a_recorded_word_model(bank: WordBank, child: ChildProfile) -> None:
    model = RecordedModel(recording_key="zz-rec-key", word_id="key")
    rnd = get_activity("say_it").build(
        ctx_for(bank, child, k_target("key", "cat"), models=(model,))
    )
    keys = {i.word_id: i.model_recording_key for i in rnd.items}
    assert keys == {"key": "zz-rec-key", "cat": None}


# --- Word selection (AC9) ----------------------------------------------------------------------


def test_recent_words_are_avoided(bank: WordBank, child: ChildProfile) -> None:
    recent = (
        RecentAttempt(word_id="key", activity_id="say_it"),
        RecentAttempt(word_id="cat", activity_id="say_it"),
    )
    for seed in range(20):
        ctx = ctx_for(bank, child, k_target("key", "cat", "cup", "cow"), item_count=2,
                      recent=recent, seed=seed)  # fmt: skip
        rnd = get_activity("say_it").build(ctx)
        assert {i.word_id for i in rnd.items} == {"cup", "cow"}
    # When everything is recent, the longest ago comes first.
    ctx = ctx_for(bank, child, k_target("key", "cat"), item_count=1, recent=recent)
    assert get_activity("say_it").build(ctx).items[0].word_id == "cat"


def test_interest_words_are_preferred(ref: Reference, bank: WordBank) -> None:
    fan = fake_child(ref, interests=["vehicles"])
    for seed in range(20):
        ctx = ctx_for(bank, fan, k_target("key", "cat", "car", "cup"), item_count=1, seed=seed)
        assert get_activity("say_it").build(ctx).items[0].word_id == "car"


def test_recency_beats_interest(ref: Reference, bank: WordBank) -> None:
    fan = fake_child(ref, interests=["vehicles"])
    recent = (RecentAttempt(word_id="car", activity_id="say_it"),)
    ctx = ctx_for(bank, fan, k_target("key", "car"), item_count=1, recent=recent)
    assert get_activity("say_it").build(ctx).items[0].word_id == "key"


def test_interests_still_lead_once_every_word_is_used(ref: Reference, bank: WordBank) -> None:
    # Review round 1: every word was used, but longer ago than the recency window, so
    # the interest word comes first rather than plain least-recently-used rotation.
    from app.engine.selection import RECENT_WINDOW

    fan = fake_child(ref, interests=["vehicles"])
    filler = tuple(
        RecentAttempt(word_id="zz-other", activity_id="say_it") for _ in range(RECENT_WINDOW)
    )
    used = tuple(
        RecentAttempt(word_id=w, activity_id="say_it") for w in ("cup", "cat", "car", "key")
    )
    for seed in range(20):
        ctx = ctx_for(bank, fan, k_target("key", "car", "cat", "cup"), item_count=1,
                      recent=filler + used, seed=seed)  # fmt: skip
        assert get_activity("say_it").build(ctx).items[0].word_id == "car"
    # Inside the window the reviewer's example is least recently used first.
    ctx = ctx_for(bank, fan, k_target("key", "car", "cat", "cup"), item_count=1, recent=used)
    assert get_activity("say_it").build(ctx).items[0].word_id == "key"


# --- Minimal pairs -------------------------------------------------------------------------------


def _pair_target(bank: WordBank, process_id: str) -> TargetSpec:
    pairs = [p for p in bank.pairs if p.process_id == process_id]
    return TargetSpec(
        id=f"t-{process_id}",
        kind="pattern",
        process_id=process_id,
        words=tuple(TargetWord(word_id=p.word_b, role="contrast", pair_set_id=p.id) for p in pairs),
    )


def test_minimal_pairs_round(bank: WordBank, child: ChildProfile) -> None:
    target = _pair_target(bank, "final_consonant_deletion")
    ctx = ctx_for(bank, child, target, item_count=4)
    rnd = get_activity("minimal_pairs").build(ctx)
    assert rnd.activity_id == "minimal_pairs" and len(rnd.items) == 4
    for item in rnd.items:
        pair = bank.pair(item.pair_set_id)
        assert item.intended_word_id == pair.word_a
        assert {w.word_id for w in item.words} == {pair.word_a, pair.word_b}
        assert all(w.picture for w in item.words)
        assert item.process_id == "final_consonant_deletion"
        assert item.contrast.to is None


def test_minimal_pairs_is_word_level_only(bank: WordBank, child: ChildProfile) -> None:
    target = _pair_target(bank, "fronting")
    ctx = ctx_for(bank, child, target, level="phrase")
    assert get_activity("minimal_pairs").why_not(ctx)
    with pytest.raises(ActivityError):
        get_activity("minimal_pairs").build(ctx)


def test_minimal_pairs_avoid_recent(bank: WordBank, child: ChildProfile) -> None:
    target = _pair_target(bank, "final_consonant_deletion")
    recent = (RecentAttempt(word_id="boat", activity_id="minimal_pairs"),)
    ctx = ctx_for(bank, child, target, item_count=1, recent=recent)
    assert get_activity("minimal_pairs").build(ctx).items[0].intended_word_id != "boat"


def test_rounds_validate_as_the_tagged_union(bank: WordBank, child: ChildProfile) -> None:
    adapter = TypeAdapter(Round)
    say = get_activity("say_it").build(ctx_for(bank, child, k_target("key")))
    pairs = get_activity("minimal_pairs").build(
        ctx_for(bank, child, _pair_target(bank, "fronting"), item_count=1)
    )
    for rnd in (say, pairs):
        assert type(adapter.validate_python(rnd.model_dump())) is type(rnd)
