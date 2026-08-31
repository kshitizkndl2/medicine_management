from fastapi import APIRouter, Depends

from app.api.deps import SessionDep, require_permission
from app.db.models import User
from app.schemas.api import DashboardResponse
from app.services.queries import dashboard_response

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardResponse)
async def get_dashboard(
    session: SessionDep,
    _: User = Depends(require_permission("dashboard.read")),
) -> DashboardResponse:
    return await dashboard_response(session)
