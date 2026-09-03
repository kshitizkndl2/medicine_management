import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.db.models import BatchDisposition, Role


class APIModel(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class LoginRequest(APIModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=8, max_length=128)


class UserResponse(APIModel):
    id: uuid.UUID
    username: str
    full_name: str
    role: Literal["admin"]
    permissions: list[str]


class AuditEventResponse(APIModel):
    id: uuid.UUID
    actor_id: uuid.UUID
    actor_name: str
    actor_username: str
    actor_role: Role
    action: str
    entity_type: str
    entity_id: str
    details: str | None
    occurred_at: datetime


class AuthResponse(APIModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class MedicineFields(APIModel):
    code: str = Field(min_length=2, max_length=40)
    generic_name: str = Field(min_length=2, max_length=160)
    brand_name: str | None = Field(default=None, max_length=160)
    strength: str = Field(min_length=1, max_length=80)
    base_uom: str = Field(min_length=1, max_length=40)
    reorder_level: int = Field(default=10, ge=0)
    sale_price: Decimal = Field(default=Decimal("0"), ge=0, decimal_places=2)
    cold_chain_required: bool = False
    min_temperature_c: Decimal | None = None
    max_temperature_c: Decimal | None = None

    @model_validator(mode="after")
    def validate_cold_chain(self) -> "MedicineFields":
        if self.cold_chain_required:
            if self.min_temperature_c is None or self.max_temperature_c is None:
                raise ValueError("Cold-chain medicines require temperature limits")
            if self.min_temperature_c >= self.max_temperature_c:
                raise ValueError("Minimum temperature must be lower than maximum")
        return self


class MedicineCreate(MedicineFields):
    pass


class MedicineUpdate(MedicineFields):
    is_active: bool = True


class MedicineResponse(MedicineFields):
    id: uuid.UUID
    is_active: bool


class BatchCreate(APIModel):
    batch_number: str = Field(min_length=1, max_length=100)
    expiry_date: date
    supplier_name: str = Field(min_length=2, max_length=180)
    purchase_location: str = Field(min_length=2, max_length=240)
    unit_cost: Decimal = Field(ge=0, decimal_places=2)
    quantity: int = Field(gt=0)
    disposition: BatchDisposition = BatchDisposition.RELEASED


class BatchUpdate(APIModel):
    medicine_id: uuid.UUID
    batch_number: str = Field(min_length=1, max_length=100)
    expiry_date: date
    supplier_name: str = Field(min_length=2, max_length=180)
    purchase_location: str = Field(min_length=2, max_length=240)
    unit_cost: Decimal = Field(ge=0, decimal_places=2)
    quantity: int = Field(ge=0)
    disposition: BatchDisposition


class InventoryRow(APIModel):
    batch_id: uuid.UUID
    medicine_id: uuid.UUID
    medicine_code: str
    medicine_name: str
    brand_name: str | None
    strength: str
    base_uom: str
    batch_number: str
    expiry_date: date
    supplier_name: str
    purchase_location: str
    unit_cost: Decimal
    purchased_quantity: int
    purchase_total: Decimal
    purchased_at: datetime
    purchase_list_number: int
    sale_price: Decimal
    on_hand_quantity: int
    disposition: BatchDisposition
    reorder_level: int
    cold_chain_required: bool


class SaleItemCreate(APIModel):
    medicine_id: uuid.UUID
    quantity: int = Field(gt=0)


class SaleCustomerDetails(APIModel):
    customer_name: str = Field(min_length=1, max_length=160)
    phone_number: str = Field(min_length=1, max_length=30)
    address: str = Field(min_length=1, max_length=240)

    @field_validator("customer_name", "phone_number", "address", mode="before")
    @classmethod
    def empty_text_is_none(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value


class SaleCustomerCreate(APIModel):
    customer_name: str = Field(min_length=2, max_length=160)
    phone_number: str = Field(min_length=5, max_length=30)
    address: str = Field(min_length=2, max_length=240)

    @field_validator("customer_name", "phone_number", "address", mode="before")
    @classmethod
    def strip_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class SaleCreate(APIModel):
    payment_method: str = Field(pattern="^(cash|online)$")
    idempotency_key: str = Field(min_length=12, max_length=80)
    discount_amount: Decimal = Field(default=Decimal("0"), ge=0, decimal_places=2)
    items: list[SaleItemCreate] = Field(min_length=1)
    customer: SaleCustomerCreate

    @model_validator(mode="after")
    def unique_medicines(self) -> "SaleCreate":
        ids = [item.medicine_id for item in self.items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each medicine may appear only once in a sale")
        return self


class SaleLineResponse(APIModel):
    id: uuid.UUID
    medicine_id: uuid.UUID
    medicine_name: str
    base_uom: str
    batch_number: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal


class SaleLineQuantityRemove(APIModel):
    quantity: int = Field(gt=0)


class SaleResponse(APIModel):
    id: uuid.UUID
    sale_number: str
    pharmacist_id: uuid.UUID
    pharmacist_name: str
    payment_method: str
    subtotal_amount: Decimal
    discount_amount: Decimal
    total_amount: Decimal
    cost_amount: Decimal
    profit_amount: Decimal
    sold_at: datetime
    sales_list_number: int
    customer: SaleCustomerDetails
    lines: list[SaleLineResponse]


class DashboardResponse(APIModel):
    medicine_count: int
    total_units: int
    low_stock_count: int
    expiring_batch_count: int
    expired_medicine_count: int
    today_sale_count: int
    today_revenue: Decimal
    today_sold_medicine_ids: list[uuid.UUID]
    today_sold_quantities: dict[uuid.UUID, int]
