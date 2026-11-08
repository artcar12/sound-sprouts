"""household_word ipa_source and deleted_at

Revision ID: c4e8a1f2b7d6
Revises: b31d5e7a9c40
Create Date: 2026-11-07 12:00:00.000000

Household words (TASK-15, SPEC 5.4): `ipa_source` says whether the transcription came from the
CMUdict file or from the parent; rows from before this had no add screen, so they were entered by
hand and read as `parent`. `deleted_at` marks a word the parent deleted that history still names,
so its `hw:<id>` stays valid; existing rows are live (null).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.models.types import UTCDateTime

revision: str = "c4e8a1f2b7d6"
down_revision: str | None = "b31d5e7a9c40"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("household_word", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "ipa_source",
                sa.Enum("dictionary", "parent", native_enum=False, length=10),
                nullable=False,
                server_default=sa.text("'parent'"),
            )
        )
        batch_op.add_column(sa.Column("deleted_at", UTCDateTime(), nullable=True))


def downgrade() -> None:
    # Deleted words kept for history become live again: the old schema can't mark them.
    with op.batch_alter_table("household_word", schema=None) as batch_op:
        batch_op.drop_column("deleted_at")
        batch_op.drop_column("ipa_source")
