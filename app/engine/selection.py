"""Choosing which words come next (SPEC 7 and 9).

Order: words not used recently first (and among recently used, the longest ago first), then
words in the child's interest categories, then a shuffle so sessions vary. When a round needs
more items than there are words, the order repeats.
"""

import random
from collections.abc import Callable, Iterable, Sequence

from app.engine.inputs import RecentAttempt
from app.reference.models import Word


def interest_rank(word: Word, interests: Iterable[str]) -> int:
    """0 when the word is in one of the child's interest categories, else 1."""
    wanted = {i.strip().lower() for i in interests}
    return 0 if any(c.lower() in wanted for c in word.categories) else 1


def recency(recent: Sequence[RecentAttempt]) -> dict[str, int]:
    """word id -> how many attempts ago it was last used (0 = the latest attempt)."""
    out: dict[str, int] = {}
    for i, attempt in enumerate(recent):
        out.setdefault(attempt.word_id, i)
    return out


def order_items[T](
    items: Sequence[T],
    *,
    word_ids: Callable[[T], Iterable[str]],
    in_interests: Callable[[T], bool],
    recent: Sequence[RecentAttempt],
    rng: random.Random,
) -> list[T]:
    """Items ordered for use: not recent, then interests, then random."""
    last = recency(recent)
    big = len(recent) + 1

    def key(item: T) -> tuple[int, int, float]:
        ago = min((last.get(w, big) for w in word_ids(item)), default=big)
        # Never used (ago == big) sorts first; otherwise the longest ago first.
        recent_rank = 0 if ago == big else big - ago
        return (recent_rank, 0 if in_interests(item) else 1, rng.random())

    return sorted(items, key=key)


def take[T](ordered: Sequence[T], count: int) -> list[T]:
    """The first `count` items, cycling through the order when there are fewer."""
    if not ordered or count <= 0:
        return []
    return [ordered[i % len(ordered)] for i in range(count)]
