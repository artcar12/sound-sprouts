"""Listening, or auditory bombardment (SPEC.md 9.3): target words with pictures, played one
after another. No production and no scoring.

The child only listens, so the round is the target's words at any level: a target practised at
phrase level, or at isolation with a recorded model, still hears its words. Because it practises
no level, listening does not make a level runnable for an approach (`children.supported_levels`
counts scored activities only). Each word logs one attempt with `result = null` (an exposure),
which counts toward neither the attempt goal, `reward_every` nor accuracy (SPEC 10, 11).
"""

from typing import Literal

from pydantic import BaseModel

from app.engine.activities.registry import (
    ActivityError,
    RoundBuilder,
    RoundContext,
    register_activity,
)
from app.engine.selection import interest_rank, order_items, take
from app.messages import Said, say
from app.pictures import Picture
from app.reference.models import Level

ALL_LEVELS: frozenset[Level] = frozenset({"isolation", "syllable", "word", "phrase", "sentence"})


class ListeningItem(BaseModel):
    word_id: str
    word: str
    picture: Picture
    model_recording_key: str | None = None  # parent recording of the word; None = use TTS


class ListeningRound(BaseModel):
    activity_id: Literal["listening"] = "listening"
    target_id: str
    level: Level  # the target's level, logged on each exposure; the words are always words
    items: list[ListeningItem]


@register_activity
class ListeningBuilder(RoundBuilder):
    id = "listening"
    levels = ALL_LEVELS
    scored = False
    Round = ListeningRound

    def why_not(self, ctx: RoundContext) -> Said | None:
        if not any(ctx.bank.is_picturable(w) for w in ctx.words):
            return say("no_picturable_words", "no picturable words")
        return None

    def build(self, ctx: RoundContext) -> ListeningRound:
        words = [w for w in ctx.words if ctx.bank.is_picturable(w)]
        if not words:
            raise ActivityError(f"target {ctx.target.id!r} has no picturable words")
        ordered = order_items(
            words,
            word_ids=lambda w: [w.id],
            in_interests=lambda w: interest_rank(w, ctx.interests) == 0,
            recent=ctx.recent_attempts,
            rng=ctx.rng,
        )
        recordings = {
            m.word_id: m.recording_key
            for m in ctx.recorded_models
            if m.level == "word" and m.word_id
        }
        # A bombardment list names each word once: never more items than distinct words.
        items = []
        for word in take(ordered, min(ctx.item_count, len(ordered))):
            picture = ctx.bank.picture(word)
            assert picture is not None  # picturable
            items.append(
                ListeningItem(
                    word_id=word.id,
                    word=word.word,
                    picture=picture,
                    model_recording_key=recordings.get(word.id),
                )
            )
        return ListeningRound(target_id=ctx.target.id, level=ctx.level, items=items)
