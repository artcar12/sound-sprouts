"""Picture providers (SPEC.md section 17).

A word's `picture_key` is resolved by a `PictureProvider`. Stage 1 chains two: the household's
parent uploads (TASK-4 implements that provider) and then emoji. A word neither resolves is
unpicturable: it is left out of word lists and pair derivation and listed for the parent.
"""

from app.pictures.base import Picture, PictureChain, PictureProvider, default_chain
from app.pictures.emoji import EMOJI_PREFIX, EmojiPictureProvider

__all__ = [
    "EMOJI_PREFIX",
    "EmojiPictureProvider",
    "Picture",
    "PictureChain",
    "PictureProvider",
    "default_chain",
]
