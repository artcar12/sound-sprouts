"""audit_event and child record_attempts

Revision ID: f5a1c7e3d9b2
Revises: e2b6c8d4f1a3
Create Date: 2026-11-09 08:00:00.000000

TASK-36 (SPEC 6, 15, 18): the audit log of exports, deletes and retention changes (ids, an
action and a time, no content; `household_id` and `user_id` are plain numbers so a household
delete's own event outlives the household), and the per-child switch for recording tries,
on for every existing child. The previous release ignores both, so it stays compatible for one
deploy.

`child.record_attempts` is added with a plain ADD COLUMN (no foreign key, so no batch rebuild of
`child`); the downgrade drops it in batch mode, which is safe because migrations/env.py turns
foreign keys off for the run.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f5a1c7e3d9b2"
down_revision: str | None = "e2b6c8d4f1a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ACTIONS = (
    "export_child",
    "export_household",
    "delete_child",
    "delete_household",
    "retention_change",
)


def upgrade() -> None:
    op.create_table(
        "audit_event",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("household_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column(
            "action",
            sa.Enum(*ACTIONS, native_enum=False, length=max(len(a) for a in ACTIONS)),
            nullable=False,
        ),
        sa.Column("target_id", sa.Integer(), nullable=False),
        sa.Column("detail", sa.String(length=20), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_audit_event_household_id"), "audit_event", ["household_id"])
    op.add_column(
        "child",
        sa.Column("record_attempts", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    with op.batch_alter_table("child", schema=None) as batch_op:
        batch_op.drop_column("record_attempts")
    op.drop_index(op.f("ix_audit_event_household_id"), table_name="audit_event")
    op.drop_table("audit_event")
