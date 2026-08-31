from fastapi import APIRouter

from app.api.routes import audit, auth, dashboard, inventory, sales

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(inventory.router)
api_router.include_router(sales.router)
api_router.include_router(audit.router)
