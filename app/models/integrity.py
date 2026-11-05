"""Startup check: database rows whose reference ids no longer exist in the YAML (AC10, SPEC 6).

Reference ids are strings, not foreign keys, so a word, process or approach removed from
content/ leaves rows pointing nowhere. The app logs each one at startup (it still starts: the
parent may need the app to fix them). Word ids may also be:

- `hw:<id>`: a household word, which must exist in the row's own household;
- `model:<level>:<phoneme_id>:<label>`: an isolation or syllable model, whose level must be
  isolation or syllable and whose phoneme must exist.

Derived pair ids (`derived:<process>:<word_a>:<word_b>`) need the process and both words.
Draft goal proposals are not checked: they are re-validated when edited or approved.
"""

import logging
from dataclasses import dataclass

from sqlalchemy.exc import OperationalError
from sqlmodel import Session, select

from app.engine.activities import NOT_YET_IMPLEMENTED, activities
from app.household_data import HW_PREFIX, MODEL_PREFIX, parse_hw_id, parse_model_id
from app.models import (
    Attempt,
    Child,
    HouseholdWord,
    PictureUpload,
    PracticeSession,
    Target,
    TargetWord,
    WordRecording,
)
from app.reference import Reference

log = logging.getLogger(__name__)

ERROR_TYPES = frozenset({"distortion", "other"})  # SPEC 10: besides process ids


@dataclass(frozen=True)
class DanglingId:
    table: str
    row_id: int
    column: str
    value: str


class _Checker:
    def __init__(self, db: Session, ref: Reference) -> None:
        self.ref = ref
        self.hw = {(h, i) for h, i in db.exec(select(HouseholdWord.household_id, HouseholdWord.id))}
        self.found: list[DanglingId] = []

    def word_ok(self, word_id: str, household_id: int) -> bool:
        if word_id.startswith(HW_PREFIX):
            hw = parse_hw_id(word_id)
            return hw is not None and (household_id, hw) in self.hw
        if word_id.startswith(MODEL_PREFIX):
            parsed = parse_model_id(word_id)
            return parsed is not None and parsed[1] in self.ref.phonemes
        return word_id in self.ref.words

    def pair_ok(self, pair_id: str, household_id: int) -> bool:
        if pair_id in self.ref.pairs:
            return True
        parts = pair_id.split(":")
        if len(parts) < 4 or parts[0] != "derived" or parts[1] not in self.ref.processes:
            return False
        words = parts[2:]
        # Word ids may contain ":" (hw:3), so try every split into word_a and word_b.
        return any(
            self.word_ok(":".join(words[:i]), household_id)
            and self.word_ok(":".join(words[i:]), household_id)
            for i in range(1, len(words))
        )

    def check(self, table: str, row_id: int | None, column: str, value: str | None, ok: bool):
        if value is not None and not ok:
            self.found.append(DanglingId(table, row_id or 0, column, value))


def find_dangling_ids(db: Session, ref: Reference) -> list[DanglingId]:
    c = _Checker(db, ref)
    known_activities = set(activities()) | NOT_YET_IMPLEMENTED
    processes = ref.processes

    for child in db.exec(select(Child)):
        c.check(
            "child", child.id, "approach_id", child.approach_id, child.approach_id in ref.approaches
        )

    for t in db.exec(select(Target)):
        c.check("target", t.id, "process_id", t.process_id, t.process_id in processes)
        c.check("target", t.id, "phoneme_id", t.phoneme_id, t.phoneme_id in ref.phonemes)

    rows = db.exec(
        select(TargetWord, Child.household_id)
        .join(Target, Target.id == TargetWord.target_id)  # type: ignore[arg-type]
        .join(Child, Child.id == Target.child_id)  # type: ignore[arg-type]
    )
    for tw, hid in rows:
        c.check("target_word", tw.id, "word_id", tw.word_id, c.word_ok(tw.word_id, hid))
        c.check(
            "target_word",
            tw.id,
            "pair_set_id",
            tw.pair_set_id,
            tw.pair_set_id is not None and c.pair_ok(tw.pair_set_id, hid),
        )

    for wr in db.exec(select(WordRecording)):
        c.check(
            "word_recording", wr.id, "word_id", wr.word_id, c.word_ok(wr.word_id, wr.household_id)
        )

    for pu in db.exec(select(PictureUpload)):
        c.check(
            "picture_upload", pu.id, "word_id", pu.word_id, c.word_ok(pu.word_id, pu.household_id)
        )

    rows = db.exec(
        select(Attempt, Child.household_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)  # type: ignore[arg-type]
        .join(Child, Child.id == PracticeSession.child_id)  # type: ignore[arg-type]
    )
    for a, hid in rows:
        c.check("attempt", a.id, "word_id", a.word_id, c.word_ok(a.word_id, hid))
        c.check(
            "attempt",
            a.id,
            "heard_word_id",
            a.heard_word_id,
            a.heard_word_id is not None and c.word_ok(a.heard_word_id, hid),
        )
        c.check("attempt", a.id, "activity_id", a.activity_id, a.activity_id in known_activities)
        c.check(
            "attempt",
            a.id,
            "error_process_id",
            a.error_process_id,
            a.error_process_id in processes or a.error_process_id in ERROR_TYPES,
        )
    return c.found


def report_dangling_ids(db: Session, ref: Reference) -> list[DanglingId]:
    """Log every dangling id. A database without tables yet (before `make migrate`) has none."""
    try:
        found = find_dangling_ids(db, ref)
    except OperationalError as e:
        log.warning("Reference id check skipped (database not migrated?): %s", e.orig)
        return []
    for d in found:
        log.warning(
            "Dangling reference id: %s row %s, %s = %r is not in the reference data",
            d.table,
            d.row_id,
            d.column,
            d.value,
        )
    return found
