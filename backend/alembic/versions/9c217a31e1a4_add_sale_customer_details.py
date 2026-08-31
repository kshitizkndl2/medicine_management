"""add optional customer details to sales

Revision ID: 9c217a31e1a4
Revises: 7409ce592eb3
Create Date: 2026-08-28
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "9c217a31e1a4"
down_revision: str | None = "7409ce592eb3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "sale_customers",
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("customer_name", sa.String(length=160), nullable=True),
        sa.Column("phone_number", sa.String(length=30), nullable=True),
        sa.Column("address", sa.String(length=240), nullable=True),
        sa.ForeignKeyConstraint(["sale_id"], ["sales.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("sale_id"),
    )


def downgrade() -> None:
    op.drop_table("sale_customers")
