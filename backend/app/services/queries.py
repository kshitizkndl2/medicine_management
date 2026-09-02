import uuid
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    Batch,
    BatchDisposition,
    BatchStock,
    InventoryTransaction,
    InventoryTransactionLine,
    Medicine,
    MovementType,
    Sale,
    SaleCustomer,
    SaleFinancial,
    SaleLine,
    User,
)
from app.schemas.api import DashboardResponse, InventoryRow, SaleLineResponse, SaleResponse
from app.services.common import business_day_start_utc, business_today

HISTORY_LIST_SIZE = 90


def history_list_number(record_position: int) -> int:
    """Return the one-based 90-record history list for a one-based position."""
    return ((record_position - 1) // HISTORY_LIST_SIZE) + 1


async def inventory_rows(session: AsyncSession) -> list[InventoryRow]:
    purchase_quantities = dict(
        (
            await session.execute(
                select(
                    InventoryTransactionLine.batch_id,
                    func.sum(InventoryTransactionLine.quantity_delta),
                )
                .join(
                    InventoryTransaction,
                    InventoryTransaction.id == InventoryTransactionLine.transaction_id,
                )
                .where(InventoryTransaction.movement_type == MovementType.PURCHASE)
                .group_by(InventoryTransactionLine.batch_id)
            )
        ).all()
    )
    sold_quantities = dict(
        (
            await session.execute(
                select(SaleLine.batch_id, func.sum(SaleLine.quantity)).group_by(SaleLine.batch_id)
            )
        ).all()
    )
    rows = (
        await session.execute(
            select(BatchStock, Batch, Medicine)
            .join(Batch, Batch.id == BatchStock.batch_id)
            .join(Medicine, Medicine.id == Batch.medicine_id)
            .order_by(Batch.purchased_at, Batch.id)
        )
    ).all()
    response: list[InventoryRow] = []
    for position, (stock, batch, medicine) in enumerate(rows, start=1):
        # Imported/demo batches may predate purchase transactions. Their original
        # quantity can still be reconstructed from remaining stock plus sold units.
        purchased_quantity = int(
            purchase_quantities.get(
                batch.id,
                stock.on_hand_quantity + int(sold_quantities.get(batch.id, 0) or 0),
            )
        )
        response.append(
            InventoryRow(
                batch_id=batch.id,
                medicine_id=medicine.id,
                medicine_code=medicine.code,
                medicine_name=medicine.generic_name,
                brand_name=medicine.brand_name,
                strength=medicine.strength,
                base_uom=medicine.base_uom,
                batch_number=batch.batch_number,
                expiry_date=batch.expiry_date,
                supplier_name=batch.supplier_name,
                purchase_location=batch.purchase_location,
                unit_cost=batch.unit_cost,
                purchased_quantity=purchased_quantity,
                purchase_total=batch.unit_cost * purchased_quantity,
                purchased_at=batch.purchased_at,
                purchase_list_number=history_list_number(position),
                sale_price=medicine.sale_price,
                on_hand_quantity=stock.on_hand_quantity,
                disposition=stock.disposition,
                reorder_level=medicine.reorder_level,
                cold_chain_required=medicine.cold_chain_required,
            )
        )
    return list(reversed(response))


async def sale_response(
    session: AsyncSession, sale: Sale, sales_list_number: int | None = None
) -> SaleResponse:
    if sales_list_number is None:
        sale_ids = list(
            (await session.scalars(select(Sale.id).order_by(Sale.sold_at, Sale.id))).all()
        )
        sales_list_number = history_list_number(sale_ids.index(sale.id) + 1)
    seller = await session.scalar(select(User.full_name).where(User.id == sale.pharmacist_id))
    customer = await session.get(SaleCustomer, sale.id)
    if not customer:
        raise RuntimeError(f"Sale {sale.id} is missing required customer details")
    financial = await session.get(SaleFinancial, sale.id)
    if not financial:
        raise RuntimeError(f"Sale {sale.id} is missing required financial details")
    rows = (
        await session.execute(
            select(SaleLine, Medicine.generic_name, Medicine.base_uom, Batch.batch_number)
            .join(Medicine, Medicine.id == SaleLine.medicine_id)
            .join(Batch, Batch.id == SaleLine.batch_id)
            .where(SaleLine.sale_id == sale.id)
            .order_by(Medicine.generic_name, Batch.expiry_date)
        )
    ).all()
    return SaleResponse(
        id=sale.id,
        sale_number=sale.sale_number,
        pharmacist_id=sale.pharmacist_id,
        pharmacist_name=seller or "Unknown seller",
        payment_method=sale.payment_method,
        subtotal_amount=financial.subtotal_amount,
        discount_amount=financial.discount_amount,
        total_amount=sale.total_amount,
        cost_amount=financial.cost_amount,
        profit_amount=financial.profit_amount,
        sold_at=sale.sold_at,
        sales_list_number=sales_list_number,
        customer=customer,
        lines=[
            SaleLineResponse(
                id=line.id,
                medicine_id=line.medicine_id,
                medicine_name=name,
                base_uom=base_uom,
                batch_number=batch_number,
                quantity=line.quantity,
                unit_price=line.unit_price,
                line_total=line.line_total,
            )
            for line, name, base_uom, batch_number in rows
        ],
    )


async def available_quantity(session: AsyncSession, medicine_id: uuid.UUID) -> int:
    value = await session.scalar(
        select(func.coalesce(func.sum(BatchStock.on_hand_quantity), 0))
        .join(Batch, Batch.id == BatchStock.batch_id)
        .where(
            Batch.medicine_id == medicine_id,
            Batch.expiry_date >= business_today(),
            BatchStock.disposition == BatchDisposition.RELEASED,
        )
    )
    return int(value or 0)


async def dashboard_response(session: AsyncSession) -> DashboardResponse:
    inventory = await inventory_rows(session)
    medicine_reorder_levels = dict(
        (await session.execute(select(Medicine.id, Medicine.reorder_level))).all()
    )
    today = business_today()
    expiring_cutoff = today + timedelta(days=90)
    totals: dict[uuid.UUID, tuple[int, int]] = {
        medicine_id: (0, reorder_level)
        for medicine_id, reorder_level in medicine_reorder_levels.items()
    }
    for row in inventory:
        quantity, reorder = totals.get(row.medicine_id, (0, row.reorder_level))
        usable = (
            row.on_hand_quantity
            if row.disposition == BatchDisposition.RELEASED and row.expiry_date >= today
            else 0
        )
        totals[row.medicine_id] = (quantity + usable, reorder)
    start = business_day_start_utc()
    sale_count = await session.scalar(
        select(func.count()).select_from(Sale).where(Sale.sold_at >= start)
    )
    revenue = await session.scalar(
        select(func.coalesce(func.sum(Sale.total_amount), 0)).where(Sale.sold_at >= start)
    )
    today_sold_medicine_ids = list(
        (
            await session.scalars(
                select(SaleLine.medicine_id)
                .join(Sale, Sale.id == SaleLine.sale_id)
                .where(Sale.sold_at >= start)
                .distinct()
            )
        ).all()
    )
    today_sold_quantities = {
        medicine_id: int(quantity)
        for medicine_id, quantity in (
            await session.execute(
                select(SaleLine.medicine_id, func.sum(SaleLine.quantity))
                .join(Sale, Sale.id == SaleLine.sale_id)
                .where(Sale.sold_at >= start)
                .group_by(SaleLine.medicine_id)
            )
        ).all()
    }
    return DashboardResponse(
        medicine_count=len(medicine_reorder_levels),
        total_units=sum(row.on_hand_quantity for row in inventory),
        low_stock_count=sum(1 for quantity, reorder in totals.values() if quantity <= reorder),
        expiring_batch_count=len(
            {
                row.medicine_id
                for row in inventory
                if today <= row.expiry_date <= expiring_cutoff and row.on_hand_quantity > 0
            }
        ),
        expired_medicine_count=len(
            {
                row.medicine_id
                for row in inventory
                if row.expiry_date < today and row.on_hand_quantity > 0
            }
        ),
        today_sale_count=int(sale_count or 0),
        today_revenue=Decimal(revenue or 0),
        today_sold_medicine_ids=today_sold_medicine_ids,
        today_sold_quantities=today_sold_quantities,
    )
