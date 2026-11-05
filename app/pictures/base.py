"""PictureProvider protocol and the provider chain."""

from collections.abc import Sequence
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict


class Picture(BaseModel):
    """A resolved picture. `kind` tells the frontend how to draw `value`.

    emoji: `value` is the emoji itself. upload: `value` is a media key, served through the
    media endpoint (SPEC 18), never a file path.
    """

    model_config = ConfigDict(frozen=True)

    kind: Literal["emoji", "upload"]
    value: str


class PictureProvider(Protocol):
    """Resolves a picture key to a picture, or None if this provider can't.

    `word_id` lets a provider find a picture stored per word rather than per key (a parent's
    upload for a seed word overrides its emoji); providers that don't need it ignore it.
    """

    def resolve(self, picture_key: str, *, word_id: str | None = None) -> Picture | None: ...


class PictureChain:
    """Tries each provider in order and returns the first picture found."""

    def __init__(self, providers: Sequence[PictureProvider]) -> None:
        self.providers = tuple(providers)

    def resolve(self, picture_key: str, *, word_id: str | None = None) -> Picture | None:
        for provider in self.providers:
            picture = provider.resolve(picture_key, word_id=word_id)
            if picture is not None:
                return picture
        return None


def default_chain(uploads: PictureProvider | None = None) -> PictureChain:
    """The Stage 1 chain: the household's uploads first (when given), then emoji.

    `uploads` is the slot for TASK-4's per-household upload provider.
    """
    from app.pictures.emoji import EmojiPictureProvider

    providers: list[PictureProvider] = [uploads] if uploads is not None else []
    providers.append(EmojiPictureProvider())
    return PictureChain(providers)
