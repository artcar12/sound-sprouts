"""Minimal pairs (SPEC.md 9.1): two pictures one sound apart; the parent taps what they heard.

Word level only (the Weiner method works on single words). The intended word is the pair's
`word_a` (the word with the target sound); `word_b` is the word the error makes. The two
pictures are shown in random order. A wrong tap records the pair's process as the error type.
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
from app.reference.models import Contrast, Level, PairSet, Position


class PairWord(BaseModel):
    word_id: str
    word: str
    picture: Picture
    model_recording_key: str | None = None


class MinimalPairsItem(BaseModel):
    pair_set_id: str
    intended_word_id: str
    words: tuple[PairWord, PairWord]  # display order
    contrast: Contrast
    position: Position
    in_cluster: bool
    process_id: str | None  # error type when the parent taps the other word


class MinimalPairsRound(BaseModel):
    activity_id: Literal["minimal_pairs"] = "minimal_pairs"
    target_id: str
    level: Level
    items: list[MinimalPairsItem]


@register_activity
class MinimalPairsBuilder(RoundBuilder):
    id = "minimal_pairs"
    levels = frozenset({"word"})
    scored = True
    Round = MinimalPairsRound

    def _usable(self, ctx: RoundContext) -> list[tuple[PairSet, PairWord, PairWord]]:
        models = {
            m.word_id: m.recording_key
            for m in ctx.recorded_models
            if m.level == "word" and m.word_id
        }
        out = []
        for pair in ctx.pair_sets:
            sides = []
            for word_id in (pair.word_a, pair.word_b):
                word = ctx.bank.get(word_id)
                picture = ctx.bank.picture(word) if word else None
                if word is None or picture is None:
                    break
                sides.append(
                    PairWord(
                        word_id=word.id,
                        word=word.word,
                        picture=picture,
                        model_recording_key=models.get(word.id),
                    )
                )
            else:
                out.append((pair, sides[0], sides[1]))
        return out

    def why_not(self, ctx: RoundContext) -> Said | None:
        if reason := super().why_not(ctx):
            return reason
        if not self._usable(ctx):
            return say("no_pair_pictures", "no pair sets with pictures")
        return None

    def build(self, ctx: RoundContext) -> MinimalPairsRound:
        if not self.can_build(ctx):
            raise ActivityError(f"minimal_pairs runs at word level only, not {ctx.level!r}")
        usable = self._usable(ctx)
        if not usable:
            raise ActivityError(f"target {ctx.target.id!r} has no pair sets with pictures")

        def in_interests(entry: tuple[PairSet, PairWord, PairWord]) -> bool:
            return any(
                (w := ctx.bank.get(side.word_id)) is not None
                and interest_rank(w, ctx.interests) == 0
                for side in entry[1:]
            )

        ordered = order_items(
            usable,
            word_ids=lambda e: [e[0].word_a],
            in_interests=in_interests,
            recent=ctx.recent_attempts,
            rng=ctx.rng,
        )
        items = []
        for pair, a, b in take(ordered, ctx.item_count):
            shown = (a, b) if ctx.rng.random() < 0.5 else (b, a)
            items.append(
                MinimalPairsItem(
                    pair_set_id=pair.id,
                    intended_word_id=pair.word_a,
                    words=shown,
                    contrast=pair.contrast,
                    position=pair.position,
                    in_cluster=pair.in_cluster,
                    process_id=pair.process_id,
                )
            )
        return MinimalPairsRound(target_id=ctx.target.id, level=ctx.level, items=items)
