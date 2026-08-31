from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.db.models import Batch, BatchStock, InventoryPosition, Medicine, Role, User


async def seed_database(session: AsyncSession) -> None:
    if await session.scalar(select(User.id).limit(1)):
        return
    users = [
        User(
            username="admin",
            full_name="System Administrator",
            password_hash=hash_password("Admin123!"),
            role=Role.SUPER_ADMIN,
        ),
    ]
    session.add_all(users)
    medicines = [
        Medicine(
            code="MED-001",
            generic_name="Paracetamol",
            brand_name="MediCetam",
            strength="500 mg",
            base_uom="tablet",
            reorder_level=100,
            sale_price=Decimal("2.50"),
        ),
        Medicine(
            code="MED-002",
            generic_name="Amoxicillin",
            brand_name="AmoxCare",
            strength="500 mg",
            base_uom="capsule",
            reorder_level=60,
            sale_price=Decimal("12.00"),
        ),
        Medicine(
            code="MED-003",
            generic_name="Omeprazole",
            brand_name="Omezol",
            strength="20 mg",
            base_uom="capsule",
            reorder_level=50,
            sale_price=Decimal("8.00"),
        ),
        Medicine(
            code="MED-004",
            generic_name="Insulin Glargine",
            brand_name="Glariva",
            strength="100 IU/mL",
            base_uom="vial",
            reorder_level=8,
            sale_price=Decimal("780.00"),
            cold_chain_required=True,
            min_temperature_c=Decimal("2"),
            max_temperature_c=Decimal("8"),
        ),
        Medicine(
            code="MED-005",
            generic_name="Salbutamol",
            brand_name="BreatheEZ",
            strength="100 mcg",
            base_uom="inhaler",
            reorder_level=12,
            sale_price=Decimal("340.00"),
        ),
    ]
    session.add_all(medicines)
    await session.flush()
    session.add_all([InventoryPosition(medicine_id=medicine.id) for medicine in medicines])
    today = date.today()
    specs = [
        (medicines[0], "PCM-A24", 120, 180, Decimal("1.60")),
        (medicines[0], "PCM-B24", 300, 260, Decimal("1.55")),
        (medicines[1], "AMX-8821", 210, 90, Decimal("8.50")),
        (medicines[2], "OMP-440", 75, 48, Decimal("5.25")),
        (medicines[3], "INS-109", 180, 10, Decimal("620.00")),
        (medicines[4], "SAL-2026", 420, 18, Decimal("270.00")),
    ]
    for medicine, number, days, quantity, cost in specs:
        batch = Batch(
            medicine_id=medicine.id,
            batch_number=number,
            expiry_date=today + timedelta(days=days),
            supplier_name="Himalayan Medical Suppliers",
            purchase_location="Kathmandu, Nepal",
            unit_cost=cost,
        )
        session.add(batch)
        await session.flush()
        session.add(BatchStock(batch_id=batch.id, on_hand_quantity=quantity))
