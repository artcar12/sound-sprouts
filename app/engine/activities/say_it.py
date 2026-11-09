"""Say it (SPEC.md 9.2): a picture and a model, the child says it, the parent scores it.

Word level: the word. Phrase and sentence levels: the word in a carrier from carriers.yaml,
skipping carriers that contain sounds competing with the target. Isolation and syllable levels
need a recorded model of the sound (browser TTS can't say an isolated /k/), so they are only
available when the parent has recorded one for a target sound.
"""

from collections.abc import Sequence
from typing import Literal

from pydantic import BaseModel

from app.engine.activities.registry import (
    ActivityError,
    RoundBuilder,
    RoundContext,
    register_activity,
)
from app.engine.inputs import RecordedModel, TargetSpec
from app.engine.phonology import competing_sounds, target_sounds
from app.engine.selection import interest_rank, order_items, take
from app.messages import Said, say, target_param
from app.pictures import Picture
from app.reference import Reference
from app.reference.models import CARRIER_BLANK, Carrier, Level

SOUND_LEVELS: frozenset[Level] = frozenset({"isolation", "syllable"})
# Where the parent records a sound model, as the parent UI names it (TASK-30).
RECORDING_PLACE = "Words & pictures, under Sounds on their own"
_HOW_SAID: dict[Level, str] = {"isolation": "on its own", "syllable": "in a syllable"}


def sound_models(
    ref: Reference, target: TargetSpec, models: Sequence[RecordedModel], level: Level
) -> list[RecordedModel]:
    """Recorded models at this sound level of any sound the target practises (SPEC 9.2)."""
    sounds = target_sounds(ref, target.process_id, target.phoneme_id)
    return [m for m in models if m.level == level and m.phoneme_id in sounds and m.recording_key]


def model_sounds(ref: Reference, target: TargetSpec) -> list[str]:
    """The sounds a model may be of, in reference order (any one of them is enough)."""
    sounds = target_sounds(ref, target.process_id, target.phoneme_id)
    return [p for p in ref.phonemes if p in sounds]


def _ipa(ref: Reference, phoneme_id: str) -> str:
    p = ref.phonemes.get(phoneme_id)
    return f"/{p.ipa}/" if p else phoneme_id


def _either(items: list[str]) -> str:
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " or " + items[-1]


def missing_model_reason(ref: Reference, target: TargetSpec, level: Level) -> Said:
    """What the parent reads when a sound level has no recorded model: what to record, where,
    and the other way out (code `needs_recording`; the English names sounds as /ipa/). A
    target with no sound to record gets `sound_level_no_sound`: use the word level."""
    ids = model_sounds(ref, target)
    if target.process_id and target.process_id in ref.processes:
        what = ref.processes[target.process_id].name
    elif target.phoneme_id:
        what = _ipa(ref, target.phoneme_id)
    else:
        what = "this target"
    target_p = target_param(
        target.kind, target.process_id, target.phoneme_id, target.position, target.in_cluster
    )
    if not ids:
        # A pattern with no `from` sounds (weak syllable deletion, consonant harmony): there is
        # no sound to say on its own, so no recording can make this level run (TASK-42).
        return say(
            "sound_level_no_sound",
            f"{level.capitalize()} level practises one sound said "
            f"{_HOW_SAID.get(level, 'on its own')}, and {what} has no single sound to say: "
            "choose the word level.",
            target=target_p,
            level=level,
            sounds=[],
        )
    sounds = _either([_ipa(ref, p) for p in ids])
    text = (
        f"{level.capitalize()} level for {what} needs your own recording of {sounds} said "
        f"{_HOW_SAID.get(level, 'on its own')}: the computer voice can't say a sound by itself. "
        f"Record one in {RECORDING_PLACE}, or choose the word level."
    )
    return say("needs_recording", text, target=target_p, level=level, sounds=ids)


class SayItItem(BaseModel):
    word_id: str  # a word id, or a RecordedModel.model_id at isolation and syllable level
    label: str  # the word, or what the sound model says ("sss", "see")
    text: str  # what is shown and spoken: the label, or the label in a carrier
    carrier_id: str | None = None
    picture: Picture | None = None
    model_recording_key: str | None = None  # parent recording; None = use TTS


class SayItRound(BaseModel):
    activity_id: Literal["say_it"] = "say_it"
    target_id: str
    level: Level
    items: list[SayItItem]


def carriers_for(ctx: RoundContext, level: Level) -> list[Carrier]:
    """Carriers of this level without competing sounds.

    If every carrier competes, the ones with the fewest competing sounds are used rather than
    dropping the level.
    """
    compete = competing_sounds(ctx.ref, ctx.target.process_id, ctx.target.phoneme_id)
    of_level = sorted(
        (c for c in ctx.ref.carriers.values() if c.level == level), key=lambda c: c.id
    )
    if not of_level:
        return []
    clashes = {c.id: len(c.phonemes & compete) for c in of_level}
    best = min(clashes.values())
    return [c for c in of_level if clashes[c.id] == best]


@register_activity
class SayItBuilder(RoundBuilder):
    id = "say_it"
    levels = frozenset({"isolation", "syllable", "word", "phrase", "sentence"})
    scored = True
    Round = SayItRound

    def runnable_levels(
        self, ref: Reference, target: TargetSpec, models: Sequence[RecordedModel]
    ) -> frozenset[Level]:
        return frozenset(
            lvl
            for lvl in self.levels
            if lvl not in SOUND_LEVELS or sound_models(ref, target, models, lvl)
        )

    def why_not(self, ctx: RoundContext) -> Said | None:
        if ctx.level in SOUND_LEVELS and not self.can_build(ctx):
            return missing_model_reason(ctx.ref, ctx.target, ctx.level)
        if reason := super().why_not(ctx):
            return reason
        if ctx.level not in SOUND_LEVELS and not any(ctx.bank.is_picturable(w) for w in ctx.words):
            return say("no_picturable_words", "no picturable words")
        return None

    def build(self, ctx: RoundContext) -> SayItRound:
        # The planner asks why_not first; if a caller doesn't, the error still carries the
        # parent-facing reason, never engine wording (TASK-42).
        if reason := self.why_not(ctx):
            raise ActivityError(reason)
        if ctx.level in SOUND_LEVELS:
            models = sound_models(ctx.ref, ctx.target, ctx.recorded_models, ctx.level)
            ordered = order_items(
                models,
                word_ids=lambda m: [m.model_id],
                in_interests=lambda m: False,
                recent=ctx.recent_attempts,
                rng=ctx.rng,
            )
            items = [
                SayItItem(
                    word_id=m.model_id,
                    label=m.label or m.phoneme_id or "",
                    text=m.label or m.phoneme_id or "",
                    model_recording_key=m.recording_key,
                )
                for m in take(ordered, ctx.item_count)
            ]
            return SayItRound(target_id=ctx.target.id, level=ctx.level, items=items)

        words = [w for w in ctx.words if ctx.bank.is_picturable(w)]
        ordered = order_items(
            words,
            word_ids=lambda w: [w.id],
            in_interests=lambda w: interest_rank(w, ctx.interests) == 0,
            recent=ctx.recent_attempts,
            rng=ctx.rng,
        )
        word_models = {
            m.word_id: m.recording_key
            for m in ctx.recorded_models
            if m.level == "word" and m.word_id
        }
        carriers = carriers_for(ctx, ctx.level) if ctx.level in ("phrase", "sentence") else []
        items: list[SayItItem] = []
        for i, word in enumerate(take(ordered, ctx.item_count)):
            carrier = (
                carriers[(i + ctx.rng.randrange(len(carriers))) % len(carriers)]
                if (carriers)
                else None
            )
            text = carrier.template.replace(CARRIER_BLANK, word.word) if carrier else word.word
            items.append(
                SayItItem(
                    word_id=word.id,
                    label=word.word,
                    text=text,
                    carrier_id=carrier.id if carrier else None,
                    picture=ctx.bank.picture(word),
                    model_recording_key=word_models.get(word.id),
                )
            )
        return SayItRound(target_id=ctx.target.id, level=ctx.level, items=items)
