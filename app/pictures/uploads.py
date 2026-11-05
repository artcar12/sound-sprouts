"""Parent picture uploads (SPEC.md section 17): the first provider in the Stage 1 chain.

A household's upload for a word (`PICTURE_UPLOAD`, looked up by `word_id`) replaces that word's
own picture, so a seed word with no emoji, or a household word, becomes picturable. A picture
key of the form `upload:<media_key>` resolves when the household owns that media key.
"""

from collections.abc import Mapping

from app.pictures.base import Picture

UPLOAD_PREFIX = "upload:"


class UploadPictureProvider:
    def __init__(self, by_word: Mapping[str, str], media_keys: frozenset[str]) -> None:
        self.by_word = dict(by_word)  # word_id -> media key
        self.media_keys = media_keys  # the household's picture media keys

    def resolve(self, picture_key: str, *, word_id: str | None = None) -> Picture | None:
        if word_id is not None and (key := self.by_word.get(word_id)):
            return Picture(kind="upload", value=key)
        if picture_key.startswith(UPLOAD_PREFIX):
            key = picture_key.removeprefix(UPLOAD_PREFIX)
            if key in self.media_keys:
                return Picture(kind="upload", value=key)
        return None
