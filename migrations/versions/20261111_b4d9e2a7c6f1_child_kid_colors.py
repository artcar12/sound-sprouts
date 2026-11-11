"""child kid_colors

Revision ID: b4d9e2a7c6f1
Revises: a8c2e4f6b1d3
Create Date: 2026-11-11 17:00:00.000000

TASK-51 (SPEC 6, 10): the per-child kid-mode color scheme the parent picks. Every existing child
gets `theme`, the colors of their interest theme, which is what kid mode showed before. The
previous release ignores the column, so it stays compatible for one deploy.

Added with a plain ADD COLUMN (no foreign key, so no batch rebuild of `child`); the downgrade
drops it in batch mode, which is safe because migrations/env.py turns foreign keys off for the
run.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b4d9e2a7c6f1"
down_revision: str | None = "a8c2e4f6b1d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "child",
        sa.Column("kid_colors", sa.String(length=20), nullable=False, server_default="theme"),
    )


def downgrade() -> None:
    with op.batch_alter_table("child", schema=None) as batch_op:
        batch_op.drop_column("kid_colors")
