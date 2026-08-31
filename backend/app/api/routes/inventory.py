import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.api.deps import SessionDep, require_permission
from app.db.models import AuditEvent, Batch, InventoryPosition, Medicine, User
from app.schemas.api import (
    BatchCreate,
    BatchUpdate,
    InventoryRow,
    MedicineCreate,
    MedicineResponse,
    MedicineUpdate,
)
from app.services.inventory import (
    add_purchased_batch,
    delete_purchased_batch,
    update_purchased_batch,
)
from app.services.inventory import delete_medicine as delete_medicine_record
from app.services.queries import inventory_rows

router = APIRouter(tags=["inventory"])


@router.get("/medicines", response_model=list[MedicineResponse])
async def list_medicines(
    session: SessionDep, _: User = Depends(require_permission("inventory.read"))
) -> list[Medicine]:
    return list((await session.scalars(select(Medicine).order_by(Medicine.generic_name))).all())


@router.post("/medicines", response_model=MedicineResponse, status_code=201)
async def create_medicine(
    payload: MedicineCreate,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> Medicine:
    if await session.scalar(select(Medicine).where(Medicine.code == payload.code.upper())):
        raise HTTPException(status_code=409, detail="Medicine code already exists")
    values = payload.model_dump()
    values["code"] = payload.code.upper()
    medicine = Medicine(**values)
    session.add(medicine)
    await session.flush()
    session.add(InventoryPosition(medicine_id=medicine.id))
    session.add(
        AuditEvent(
            actor_id=user.id,
            action="medicine.created",
            entity_type="medicine",
            entity_id=str(medicine.id),
            details=f"Created medicine {medicine.generic_name} ({medicine.code})",
        )
    )
    return medicine


@router.put("/medicines/{medicine_id}", response_model=MedicineResponse)
async def update_medicine(
    medicine_id: uuid.UUID,
    payload: MedicineUpdate,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> Medicine:
    medicine = await session.get(Medicine, medicine_id)
    if not medicine:
        raise HTTPException(status_code=404, detail="Medicine not found")
    duplicate = await session.scalar(
        select(Medicine).where(Medicine.code == payload.code.upper(), Medicine.id != medicine.id)
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="Medicine code already exists")
    for key, value in payload.model_dump().items():
        setattr(medicine, key, value)
    medicine.code = payload.code.upper()
    session.add(
        AuditEvent(
            actor_id=user.id,
            action="medicine.updated",
            entity_type="medicine",
            entity_id=str(medicine.id),
            details=f"Updated medicine {medicine.generic_name} ({medicine.code})",
        )
    )
    return medicine


@router.delete("/medicines/{medicine_id}", status_code=204)
async def delete_medicine(
    medicine_id: uuid.UUID,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> None:
    await delete_medicine_record(session, medicine_id, user)


@router.get("/inventory", response_model=list[InventoryRow])
async def list_inventory(
    session: SessionDep, _: User = Depends(require_permission("inventory.read"))
) -> list[InventoryRow]:
    return await inventory_rows(session)


@router.post("/medicines/{medicine_id}/batches", response_model=InventoryRow, status_code=201)
async def create_batch(
    medicine_id: uuid.UUID,
    payload: BatchCreate,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> InventoryRow:
    medicine = await session.get(Medicine, medicine_id)
    if not medicine:
        raise HTTPException(status_code=404, detail="Medicine not found")
    batch = await add_purchased_batch(session, medicine, payload, user)
    return next(row for row in await inventory_rows(session) if row.batch_id == batch.id)


@router.put("/batches/{batch_id}", response_model=InventoryRow)
async def update_batch(
    batch_id: uuid.UUID,
    payload: BatchUpdate,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> InventoryRow:
    batch = await session.scalar(select(Batch).where(Batch.id == batch_id).with_for_update())
    if not batch:
        raise HTTPException(status_code=404, detail="Batch not found")
    await update_purchased_batch(session, batch, payload, user)
    return next(row for row in await inventory_rows(session) if row.batch_id == batch.id)


@router.delete("/batches/{batch_id}", status_code=204)
async def delete_batch(
    batch_id: uuid.UUID,
    session: SessionDep,
    user: User = Depends(require_permission("inventory.manage")),
) -> None:
    await delete_purchased_batch(session, batch_id, user)
