"""Emoji pictures: picture keys of the form `emoji:<emoji>`."""

from app.pictures.base import Picture

EMOJI_PREFIX = "emoji:"


class EmojiPictureProvider:
    def resolve(self, picture_key: str, *, word_id: str | None = None) -> Picture | None:
        if not picture_key.startswith(EMOJI_PREFIX):
            return None
        value = picture_key.removeprefix(EMOJI_PREFIX).strip()
        # An emoji is never plain ASCII; this catches typos like "emoji:" or "emoji:cat".
        if not value or value.isascii():
            return None
        return Picture(kind="emoji", value=value)
