"""store only sale discount amount

Revision ID: c31d9a82f4e7
Revises: a14e7c9b2d31
Create Date: 2026-08-30 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c31d9a82f4e7"
down_revision: str | None = "a14e7c9b2d31"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        "ck_sale_financial_discount_percent_range",
        "sale_financials",
        type_="check",
    )
    op.drop_column("sale_financials", "discount_percent")
    op.create_check_constraint(
        "ck_sale_financial_discount_not_above_subtotal",
        "sale_financials",
        "discount_amount <= subtotal_amount",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_sale_financial_discount_not_above_subtotal",
        "sale_financials",
        type_="check",
    )
    op.add_column(
        "sale_financials",
        sa.Column(
            "discount_percent",
            sa.Numeric(precision=5, scale=2),
            nullable=False,
            server_default="0",
        ),
    )
    op.execute(
        """
        UPDATE sale_financials
        SET discount_percent = CASE
            WHEN subtotal_amount > 0 THEN
                LEAST(100, ROUND(discount_amount * 100 / subtotal_amount, 2))
            ELSE 0
        END
        """
    )
    op.alter_column("sale_financials", "discount_percent", server_default=None)
    op.create_check_constraint(
        "ck_sale_financial_discount_percent_range",
        "sale_financials",
        "discount_percent >= 0 AND discount_percent <= 100",
    )
