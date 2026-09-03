import uuid
from dataclasses import dataclass
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    AuditEvent,
    Batch,
    BatchDisposition,
    BatchStock,
    InventoryPosition,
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
from app.schemas.api import BatchCreate, BatchUpdate, SaleCreate
from app.services.common import business_today, document_number


@dataclass
class PendingSaleLine:
    medicine: Medicine
    batch: Batch
    stock: BatchStock
    quantity: int


async def add_purchased_batch(
    session: AsyncSession, medicine: Medicine, payload: BatchCreate, actor: User
) -> Batch:
    position = await session.scalar(
        select(InventoryPosition)
        .where(InventoryPosition.medicine_id == medicine.id)
        .with_for_update()
    )
    if not position:
        position = InventoryPosition(medicine_id=medicine.id)
        session.add(position)
        await session.flush()
    existing = await session.scalar(
        select(Batch).where(
            Batch.medicine_id == medicine.id,
            Batch.batch_number == payload.batch_number,
            Batch.expiry_date == payload.expiry_date,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="This medicine batch already exists")
    batch = Batch(
        medicine_id=medicine.id,
        batch_number=payload.batch_number,
        expiry_date=payload.expiry_date,
        supplier_name=payload.supplier_name,
        purchase_location=payload.purchase_location,
        unit_cost=payload.unit_cost,
    )
    session.add(batch)
    await session.flush()
    stock = BatchStock(
        batch_id=batch.id,
        on_hand_quantity=payload.quantity,
        disposition=payload.disposition,
    )
    session.add(stock)
    transaction = InventoryTransaction(
        transaction_number=document_number("PUR"),
        movement_type=MovementType.PURCHASE,
        actor_id=actor.id,
    )
    session.add(transaction)
    await session.flush()
    session.add(
        InventoryTransactionLine(
            transaction_id=transaction.id,
            batch_id=batch.id,
            quantity_delta=payload.quantity,
            balance_after=payload.quantity,
            unit_cost=payload.unit_cost,
        )
    )
    session.add(
        AuditEvent(
            actor_id=actor.id,
            action="batch.purchased",
            entity_type="batch",
            entity_id=str(batch.id),
            details=(
                f"Added batch {payload.batch_number} for {medicine.generic_name}: "
                f"{payload.quantity} units from {payload.supplier_name}"
            ),
        )
    )
    return batch


async def update_purchased_batch(
    session: AsyncSession, batch: Batch, payload: BatchUpdate, actor: User
) -> Batch:
    medicine_ids = sorted({batch.medicine_id, payload.medicine_id}, key=str)
    positions = list(
        (
            await session.scalars(
                select(InventoryPosition)
                .where(InventoryPosition.medicine_id.in_(medicine_ids))
                .order_by(InventoryPosition.medicine_id)
                .with_for_update()
            )
        ).all()
    )
    if len(positions) != len(medicine_ids):
        raise HTTPException(status_code=404, detail="Selected medicine not found")
    stock = await session.scalar(
        select(BatchStock).where(BatchStock.batch_id == batch.id).with_for_update()
    )
    if not stock:
        raise HTTPException(status_code=404, detail="Batch stock not found")
    duplicate = await session.scalar(
        select(Batch).where(
            Batch.medicine_id == payload.medicine_id,
            Batch.batch_number == payload.batch_number,
            Batch.expiry_date == payload.expiry_date,
            Batch.id != batch.id,
        )
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="This medicine batch already exists")
    has_sales = bool(
        await session.scalar(select(SaleLine.id).where(SaleLine.batch_id == batch.id).limit(1))
    )
    if batch.medicine_id != payload.medicine_id:
        if has_sales:
            raise HTTPException(
                status_code=409,
                detail="A batch with sales history cannot be moved to another medicine",
            )
        batch.medicine_id = payload.medicine_id
    medicine = await session.get(Medicine, payload.medicine_id)
    if not medicine:
        raise HTTPException(status_code=404, detail="Selected medicine not found")
    quantity_delta = payload.quantity - stock.on_hand_quantity
    batch.batch_number = payload.batch_number
    batch.expiry_date = payload.expiry_date
    batch.supplier_name = payload.supplier_name
    batch.purchase_location = payload.purchase_location
    batch.unit_cost = payload.unit_cost
    stock.on_hand_quantity = payload.quantity
    stock.disposition = payload.disposition
    stock.version += 1
    purchase_corrected = False
    if not has_sales and payload.quantity > 0:
        purchase_line = await session.scalar(
            select(InventoryTransactionLine)
            .join(
                InventoryTransaction,
                InventoryTransaction.id == InventoryTransactionLine.transaction_id,
            )
            .where(
                InventoryTransactionLine.batch_id == batch.id,
                InventoryTransaction.movement_type == MovementType.PURCHASE,
            )
            .with_for_update()
        )
        if purchase_line:
            purchase_line.quantity_delta = payload.quantity
            purchase_line.balance_after = payload.quantity
            purchase_line.unit_cost = payload.unit_cost
            purchase_corrected = True
    if quantity_delta and not purchase_corrected:
        transaction = InventoryTransaction(
            transaction_number=document_number("ADJ"),
            movement_type=MovementType.ADJUSTMENT,
            actor_id=actor.id,
        )
        session.add(transaction)
        await session.flush()
        session.add(
            InventoryTransactionLine(
                transaction_id=transaction.id,
                batch_id=batch.id,
                quantity_delta=quantity_delta,
                balance_after=payload.quantity,
                unit_cost=payload.unit_cost,
            )
        )
    session.add(
        AuditEvent(
            actor_id=actor.id,
            action="batch.updated",
            entity_type="batch",
            entity_id=str(batch.id),
            details=(
                f"Updated batch {payload.batch_number} for {medicine.generic_name}; "
                f"stock set to {payload.quantity}"
            ),
        )
    )
    return batch


async def delete_purchased_batch(session: AsyncSession, batch_id: uuid.UUID, actor: User) -> None:
    initial_batch = await session.get(Batch, batch_id)
    if not initial_batch:
        raise HTTPException(status_code=404, detail="Batch not found")

    position = await session.scalar(
        select(InventoryPosition)
        .where(InventoryPosition.medicine_id == initial_batch.medicine_id)
        .with_for_update()
    )
    if not position:
        raise HTTPException(status_code=409, detail="Inventory position is missing")
    batch = await session.scalar(select(Batch).where(Batch.id == batch_id).with_for_update())
    if not batch:
        raise HTTPException(status_code=404, detail="Batch not found")
    if await session.scalar(select(SaleLine.id).where(SaleLine.batch_id == batch.id).limit(1)):
        raise HTTPException(
            status_code=409,
            detail="A purchased batch with sales history cannot be deleted",
        )

    medicine = await session.get(Medicine, batch.medicine_id)
    stock = await session.scalar(
        select(BatchStock).where(BatchStock.batch_id == batch.id).with_for_update()
    )
    transaction_lines = list(
        (
            await session.scalars(
                select(InventoryTransactionLine).where(
                    InventoryTransactionLine.batch_id == batch.id
                )
            )
        ).all()
    )
    transaction_ids = {line.transaction_id for line in transaction_lines}
    for line in transaction_lines:
        await session.delete(line)
    await session.flush()
    for transaction_id in transaction_ids:
        has_other_lines = await session.scalar(
            select(InventoryTransactionLine.id)
            .where(InventoryTransactionLine.transaction_id == transaction_id)
            .limit(1)
        )
        if not has_other_lines:
            transaction = await session.get(InventoryTransaction, transaction_id)
            if transaction:
                await session.delete(transaction)

    session.add(
        AuditEvent(
            actor_id=actor.id,
            action="batch.deleted",
            entity_type="batch",
            entity_id=str(batch.id),
            details=(
                f"Deleted unsold batch {batch.batch_number} for "
                f"{medicine.generic_name if medicine else 'unknown medicine'}"
            ),
        )
    )
    if stock:
        await session.delete(stock)
        await session.flush()
    await session.delete(batch)


async def delete_medicine(session: AsyncSession, medicine_id: uuid.UUID, actor: User) -> None:
    medicine = await session.get(Medicine, medicine_id)
    if not medicine:
        raise HTTPException(status_code=404, detail="Medicine not found")
    position = await session.scalar(
        select(InventoryPosition)
        .where(InventoryPosition.medicine_id == medicine.id)
        .with_for_update()
    )
    has_batches = await session.scalar(
        select(Batch.id).where(Batch.medicine_id == medicine.id).limit(1)
    )
    if has_batches:
        raise HTTPException(
            status_code=409,
            detail="Delete this medicine's purchased batches before deleting the medicine",
        )
    session.add(
        AuditEvent(
            actor_id=actor.id,
            action="medicine.deleted",
            entity_type="medicine",
            entity_id=str(medicine.id),
            details=f"Deleted medicine {medicine.generic_name} ({medicine.code})",
        )
    )
    if position:
        await session.delete(position)
        await session.flush()
    await session.delete(medicine)


async def create_sale(session: AsyncSession, payload: SaleCreate, seller: User) -> Sale:
    existing = await session.scalar(
        select(Sale).where(Sale.idempotency_key == payload.idempotency_key)
    )
    if existing:
        return existing
    medicine_ids = sorted({item.medicine_id for item in payload.items}, key=str)
    positions = list(
        (
            await session.scalars(
                select(InventoryPosition)
                .where(InventoryPosition.medicine_id.in_(medicine_ids))
                .order_by(InventoryPosition.medicine_id)
                .with_for_update()
            )
        ).all()
    )
    if len(positions) != len(medicine_ids):
        raise HTTPException(status_code=409, detail="Inventory is not configured for every item")
    requested = {item.medicine_id: item.quantity for item in payload.items}
    pending: list[PendingSaleLine] = []
    today = business_today()
    for medicine_id in medicine_ids:
        medicine = await session.get(Medicine, medicine_id)
        if not medicine or not medicine.is_active:
            raise HTTPException(status_code=404, detail="Medicine not found")
        rows = (
            await session.execute(
                select(BatchStock, Batch)
                .join(Batch, Batch.id == BatchStock.batch_id)
                .where(
                    Batch.medicine_id == medicine_id,
                    Batch.expiry_date >= today,
                    BatchStock.disposition == BatchDisposition.RELEASED,
                    BatchStock.on_hand_quantity > 0,
                )
                .order_by(Batch.expiry_date, Batch.purchased_at, Batch.id)
                .with_for_update(of=BatchStock)
            )
        ).all()
        remaining = requested[medicine_id]
        for stock, batch in rows:
            quantity = min(stock.on_hand_quantity, remaining)
            if quantity:
                pending.append(PendingSaleLine(medicine, batch, stock, quantity))
                remaining -= quantity
            if remaining == 0:
                break
        if remaining:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Insufficient stock for {medicine.generic_name}; nothing was sold",
            )
    sale = Sale(
        sale_number=document_number("SALE"),
        pharmacist_id=seller.id,
        idempotency_key=payload.idempotency_key,
        total_amount=Decimal("0"),
        payment_method=payload.payment_method,
    )
    session.add(sale)
    await session.flush()
    session.add(SaleCustomer(sale_id=sale.id, **payload.customer.model_dump()))
    transaction = InventoryTransaction(
        transaction_number=document_number("OUT"),
        movement_type=MovementType.SALE,
        actor_id=seller.id,
        sale_id=sale.id,
    )
    session.add(transaction)
    await session.flush()
    subtotal = Decimal("0")
    cost = Decimal("0")
    for item in pending:
        line_total = item.medicine.sale_price * item.quantity
        cost_total = (item.batch.unit_cost * item.quantity).quantize(Decimal("0.01"))
        subtotal += line_total
        cost += cost_total
        item.stock.on_hand_quantity -= item.quantity
        item.stock.version += 1
        session.add(
            SaleLine(
                sale_id=sale.id,
                medicine_id=item.medicine.id,
                batch_id=item.batch.id,
                quantity=item.quantity,
                unit_price=item.medicine.sale_price,
                line_total=line_total,
                cost_total=cost_total,
            )
        )
        session.add(
            InventoryTransactionLine(
                transaction_id=transaction.id,
                batch_id=item.batch.id,
                quantity_delta=-item.quantity,
                balance_after=item.stock.on_hand_quantity,
                unit_cost=item.batch.unit_cost,
            )
        )
    discount_amount = payload.discount_amount.quantize(Decimal("0.01"))
    if discount_amount > subtotal:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Discount amount cannot be greater than the sale subtotal",
        )
    total = (subtotal - discount_amount).quantize(Decimal("0.01"))
    cost = cost.quantize(Decimal("0.01"))
    profit = (total - cost).quantize(Decimal("0.01"))
    sale.total_amount = total
    session.add(
        SaleFinancial(
            sale_id=sale.id,
            subtotal_amount=subtotal,
            discount_amount=discount_amount,
            cost_amount=cost,
            profit_amount=profit,
        )
    )
    session.add(
        AuditEvent(
            actor_id=seller.id,
            action="sale.completed",
            entity_type="sale",
            entity_id=str(sale.id),
            details=(
                f"{sale.sale_number}; subtotal {subtotal}; discount amount {discount_amount}; "
                f"total {total}; profit {profit}"
            ),
        )
    )
    await session.flush()
    return sale


async def delete_sale_line(
    session: AsyncSession,
    sale_id: uuid.UUID,
    line_id: uuid.UUID,
    actor: User,
    quantity: int | None = None,
) -> None:
    sale = await session.scalar(select(Sale).where(Sale.id == sale_id).with_for_update())
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")

    lines = list(
        (
            await session.scalars(
                select(SaleLine)
                .where(SaleLine.sale_id == sale.id)
                .order_by(SaleLine.medicine_id, SaleLine.batch_id, SaleLine.id)
                .with_for_update()
            )
        ).all()
    )
    removed_line = next((line for line in lines if line.id == line_id), None)
    if not removed_line:
        raise HTTPException(status_code=404, detail="Sold item not found in this sale")

    removed_quantity = removed_line.quantity if quantity is None else quantity
    if removed_quantity > removed_line.quantity:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Removed quantity cannot be greater than the sold quantity",
        )
    remove_entire_line = removed_quantity == removed_line.quantity

    if len(lines) == 1 and remove_entire_line:
        await delete_sale(session, sale_id, actor)
        return

    position = await session.scalar(
        select(InventoryPosition)
        .where(InventoryPosition.medicine_id == removed_line.medicine_id)
        .with_for_update()
    )
    if not position:
        raise HTTPException(
            status_code=409,
            detail="Sold item stock could not be restored because inventory is incomplete",
        )
    stock = await session.scalar(
        select(BatchStock).where(BatchStock.batch_id == removed_line.batch_id).with_for_update()
    )
    if not stock:
        raise HTTPException(
            status_code=409,
            detail="Sold item stock could not be restored because its batch is missing",
        )

    medicine = await session.get(Medicine, removed_line.medicine_id)
    batch = await session.get(Batch, removed_line.batch_id)
    customer = await session.get(SaleCustomer, sale.id)
    financial = await session.get(SaleFinancial, sale.id)
    if not financial:
        raise HTTPException(
            status_code=409,
            detail="Sale totals could not be recalculated because financial details are missing",
        )

    previous_total = sale.total_amount
    previous_discount = financial.discount_amount
    previous_profit = financial.profit_amount
    stock.on_hand_quantity += removed_quantity
    stock.version += 1

    reversal = InventoryTransaction(
        transaction_number=document_number("ADJ"),
        movement_type=MovementType.ADJUSTMENT,
        actor_id=actor.id,
        sale_id=sale.id,
    )
    session.add(reversal)
    await session.flush()
    unit_cost = batch.unit_cost if batch else (removed_line.cost_total / removed_line.quantity)
    session.add(
        InventoryTransactionLine(
            transaction_id=reversal.id,
            batch_id=removed_line.batch_id,
            quantity_delta=removed_quantity,
            balance_after=stock.on_hand_quantity,
            unit_cost=unit_cost.quantize(Decimal("0.01")),
        )
    )

    if remove_entire_line:
        remaining_lines = [line for line in lines if line.id != removed_line.id]
    else:
        removed_line.quantity -= removed_quantity
        removed_line.line_total = (removed_line.unit_price * removed_line.quantity).quantize(
            Decimal("0.01")
        )
        removed_line.cost_total = (unit_cost * removed_line.quantity).quantize(Decimal("0.01"))
        remaining_lines = lines
    subtotal = sum((line.line_total for line in remaining_lines), Decimal("0")).quantize(
        Decimal("0.01")
    )
    cost = sum((line.cost_total for line in remaining_lines), Decimal("0")).quantize(
        Decimal("0.01")
    )
    discount_amount = min(financial.discount_amount.quantize(Decimal("0.01")), subtotal)
    total = (subtotal - discount_amount).quantize(Decimal("0.01"))
    profit = (total - cost).quantize(Decimal("0.01"))
    sale.total_amount = total
    financial.subtotal_amount = subtotal
    financial.discount_amount = discount_amount
    financial.cost_amount = cost
    financial.profit_amount = profit

    medicine_name = medicine.generic_name if medicine else str(removed_line.medicine_id)
    batch_number = batch.batch_number if batch else str(removed_line.batch_id)
    customer_name = (
        customer.customer_name if customer and customer.customer_name else "Unknown client"
    )
    session.add(
        AuditEvent(
            actor_id=actor.id,
            action=("sale.line_deleted" if remove_entire_line else "sale.line_quantity_removed"),
            entity_type="sale_line",
            entity_id=str(removed_line.id),
            details=(
                f"Removed {removed_quantity} of {medicine_name}, batch {batch_number}, "
                f"from {sale.sale_number} for {customer_name}; restored stock; "
                f"discount amount {previous_discount} to {discount_amount}; "
                f"sale total {previous_total} to {total}; profit {previous_profit} to {profit}"
            ),
        )
    )
    if remove_entire_line:
        await session.delete(removed_line)
    await session.flush()


async def delete_sale(session: AsyncSession, sale_id: uuid.UUID, actor: User) -> None:
    sale = await session.scalar(select(Sale).where(Sale.id == sale_id).with_for_update())
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")

    lines = list(
        (
            await session.scalars(
                select(SaleLine)
                .where(SaleLine.sale_id == sale.id)
                .order_by(SaleLine.medicine_id, SaleLine.batch_id)
                .with_for_update()
            )
        ).all()
    )
    medicine_ids = sorted({line.medicine_id for line in lines}, key=str)
    if medicine_ids:
        positions = list(
            (
                await session.scalars(
                    select(InventoryPosition)
                    .where(InventoryPosition.medicine_id.in_(medicine_ids))
                    .order_by(InventoryPosition.medicine_id)
                    .with_for_update()
                )
            ).all()
        )
        if len(positions) != len(medicine_ids):
            raise HTTPException(
                status_code=409,
                detail="Sale stock could not be restored because inventory is incomplete",
            )

    restored_by_batch: dict[uuid.UUID, int] = {}
    for line in lines:
        restored_by_batch[line.batch_id] = restored_by_batch.get(line.batch_id, 0) + line.quantity
    batch_ids = sorted(restored_by_batch, key=str)
    stocks = (
        list(
            (
                await session.scalars(
                    select(BatchStock)
                    .where(BatchStock.batch_id.in_(batch_ids))
                    .order_by(BatchStock.batch_id)
                    .with_for_update()
                )
            ).all()
        )
        if batch_ids
        else []
    )
    if len(stocks) != len(batch_ids):
        raise HTTPException(
            status_code=409,
            detail="Sale stock could not be restored because a purchased batch is missing",
        )
    for stock in stocks:
        stock.on_hand_quantity += restored_by_batch[stock.batch_id]
        stock.version += 1

    transactions = list(
        (
            await session.scalars(
                select(InventoryTransaction)
                .where(InventoryTransaction.sale_id == sale.id)
                .with_for_update()
            )
        ).all()
    )
    transaction_ids = [transaction.id for transaction in transactions]
    transaction_lines = (
        list(
            (
                await session.scalars(
                    select(InventoryTransactionLine).where(
                        InventoryTransactionLine.transaction_id.in_(transaction_ids)
                    )
                )
            ).all()
        )
        if transaction_ids
        else []
    )
    for transaction_line in transaction_lines:
        await session.delete(transaction_line)
    await session.flush()
    for transaction in transactions:
        await session.delete(transaction)

    customer = await session.get(SaleCustomer, sale.id)
    financial = await session.get(SaleFinancial, sale.id)
    customer_name = (
        customer.customer_name if customer and customer.customer_name else "Unknown client"
    )
    for line in lines:
        await session.delete(line)
    if customer:
        await session.delete(customer)
    if financial:
        await session.delete(financial)
    await session.flush()

    session.add(
        AuditEvent(
            actor_id=actor.id,
            action="sale.deleted",
            entity_type="sale",
            entity_id=str(sale.id),
            details=(
                f"Deleted {sale.sale_number} for {customer_name}; total {sale.total_amount}; "
                f"restored {sum(restored_by_batch.values())} sold items to their batches"
            ),
        )
    )
    await session.delete(sale)
