"""enforce complete sale records

Revision ID: f4b1a6d2c903
Revises: c31d9a82f4e7
Create Date: 2026-09-02
"""

from collections.abc import Sequence

from alembic import op

revision: str = "f4b1a6d2c903"
down_revision: str | None = "c31d9a82f4e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Preserve any old sale rows created before customer and financial snapshots existed.
    op.execute(
        """
        INSERT INTO sale_customers (sale_id, customer_name, phone_number, address)
        SELECT sale.id, 'Historical customer', 'Not recorded', 'Not recorded'
        FROM sales AS sale
        LEFT JOIN sale_customers AS customer ON customer.sale_id = sale.id
        WHERE customer.sale_id IS NULL
        """
    )
    op.execute(
        """
        UPDATE sale_customers
        SET customer_name = COALESCE(NULLIF(BTRIM(customer_name), ''), 'Historical customer'),
            phone_number = COALESCE(NULLIF(BTRIM(phone_number), ''), 'Not recorded'),
            address = COALESCE(NULLIF(BTRIM(address), ''), 'Not recorded')
        """
    )
    op.execute(
        """
        INSERT INTO sale_financials (
            sale_id,
            subtotal_amount,
            discount_amount,
            cost_amount,
            profit_amount
        )
        SELECT
            sale.id,
            COALESCE(SUM(line.line_total), sale.total_amount),
            GREATEST(COALESCE(SUM(line.line_total), sale.total_amount) - sale.total_amount, 0),
            COALESCE(SUM(line.cost_total), 0),
            sale.total_amount - COALESCE(SUM(line.cost_total), 0)
        FROM sales AS sale
        LEFT JOIN sale_lines AS line ON line.sale_id = sale.id
        LEFT JOIN sale_financials AS financial ON financial.sale_id = sale.id
        WHERE financial.sale_id IS NULL
        GROUP BY sale.id, sale.total_amount
        """
    )

    op.alter_column("sale_customers", "customer_name", nullable=False)
    op.alter_column("sale_customers", "phone_number", nullable=False)
    op.alter_column("sale_customers", "address", nullable=False)
    op.create_check_constraint(
        "ck_sale_customer_name_present", "sale_customers", "BTRIM(customer_name) <> ''"
    )
    op.create_check_constraint(
        "ck_sale_customer_phone_present", "sale_customers", "BTRIM(phone_number) <> ''"
    )
    op.create_check_constraint(
        "ck_sale_customer_address_present", "sale_customers", "BTRIM(address) <> ''"
    )
    op.create_check_constraint(
        "ck_sale_payment_method", "sales", "payment_method IN ('cash', 'online')"
    )


def downgrade() -> None:
    op.drop_constraint("ck_sale_payment_method", "sales", type_="check")
    op.drop_constraint("ck_sale_customer_address_present", "sale_customers", type_="check")
    op.drop_constraint("ck_sale_customer_phone_present", "sale_customers", type_="check")
    op.drop_constraint("ck_sale_customer_name_present", "sale_customers", type_="check")
    op.alter_column("sale_customers", "address", nullable=True)
    op.alter_column("sale_customers", "phone_number", nullable=True)
    op.alter_column("sale_customers", "customer_name", nullable=True)
