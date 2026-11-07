"""Household display settings (SPEC 6, TASK-31): how parent mode looks, per household.

One typed object, stored as JSON in `Household.display_settings`. A key missing from the stored
JSON reads as its default here, so adding a key never needs a data migration: existing
households simply get the default. Keys the code no longer knows are ignored on read and
dropped on the next write.

To add a setting: add a field with a default to `DisplaySettings` and the same field as
`<type> | SkipJsonSchema[None] = None` to `DisplaySettingsPatch`; run `make types`. The frontend
reads the object once per household after sign-in (`web/src/session.tsx`) and the Settings
screen (`web/src/parent/SettingsPage.tsx`) edits it.
"""

from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, field_validator
from pydantic.json_schema import SkipJsonSchema

from app.models import Household

Terms = Literal["plain", "clinical"]
# One-time getting-started tips (TASK-32) that record themselves once seen. A later one-time
# tip is a new value here, not a new key.
WalkthroughStep = Literal["scoring"]
# The parent UI's look (TASK-35.2, SPEC 3.2): soft is the :root default in web/src/styles.css,
# the others are :root[data-style="<id>"] token blocks there.
Style = Literal["soft", "playful", "calm", "plain"]


def _dedupe(steps: list[str]) -> list[str]:
    return list(dict.fromkeys(steps))


class DisplaySettings(BaseModel):
    """The full settings object, as read and returned."""

    model_config = ConfigDict(extra="ignore")

    # SLP review labels (Unreviewed, SLP changed) on reference data in parent mode.
    show_review_badges: bool = False
    # Which names parent mode shows (TASK-34.2): everyday words or clinical terms. Only the
    # display changes; stored ids, the engine and LLM prompts stay clinical.
    terms: Terms = "plain"
    # Getting-started tips (TASK-32): the explaining lines under the next-step prompts and the
    # one-time tips. Off hides them all; the prompts themselves always show.
    walkthrough: bool = True
    # One-time tips already seen. Turning walkthrough back on in Settings clears this list.
    walkthrough_seen: list[WalkthroughStep] = []
    # Which look parent mode uses (TASK-35.2). Kid mode's child-facing look never changes.
    style: Style = "soft"

    @field_validator("style", mode="before")
    @classmethod
    def _known_style(cls, v: Any) -> Any:
        # A stored style this version doesn't know (added later or retired) reads as the default.
        return v if v in get_args(Style) else "soft"

    @field_validator("walkthrough_seen", mode="before")
    @classmethod
    def _known_seen(cls, v: Any) -> Any:
        # A stored step id this version doesn't know (a retired tip) is dropped on read, like a
        # retired key, rather than breaking every read.
        if not isinstance(v, list):
            return []
        return _dedupe([s for s in v if s in get_args(WalkthroughStep)])


class DisplaySettingsPatch(BaseModel):
    """A partial update: only the keys sent change. Unknown keys and nulls are refused (422)."""

    model_config = ConfigDict(extra="forbid")

    # `SkipJsonSchema[None]` keeps the OpenAPI schema (and so the TypeScript type) an optional
    # non-null field; the None default only marks a key as not sent.

    show_review_badges: bool | SkipJsonSchema[None] = None
    terms: Terms | SkipJsonSchema[None] = None
    walkthrough: bool | SkipJsonSchema[None] = None
    # Replaces the whole list (the client sends the list it wants); unknown step ids are refused.
    walkthrough_seen: list[WalkthroughStep] | SkipJsonSchema[None] = None
    style: Style | SkipJsonSchema[None] = None

    @field_validator("*", mode="before")
    @classmethod
    def _not_null(cls, v: Any) -> Any:
        if v is None:
            raise ValueError("can't be null; leave the key out to keep the current value")
        return v

    @field_validator("walkthrough_seen", mode="after")
    @classmethod
    def _unique_seen(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else _dedupe(v)


def read_display_settings(household: Household) -> DisplaySettings:
    return DisplaySettings.model_validate(household.display_settings or {})


def apply_display_patch(household: Household, patch: DisplaySettingsPatch) -> DisplaySettings:
    """Merge the sent keys into the household's settings; returns the result."""
    changes = patch.model_dump(exclude_unset=True)
    merged = read_display_settings(household).model_copy(update=changes)
    household.display_settings = merged.model_dump(mode="json")
    return merged
