"""Choosing which words come next (SPEC 7 and 9).

Order: words not used in the last `RECENT_WINDOW` attempts come first, interest words first
among them, then the least recently used, then a shuffle so sessions vary. Words used inside
the window come after, the longest ago first. Use older than the window counts as fresh, so a
dinosaur fan keeps getting dinosaur words first once every word has been used (SPEC 7). When a
round needs more items than there are words, the order repeats.

Callers pass the child's recent attempts newest first; at least `RECENT_WINDOW` of them, more
only sharpens the least-recently-used tie-break.
"""

import random
from collections.abc import Callable, Iterable, Sequence

from app.engine.inputs import RecentAttempt
from app.reference.models import Word

# Attempts (across the child's targets) inside which a word counts as recently used.
RECENT_WINDOW = 10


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
    """Items ordered for use: fresh, then interests, then least recent, then random."""
    last = recency(recent)
    never = max(len(recent), RECENT_WINDOW) + 1  # never used: older than anything in `recent`

    def key(item: T) -> tuple[int, int, int, int, float]:
        ago = min((last.get(w, never) for w in word_ids(item)), default=never)
        if ago < RECENT_WINDOW:
            # Recently used: after every fresh item, the longest ago first.
            return (1, -ago, 0, 0, rng.random())
        return (0, 0, 0 if in_interests(item) else 1, -ago, rng.random())

    return sorted(items, key=key)


def take[T](ordered: Sequence[T], count: int) -> list[T]:
    """The first `count` items, cycling through the order when there are fewer."""
    if not ordered or count <= 0:
        return []
    return [ordered[i % len(ordered)] for i in range(count)]
