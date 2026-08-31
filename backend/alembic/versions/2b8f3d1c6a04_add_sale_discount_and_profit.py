"""add permanent sale discount and profit snapshots

Revision ID: 2b8f3d1c6a04
Revises: 9c217a31e1a4
Create Date: 2026-08-28
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "2b8f3d1c6a04"
down_revision: str | None = "9c217a31e1a4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "sale_financials",
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("subtotal_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("discount_percent", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column("discount_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("cost_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("profit_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.CheckConstraint(
            "subtotal_amount >= 0", name="ck_sale_financial_subtotal_nonnegative"
        ),
        sa.CheckConstraint(
            "discount_percent >= 0 AND discount_percent <= 100",
            name="ck_sale_financial_discount_percent_range",
        ),
        sa.CheckConstraint(
            "discount_amount >= 0", name="ck_sale_financial_discount_nonnegative"
        ),
        sa.CheckConstraint("cost_amount >= 0", name="ck_sale_financial_cost_nonnegative"),
        sa.ForeignKeyConstraint(["sale_id"], ["sales.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("sale_id"),
    )


def downgrade() -> None:
    op.drop_table("sale_financials")
