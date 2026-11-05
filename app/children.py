"""Child profiles (SPEC.md section 7) and the mapping from rows to engine inputs.

- Age is computed from DOB whenever it's needed; nothing stores it.
- Settings are copied from the child's age band (`settings_source = age_default`). Editing any
  setting makes them `custom`.
- `settings_band` remembers which band the settings were copied from (or last offered for).
  When the child's current band differs: an `age_default` child follows its band automatically
  (nothing was customised, so nothing is lost) and `settings_moved_from` records the old band
  until the parent acknowledges the move; a `custom` child is only offered the new defaults.
"""

from collections.abc import Iterable
from datetime import date

from sqlmodel import Session, select

from app.engine.activities import get_activity
from app.engine.inputs import (
    ChildProfile,
    ChildSettings,
    TargetSpec,
    TargetWord,
    age_in_months,
    band_for_age,
)
from app.models import Child, Target
from app.models import TargetWord as TargetWordRow
from app.reference import Reference
from app.reference.models import AgeDefaultBand, Approach, Level

LEVEL_ORDER: tuple[Level, ...] = ("isolation", "syllable", "word", "phrase", "sentence")


def band_key(band: AgeDefaultBand) -> str:
    """A stable label for an age band: `to_47`, `to_59`, `open` (the last band)."""
    return "open" if band.max_age_months is None else f"to_{band.max_age_months}"


def child_age(child: Child, today: date) -> int:
    return age_in_months(child.dob, today)


def current_band(ref: Reference, child: Child, today: date) -> AgeDefaultBand:
    return band_for_age(ref.age_defaults, child_age(child, today))


def apply_band(child: Child, band: AgeDefaultBand) -> None:
    child.settings = ChildSettings.from_band(band).model_dump(mode="json")
    child.settings_source = "age_default"
    child.settings_band = band_key(band)


def band_by_key(ref: Reference, key: str | None) -> AgeDefaultBand | None:
    return next((b for b in ref.age_defaults if band_key(b) == key), None)


def band_offer(ref: Reference, child: Child, today: date) -> AgeDefaultBand | None:
    """The new band's defaults to offer a custom child that has crossed into a new band."""
    band = current_band(ref, child, today)
    if child.settings_source == "custom" and band_key(band) != child.settings_band:
        return band
    return None


def refresh_age_defaults(db: Session, ref: Reference, child: Child, today: date) -> None:
    """Move an `age_default` child to its current band's settings. Never touches `custom`."""
    band = current_band(ref, child, today)
    if child.settings_source == "age_default" and band_key(band) != child.settings_band:
        # Keep the first band of an unacknowledged run of moves, so the notice is accurate.
        moved_from = child.settings_moved_from or child.settings_band
        apply_band(child, band)
        child.settings_moved_from = moved_from
        db.add(child)
        db.commit()
        db.refresh(child)


def child_profile(child: Child, today: date) -> ChildProfile:
    return ChildProfile(
        age_months=child_age(child, today),
        interests=tuple(child.interests),
        approach_id=child.approach_id,
        settings=ChildSettings.model_validate(child.settings),
    )


def target_words(db: Session, target_ids: Iterable[int]) -> dict[int, list[TargetWordRow]]:
    ids = list(target_ids)
    out: dict[int, list[TargetWordRow]] = {i: [] for i in ids}
    if not ids:
        return out
    rows = db.exec(
        select(TargetWordRow)
        .where(TargetWordRow.target_id.in_(ids))  # type: ignore[union-attr]
        .order_by(TargetWordRow.id)  # type: ignore[arg-type]
    )
    for r in rows:
        out[r.target_id].append(r)
    return out


def target_spec(target: Target, words: Iterable[TargetWordRow]) -> TargetSpec:
    return TargetSpec(
        id=str(target.id),
        kind=target.kind,
        process_id=target.process_id,
        phoneme_id=target.phoneme_id,
        position=target.position,
        in_cluster=target.in_cluster,
        level=target.level,
        status=target.status,
        words=tuple(
            TargetWord(word_id=w.word_id, role=w.role, pair_set_id=w.pair_set_id) for w in words
        ),
    )


def child_targets(db: Session, child_id: int, *, status: str | None = None) -> list[Target]:
    q = select(Target).where(Target.child_id == child_id)
    if status:
        q = q.where(Target.status == status)
    return list(db.exec(q.order_by(Target.id)))  # type: ignore[arg-type]


def supported_levels(approach: Approach) -> frozenset[Level]:
    """Levels at least one built activity in the approach can run (SPEC 9, 11)."""
    levels: set[Level] = set()
    for activity_id in approach.activities:
        builder = get_activity(activity_id)
        if builder is not None:
            levels |= builder.levels
    return frozenset(levels)


def nearest_supported_level(level: Level, supported: frozenset[Level]) -> Level | None:
    """The level a target moves to when its approach can't run its level (SPEC 7): the next
    lower supported level, else the next higher; None if the approach supports no level."""
    if level in supported:
        return level
    i = LEVEL_ORDER.index(level)
    for lower in reversed(LEVEL_ORDER[:i]):
        if lower in supported:
            return lower
    for higher in LEVEL_ORDER[i + 1 :]:
        if higher in supported:
            return higher
    return None
