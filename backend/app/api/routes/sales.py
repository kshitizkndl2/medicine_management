import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.api.deps import SessionDep, require_permission
from app.db.models import Sale, User
from app.schemas.api import SaleCreate, SaleLineQuantityRemove, SaleResponse
from app.services.inventory import create_sale, delete_sale, delete_sale_line
from app.services.queries import history_list_number, sale_response

router = APIRouter(prefix="/sales", tags=["sales"])


@router.get("", response_model=list[SaleResponse])
async def list_sales(
    session: SessionDep, _: User = Depends(require_permission("sales.read"))
) -> list[SaleResponse]:
    sales = list((await session.scalars(select(Sale).order_by(Sale.sold_at, Sale.id))).all())
    responses = [
        await sale_response(session, sale, history_list_number(position))
        for position, sale in enumerate(sales, start=1)
    ]
    return list(reversed(responses))


@router.post("", response_model=SaleResponse, status_code=201)
async def sell_medicine(
    payload: SaleCreate,
    session: SessionDep,
    admin: User = Depends(require_permission("sales.create")),
) -> SaleResponse:
    return await sale_response(session, await create_sale(session, payload, admin))


@router.delete("/{sale_id}", status_code=204)
async def remove_sale(
    sale_id: uuid.UUID,
    session: SessionDep,
    admin: User = Depends(require_permission("sales.create")),
) -> None:
    await delete_sale(session, sale_id, admin)


@router.delete("/{sale_id}/lines/{line_id}", status_code=204)
async def remove_sold_item(
    sale_id: uuid.UUID,
    line_id: uuid.UUID,
    session: SessionDep,
    admin: User = Depends(require_permission("sales.create")),
) -> None:
    await delete_sale_line(session, sale_id, line_id, admin)


@router.patch("/{sale_id}/lines/{line_id}", status_code=204)
async def remove_sold_quantity(
    sale_id: uuid.UUID,
    line_id: uuid.UUID,
    payload: SaleLineQuantityRemove,
    session: SessionDep,
    admin: User = Depends(require_permission("sales.create")),
) -> None:
    await delete_sale_line(session, sale_id, line_id, admin, quantity=payload.quantity)
