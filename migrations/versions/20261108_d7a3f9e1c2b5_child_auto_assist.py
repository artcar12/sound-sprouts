"""child auto_assist

Revision ID: d7a3f9e1c2b5
Revises: c4e8a1f2b7d6
Create Date: 2026-11-08 12:00:00.000000

Auto-assist scoring (TASK-20, SPEC 15): a per-child opt-in, off for every existing child. It is
a column, not a key of `Child.settings`, because those settings are copied from age bands and
replaced on a band move; the opt-in must survive that. The previous release ignores the column
and new rows it writes get the server default, so it stays compatible for one deploy.

The default is the string "0", not `sa.false()`: alembic rebuilds a SQLite table for an added
column whose default is a SQL expression, and adds one with a plain value in place (fix round
2). The downgrade still rebuilds `child`; migrations/env.py keeps that safe (SPEC 19).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d7a3f9e1c2b5"
down_revision: str | None = "c4e8a1f2b7d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("child", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("auto_assist", sa.Boolean(), nullable=False, server_default="0")
        )


def downgrade() -> None:
    with op.batch_alter_table("child", schema=None) as batch_op:
        batch_op.drop_column("auto_assist")
