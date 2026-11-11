"""user intro_seen

Revision ID: b9d4e6a2c8f1
Revises: a8c2e4f6b1d3
Create Date: 2026-11-11 18:00:00.000000

The app intro (TASK-50, SPEC 18): a per-login flag that the intro shown at first sign-in was
finished or skipped. False for every existing login, so each one (the owner's included) sees the
intro once at their next visit to parent mode. The previous release ignores the column and new
rows it writes get the server default, so it stays compatible for one deploy.

The default is the plain string "0", so alembic adds the column in place (see d7a3f9e1c2b5).
The downgrade rebuilds `user`; it passes `sqlite_autoincrement` so the rebuilt table keeps the
never-reused ids of a8c2e4f6b1d3, and migrations/env.py keeps the drop safe (SPEC 19).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b9d4e6a2c8f1"
down_revision: str | None = "a8c2e4f6b1d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("intro_seen", sa.Boolean(), nullable=False, server_default="0")
        )


def downgrade() -> None:
    with op.batch_alter_table(
        "user", schema=None, table_kwargs={"sqlite_autoincrement": True}
    ) as batch_op:
        batch_op.drop_column("intro_seen")
