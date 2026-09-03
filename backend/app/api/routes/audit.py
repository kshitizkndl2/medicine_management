from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from app.api.deps import SessionDep, require_permission
from app.db.models import AuditEvent, User
from app.schemas.api import AuditEventResponse

router = APIRouter(prefix="/audit", tags=["audit"])

INVENTORY_ACTIONS = (
    "medicine.created",
    "medicine.updated",
    "medicine.deleted",
    "batch.purchased",
    "batch.updated",
    "batch.deleted",
    "sale.line_quantity_removed",
    "sale.line_deleted",
    "sale.deleted",
)


@router.get("/inventory", response_model=list[AuditEventResponse])
async def inventory_audit_log(
    session: SessionDep,
    limit: int = Query(default=200, ge=1, le=500),
    _: User = Depends(require_permission("audit.read")),
) -> list[AuditEventResponse]:
    rows = (
        await session.execute(
            select(AuditEvent, User)
            .join(User, User.id == AuditEvent.actor_id)
            .where(AuditEvent.action.in_(INVENTORY_ACTIONS))
            .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
            .limit(limit)
        )
    ).all()
    return [
        AuditEventResponse(
            id=event.id,
            actor_id=actor.id,
            actor_name=actor.full_name,
            actor_username=actor.username,
            actor_role=actor.role,
            action=event.action,
            entity_type=event.entity_type,
            entity_id=event.entity_id,
            details=event.details,
            occurred_at=event.occurred_at,
        )
        for event, actor in rows
    ]
