"""household display_settings

Revision ID: b31d5e7a9c40
Revises: ef2f69dfdd87
Create Date: 2026-11-06 20:00:00.000000

Parent-mode display preferences per household (TASK-31). Existing rows get `{}`, which reads as
every setting's default (review badges off), so no data step is needed.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b31d5e7a9c40"
down_revision: str | None = "ef2f69dfdd87"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("household", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("display_settings", sa.JSON(), nullable=False, server_default=sa.text("'{}'"))
        )


def downgrade() -> None:
    with op.batch_alter_table("household", schema=None) as batch_op:
        batch_op.drop_column("display_settings")
