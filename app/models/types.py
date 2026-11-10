"""Column types and the value sets of the data model (SPEC.md section 6).

`Literal` fields are stored with SQLAlchemy `Enum(native_enum=False)` (a VARCHAR, so Alembic
handles them on SQLite); the API validates the values. Datetimes are stored as naive UTC and
read back as aware UTC.
"""

from datetime import UTC, datetime
from typing import Any, Literal, get_args

from sqlalchemy import JSON, Column, DateTime, Enum, TypeDecorator
from sqlmodel import Field

from app.engine.inputs import AttemptResult, TargetStatus, WordRole

__all__ = [
    "AttemptResult",
    "AttemptScorer",
    "AuditAction",
    "GoalSource",
    "GoalStatus",
    "IpaSource",
    "LevelChangeReason",
    "MediaKind",
    "MembershipRole",
    "ProbeKind",
    "SettingsSource",
    "SuggestionKind",
    "SuggestionStatus",
    "TargetStatus",
    "UTCDateTime",
    "WordRole",
]

MembershipRole = Literal["owner", "member"]
SettingsSource = Literal["age_default", "custom"]
# lists = pick from lists; slp_text, confusion and intelligibility are the LLM sources (SPEC 8).
GoalSource = Literal["lists", "slp_text", "confusion", "intelligibility"]
GoalStatus = Literal["draft", "approved", "archived"]
# Where a household word's transcription came from (SPEC 5.4): the CMUdict file, or the parent
# (an assistant suggestion they checked, or sounds they picked).
IpaSource = Literal["dictionary", "parent"]
AttemptScorer = Literal["parent", "auto"]
# manual: parent override (SPEC 11); approach_change: SPEC 7; scheduler: an approved suggestion
# (SPEC 11). A Cycles rotation changes no level and logs none.
LevelChangeReason = Literal["manual", "approach_change", "scheduler"]
# What the audit log records (SPEC 18, TASK-36): exports, deletes, retention changes
# and household membership changes (TASK-46).
AuditAction = Literal[
    "export_child",
    "export_household",
    "delete_child",
    "delete_household",
    "retention_change",
    "add_member",
]
MediaKind = Literal["word_recording", "picture", "attempt_recording", "confusion_audio", "probe"]
ProbeKind = Literal["naming", "free_speech"]
SuggestionKind = Literal["level_up", "step_back", "resolved", "mention_to_slp"]
# stale: closed by the app because the target changed since, or a newer suggestion replaced it
# (SPEC 11, TASK-13).
SuggestionStatus = Literal["open", "approved", "dismissed", "stale"]


class UTCDateTime(TypeDecorator):
    """Naive UTC in the database, aware UTC in Python."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime: use an aware UTC datetime")
        return value.astimezone(UTC).replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        return None if value is None else value.replace(tzinfo=UTC)


def enum_field(literal: Any, *, nullable: bool = False, default: Any = ..., **kw: Any) -> Any:
    """A Field stored as Enum(native_enum=False) over a Literal's values."""
    values = get_args(literal)
    column = Column(
        Enum(*values, native_enum=False, length=max(len(v) for v in values)),
        nullable=nullable,
        **kw,
    )
    if default is ...:
        return Field(sa_column=column)
    return Field(default=default, sa_column=column)


def json_field(*, default_factory: Any = dict, nullable: bool = False) -> Any:
    if default_factory is None:
        return Field(default=None, sa_column=Column(JSON, nullable=nullable))
    return Field(default_factory=default_factory, sa_column=Column(JSON, nullable=nullable))


def time_field(*, nullable: bool = False, index: bool = False) -> Any:
    if nullable:
        return Field(default=None, sa_column=Column(UTCDateTime(), nullable=True, index=index))
    return Field(sa_column=Column(UTCDateTime(), nullable=False, index=index))
