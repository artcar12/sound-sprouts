"""media_file child_id

Revision ID: e2b6c8d4f1a3
Revises: d7a3f9e1c2b5
Create Date: 2026-11-08 18:00:00.000000

TASK-20 fix round 1 (SPEC 15, 18): an attempt recording names the child whose session it was
uploaded through, so deleting the child removes it even when no attempt ever named it. Existing
attempt recordings that an attempt names get that attempt's session's child; one no attempt
names stays null (nothing tells whose it is; the upload route is new in this release). The
previous release ignores the column, so it stays compatible for one deploy.

Adding the foreign key rebuilds `media_file` (batch mode), and so does the downgrade; that is
safe because migrations/env.py turns foreign keys off for the run (fix round 2, SPEC 19). A
plain `ALTER TABLE ... ADD COLUMN ... REFERENCES child (id) ON DELETE CASCADE` would avoid the
rebuild, but SQLAlchemy's SQLite reflection reads ON DELETE only from table-level FOREIGN KEY
clauses, so the next batch rebuild of `media_file` would quietly drop the cascade.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e2b6c8d4f1a3"
down_revision: str | None = "d7a3f9e1c2b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("media_file", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "child_id",
                sa.Integer(),
                sa.ForeignKey("child.id", name="fk_media_file_child_id_child", ondelete="CASCADE"),
                nullable=True,
            )
        )
        batch_op.create_index(batch_op.f("ix_media_file_child_id"), ["child_id"], unique=False)
    op.execute(
        "UPDATE media_file SET child_id = ("
        " SELECT session.child_id FROM attempt JOIN session ON session.id = attempt.session_id"
        " WHERE attempt.recording_key = media_file.key LIMIT 1"
        ") WHERE kind = 'attempt_recording'"
    )


def downgrade() -> None:
    with op.batch_alter_table("media_file", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_media_file_child_id"))
        batch_op.drop_column("child_id")
