"""household, user and child ids are never reused

Revision ID: a8c2e4f6b1d3
Revises: f5a1c7e3d9b2
Create Date: 2026-11-09 16:00:00.000000

TASK-36 fix round 1 (SPEC 6, 18): the audit log keeps household, user and child ids after
those rows are deleted, but a plain SQLite `INTEGER PRIMARY KEY` hands the highest deleted id to
the next row, so a new household would inherit a deleted household's `delete_household` event,
and a new child or user would be named on events about a deleted one. The three tables are
rebuilt with AUTOINCREMENT, which keeps the highest id ever used in `sqlite_sequence`.

The rebuild copies every row with its id, which sets each table's sequence to its current
highest id. Ids above that were deleted before this migration; the ones the audit log still
names are known, so the sequence is raised past them too.

Rebuilding drops the old tables, which is safe only because migrations/env.py turns foreign
keys off for the run (otherwise the DROP would cascade to every child-scoped table). The
previous release reads and writes the rebuilt tables unchanged, so it stays compatible for one
deploy. The downgrade rebuilds them without AUTOINCREMENT.
"""

from collections.abc import Sequence

from alembic import op
from sqlalchemy import text

revision: str = "a8c2e4f6b1d3"
down_revision: str | None = "f5a1c7e3d9b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("household", "user", "child")

# The highest id of each table that the audit log names.
AUDITED_IDS = {
    "household": "SELECT max(household_id) FROM audit_event",
    "user": "SELECT max(user_id) FROM audit_event",
    "child": (
        "SELECT max(target_id) FROM audit_event WHERE action IN ('export_child', 'delete_child')"
    ),
}


def _rebuild(autoincrement: bool) -> None:
    for table in TABLES:
        with op.batch_alter_table(
            table, recreate="always", table_kwargs={"sqlite_autoincrement": autoincrement}
        ):
            pass


def upgrade() -> None:
    _rebuild(autoincrement=True)
    conn = op.get_bind()
    for table, query in AUDITED_IDS.items():
        audited = conn.execute(text(query)).scalar()
        if audited is None:
            continue
        seq = conn.execute(
            text("SELECT seq FROM sqlite_sequence WHERE name = :t"), {"t": table}
        ).scalar()
        if seq is None:
            conn.execute(
                text("INSERT INTO sqlite_sequence (name, seq) VALUES (:t, :s)"),
                {"t": table, "s": audited},
            )
        elif audited > seq:
            conn.execute(
                text("UPDATE sqlite_sequence SET seq = :s WHERE name = :t"),
                {"t": table, "s": audited},
            )


def downgrade() -> None:
    _rebuild(autoincrement=False)
