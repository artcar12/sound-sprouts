"""SQLModel tables: every entity of SPEC.md section 6, plus three support tables.

Support tables the ER diagram leaves implicit (SPEC 1.9): `auth_session` (server-side login
sessions, SPEC 18), `media_file` (every stored file and its owning household; the media
endpoint serves only keys listed here) and `picture_upload` (a household's picture for a word).

Reference ids (phoneme, process, word, approach, activity) are plain strings into the YAML; the
startup check in `app.models.integrity` reports rows whose ids no longer resolve. Nothing here
stores an age or an age-norm flag: ages come from `Child.dob`, flags are recomputed on display.
Stage 2 to 4 tables (confusion analysis, probes, ratings, suggestions) exist with no routes
yet; confusion entries have routes in `app.api.confusion` (TASK-9).
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, Column, String, Text, UniqueConstraint, false, text, true
from sqlmodel import Field, SQLModel

from app.llm.redact import RedactionKind
from app.models.types import (
    AttemptResult,
    AttemptScorer,
    AuditAction,
    GoalSource,
    GoalStatus,
    IpaSource,
    LevelChangeReason,
    MediaKind,
    MembershipRole,
    ProbeKind,
    SettingsSource,
    SuggestionKind,
    SuggestionStatus,
    TargetStatus,
    WordRole,
    enum_field,
    json_field,
    time_field,
)
from app.reference.models import Level, Position, TargetKind

# --- Households, users, auth ------------------------------------------------------------------


# Household, user and child ids are never reused (SQLite AUTOINCREMENT, SPEC 6): the audit log
# keeps these ids after their rows are deleted, and a reused id would hand a deleted household's
# events to a new household, or name a deleted child or user after whoever got the id next.
NEVER_REUSED_IDS: dict[str, Any] = {"sqlite_autoincrement": True}


class Household(SQLModel, table=True):
    __table_args__ = NEVER_REUSED_IDS

    id: int | None = Field(default=None, primary_key=True)
    name: str
    settings: dict[str, Any] = json_field()
    # Parent-mode display preferences (`app.display_settings.DisplaySettings`); missing keys
    # read as their defaults, so existing rows hold `{}` (SPEC 6, TASK-31).
    display_settings: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSON, nullable=False, server_default=text("'{}'")),
    )


class User(SQLModel, table=True):
    __tablename__ = "user"
    __table_args__ = NEVER_REUSED_IDS

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(unique=True, index=True)  # stored lower-cased
    password_hash: str
    # The app intro has been finished or skipped (SPEC 18, TASK-50). Per login, not per
    # household or device: it shows once at this user's first sign-in, and Settings can reset it.
    intro_seen: bool = Field(
        default=False, sa_column=Column(Boolean, nullable=False, server_default=false())
    )


class AuditEvent(SQLModel, table=True):
    """Who exported or deleted what, and when (SPEC 18, TASK-36). Ids, an action and a time,
    never content. `household_id` and `user_id` are plain numbers, not foreign keys: the event
    of a household delete outlives the household and its users, and is the one row left."""

    __tablename__ = "audit_event"

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(index=True)
    user_id: int
    action: AuditAction = enum_field(AuditAction)
    # The child for a child export or delete; the household otherwise.
    target_id: int
    # A retention change's new window (`keep`, `30_days`, ...); null for every other action.
    detail: str | None = Field(default=None, max_length=20)
    created_at: datetime = time_field()


class Membership(SQLModel, table=True):
    user_id: int = Field(foreign_key="user.id", primary_key=True, ondelete="CASCADE")
    household_id: int = Field(
        foreign_key="household.id", primary_key=True, ondelete="CASCADE", index=True
    )
    role: MembershipRole = enum_field(MembershipRole)


class AuthSession(SQLModel, table=True):
    """A login. The cookie carries a random token; only its SHA-256 is stored here."""

    __tablename__ = "auth_session"

    id: str = Field(primary_key=True)  # sha256 hex of the cookie token
    user_id: int = Field(foreign_key="user.id", index=True, ondelete="CASCADE")
    created_at: datetime = time_field()
    expires_at: datetime = time_field()


# --- Children and household content -----------------------------------------------------------


class Child(SQLModel, table=True):
    __table_args__ = NEVER_REUSED_IDS

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    name: str
    # Other names the child goes by; the redactor strips them with the name (SPEC 16).
    nicknames: list[str] = Field(
        default_factory=list, sa_column=Column(JSON, nullable=False, server_default="[]")
    )
    dob: date
    interests: list[str] = json_field(default_factory=list)
    approach_id: str
    settings: dict[str, Any] = json_field()  # ChildSettings
    settings_source: SettingsSource = enum_field(SettingsSource)
    # The age band (`band_key`) the settings were last copied from or offered for. When the
    # child's current band differs, the API offers the new defaults (SPEC 7). A band label,
    # not an age.
    settings_band: str
    # The band an age_default child's settings were automatically moved from, until the parent
    # acknowledges the move (SPEC 7). A band label, not an age.
    settings_moved_from: str | None = None
    scheduler_state: dict[str, Any] = json_field()
    # Auto-assist scoring opt-in (SPEC 15). Not part of `settings`: those are copied from age
    # bands, and a band move must never switch this on or off.
    auto_assist: bool = Field(
        default=False, sa_column=Column(Boolean, nullable=False, server_default=false())
    )
    # Whether tries may be recorded (SPEC 15, 18; TASK-36). Off: the recording upload refuses
    # and kid mode records nothing. Not part of `settings`, for the same reason as auto_assist.
    record_attempts: bool = Field(
        default=True, sa_column=Column(Boolean, nullable=False, server_default=true())
    )
    # Kid mode's color scheme, picked by the parent (SPEC 6, 10; TASK-51): `theme` (the colors
    # of the child's interest theme) or a pastel scheme id. A plain string, not an enum, so a
    # value a later release removes reads as `theme` instead of failing. Not part of
    # `settings`: a band move must never change it.
    kid_colors: str = Field(
        default="theme",
        sa_column=Column(String(20), nullable=False, server_default="theme"),
    )


class RedactionTerm(SQLModel, table=True):
    """An entry of the household's redaction list (SLP name, clinic, school, siblings): text
    the redactor replaces before pasted SLP text goes to the LLM (SPEC 16)."""

    __tablename__ = "redaction_term"

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    kind: RedactionKind = enum_field(RedactionKind)
    text: str


class HouseholdWord(SQLModel, table=True):
    """A word a household adds (SPEC 5.4, TASK-15); `hw:<id>` in word ids.

    `picture_key` is an `emoji:` key or "" (no picture of its own; an upload for `hw:<id>` in
    PICTURE_UPLOAD still resolves). A deleted word that attempts, archived targets or other
    history still name keeps its row with `deleted_at` set, so its id stays valid; it is out of
    the bank, the lists and every new word list (SPEC 5.4 delete rule)."""

    __tablename__ = "household_word"

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    word: str
    ipa: list[list[str]] = json_field(default_factory=list)
    ipa_source: IpaSource = enum_field(IpaSource, default="parent", server_default=text("'parent'"))
    picture_key: str
    categories: list[str] = json_field(default_factory=list)
    min_age_months: int | None = None
    deleted_at: datetime | None = time_field(nullable=True)


class MediaFile(SQLModel, table=True):
    """Every stored file. Files live at MEDIA_DIR/<household_id>/<key>; the key is random.
    Owned by a household; a child's attempt recording also names the child."""

    __tablename__ = "media_file"

    key: str = Field(primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    kind: MediaKind = enum_field(MediaKind)
    content_type: str
    size: int
    created_at: datetime = time_field()
    # The child whose session an `attempt_recording` was uploaded through (SPEC 15, 18), set
    # whether or not an attempt ever names it, so deleting the child removes it; null for every
    # other kind. The database cascade drops the row, but `delete_child` removes the files.
    child_id: int | None = Field(
        default=None, foreign_key="child.id", index=True, nullable=True, ondelete="CASCADE"
    )


class WordRecording(SQLModel, table=True):
    """A parent's recorded model for a word, or an isolation/syllable model
    (`word_id` = `model:<level>:<phoneme_id>:<label>`)."""

    __tablename__ = "word_recording"

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    word_id: str = Field(index=True)
    recording_key: str = Field(foreign_key="media_file.key", ondelete="CASCADE")
    created_at: datetime = time_field()


class PictureUpload(SQLModel, table=True):
    """A household's picture for a word; resolves before the word's own picture key."""

    __tablename__ = "picture_upload"
    __table_args__ = (UniqueConstraint("household_id", "word_id"),)

    id: int | None = Field(default=None, primary_key=True)
    household_id: int = Field(foreign_key="household.id", index=True, ondelete="CASCADE")
    word_id: str
    media_key: str = Field(foreign_key="media_file.key", ondelete="CASCADE")
    created_at: datetime = time_field()


# --- Goals and targets -------------------------------------------------------------------------


class Goal(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    source: GoalSource = enum_field(GoalSource)
    input_text: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    # The draft as reviewed: targets and word lists, never age-norm flags (SPEC 8).
    proposal: dict[str, Any] = json_field()
    status: GoalStatus = enum_field(GoalStatus)
    created_at: datetime = time_field()
    approved_at: datetime | None = time_field(nullable=True)


class Target(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    goal_id: int | None = Field(default=None, foreign_key="goal.id", ondelete="SET NULL")
    kind: TargetKind = enum_field(TargetKind)
    process_id: str | None = None
    phoneme_id: str | None = None
    position: Position | None = enum_field(Position, nullable=True, default=None)
    in_cluster: bool | None = None  # true clusters only, false singletons only, null either
    level: Level = enum_field(Level)
    status: TargetStatus = enum_field(TargetStatus)
    scheduler_state: dict[str, Any] = json_field()


class TargetWord(SQLModel, table=True):
    __tablename__ = "target_word"

    id: int | None = Field(default=None, primary_key=True)
    target_id: int = Field(foreign_key="target.id", index=True, ondelete="CASCADE")
    word_id: str
    role: WordRole = enum_field(WordRole)
    pair_set_id: str | None = None


class LevelChange(SQLModel, table=True):
    """A level or status change. `from_status`/`to_status` are set when the status changed."""

    __tablename__ = "level_change"

    id: int | None = Field(default=None, primary_key=True)
    target_id: int = Field(foreign_key="target.id", index=True, ondelete="CASCADE")
    from_level: Level = enum_field(Level)
    to_level: Level = enum_field(Level)
    from_status: TargetStatus | None = enum_field(TargetStatus, nullable=True, default=None)
    to_status: TargetStatus | None = enum_field(TargetStatus, nullable=True, default=None)
    reason: LevelChangeReason = enum_field(LevelChangeReason)
    at: datetime = time_field()


# --- Sessions and attempts ---------------------------------------------------------------------


class PracticeSession(SQLModel, table=True):
    __tablename__ = "session"

    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    started_at: datetime = time_field()
    ended_at: datetime | None = time_field(nullable=True)
    plan: dict[str, Any] = json_field()  # SessionPlan plus the rounds served


class Attempt(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    client_id: uuid.UUID = Field(unique=True)  # generated on the client; retries never double-log
    session_id: int = Field(foreign_key="session.id", index=True, ondelete="CASCADE")
    target_id: int | None = Field(
        default=None, foreign_key="target.id", index=True, ondelete="SET NULL"
    )
    word_id: str
    activity_id: str
    level: Level | None = enum_field(Level, nullable=True, default=None)
    heard_word_id: str | None = None
    result: AttemptResult | None = enum_field(AttemptResult, nullable=True, default=None)
    error_process_id: str | None = None  # a process id, "distortion" or "other"
    scorer: AttemptScorer | None = enum_field(AttemptScorer, nullable=True, default=None)
    auto_suggestion: dict[str, Any] | None = json_field(default_factory=None, nullable=True)
    recording_key: str | None = None
    created_at: datetime = time_field(index=True)


# --- Stage 2 to 4 (tables only) ----------------------------------------------------------------


class ConfusionEntry(SQLModel, table=True):
    __tablename__ = "confusion_entry"

    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    meant: str
    heard: str
    audio_key: str | None = None
    created_at: datetime = time_field()


class ConfusionAnalysis(SQLModel, table=True):
    __tablename__ = "confusion_analysis"

    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    entry_ids: list[int] = json_field(default_factory=list)
    result: dict[str, Any] = json_field()
    created_at: datetime = time_field()


class IntelligibilityProbe(SQLModel, table=True):
    __tablename__ = "intelligibility_probe"

    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    kind: ProbeKind = enum_field(ProbeKind)
    recording_key: str | None = None
    items: list[Any] = json_field(default_factory=list)
    rater_token: str | None = Field(default=None, unique=True)
    rater_token_expires: datetime | None = time_field(nullable=True)
    recorded_at: datetime = time_field()


class ProbeRating(SQLModel, table=True):
    __tablename__ = "probe_rating"

    id: int | None = Field(default=None, primary_key=True)
    probe_id: int = Field(foreign_key="intelligibility_probe.id", index=True, ondelete="CASCADE")
    rater_relation: str
    words_total: int
    words_understood: int
    items: list[Any] = json_field(default_factory=list)
    rated_at: datetime = time_field()


class Suggestion(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    child_id: int = Field(foreign_key="child.id", index=True, ondelete="CASCADE")
    target_id: int | None = Field(
        default=None, foreign_key="target.id", index=True, ondelete="CASCADE"
    )
    kind: SuggestionKind = enum_field(SuggestionKind)
    detail: dict[str, Any] = json_field()
    status: SuggestionStatus = enum_field(SuggestionStatus)
    created_at: datetime = time_field()
    resolved_at: datetime | None = time_field(nullable=True)
