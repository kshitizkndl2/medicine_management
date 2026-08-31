"""add sale line cost snapshot

Revision ID: a14e7c9b2d31
Revises: 2b8f3d1c6a04
Create Date: 2026-08-30

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a14e7c9b2d31"
down_revision: str | None = "2b8f3d1c6a04"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "sale_lines",
        sa.Column("cost_total", sa.Numeric(precision=12, scale=2), nullable=True),
    )
    op.execute(
        """
        UPDATE sale_lines AS sale_line
        SET cost_total = ROUND((sale_line.quantity * batch.unit_cost)::numeric, 2)
        FROM batches AS batch
        WHERE batch.id = sale_line.batch_id
        """
    )
    op.alter_column("sale_lines", "cost_total", nullable=False)
    op.create_check_constraint(
        "ck_sale_line_cost_nonnegative", "sale_lines", "cost_total >= 0"
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_sale_line_cost_nonnegative", "sale_lines", type_="check"
    )
    op.drop_column("sale_lines", "cost_total")
