import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class Role(StrEnum):
    # Only SUPER_ADMIN can authenticate. Legacy values remain readable so old
    # sales and audit records retain their original user references.
    SUPER_ADMIN = "super_admin"
    PHARMACIST = "pharmacist"
    PURCHASE_MANAGER = "purchase_manager"


class BatchDisposition(StrEnum):
    RELEASED = "released"
    QUARANTINED = "quarantined"
    RECALLED = "recalled"


class MovementType(StrEnum):
    PURCHASE = "purchase"
    SALE = "sale"
    ADJUSTMENT = "adjustment"


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(160))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(Enum(Role, native_enum=False), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RefreshSession(Base):
    __tablename__ = "refresh_sessions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    jti_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replaced_by_hash: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Medicine(Base):
    __tablename__ = "medicines"
    __table_args__ = (
        CheckConstraint("pack_size > 0", name="ck_medicine_pack_positive"),
        CheckConstraint("reorder_level >= 0", name="ck_medicine_reorder_nonnegative"),
        CheckConstraint("sale_price >= 0", name="ck_medicine_price_nonnegative"),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    generic_name: Mapped[str] = mapped_column(String(160), index=True)
    brand_name: Mapped[str | None] = mapped_column(String(160))
    strength: Mapped[str] = mapped_column(String(80))
    # Retained internally so existing databases can still insert medicine rows.
    # These legacy fields are no longer exposed by the API or user interface.
    dosage_form: Mapped[str] = mapped_column(String(80), default="Not used")
    base_uom: Mapped[str] = mapped_column(String(40))
    pack_size: Mapped[int] = mapped_column(Integer, default=1)
    reorder_level: Mapped[int] = mapped_column(Integer, default=10)
    sale_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0"))
    cold_chain_required: Mapped[bool] = mapped_column(Boolean, default=False)
    min_temperature_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    max_temperature_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class InventoryPosition(Base):
    __tablename__ = "inventory_positions"
    medicine_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("medicines.id", ondelete="RESTRICT"), primary_key=True
    )
    version: Mapped[int] = mapped_column(Integer, default=1)


class Batch(Base):
    __tablename__ = "batches"
    __table_args__ = (
        UniqueConstraint("medicine_id", "batch_number", "expiry_date", name="uq_batch_identity"),
        CheckConstraint("unit_cost >= 0", name="ck_batch_cost_nonnegative"),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    medicine_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("medicines.id", ondelete="RESTRICT"), index=True
    )
    batch_number: Mapped[str] = mapped_column(String(100), index=True)
    expiry_date: Mapped[date] = mapped_column(Date, index=True)
    supplier_name: Mapped[str] = mapped_column(String(180))
    purchase_location: Mapped[str] = mapped_column(String(240))
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    purchased_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BatchStock(Base):
    __tablename__ = "batch_stocks"
    __table_args__ = (CheckConstraint("on_hand_quantity >= 0", name="ck_batch_stock_nonnegative"),)
    batch_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("batches.id", ondelete="RESTRICT"), primary_key=True
    )
    on_hand_quantity: Mapped[int] = mapped_column(Integer, default=0)
    disposition: Mapped[BatchDisposition] = mapped_column(
        Enum(BatchDisposition, native_enum=False), default=BatchDisposition.RELEASED, index=True
    )
    version: Mapped[int] = mapped_column(Integer, default=1)


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        CheckConstraint("total_amount >= 0", name="ck_sale_total_nonnegative"),
        CheckConstraint("payment_method IN ('cash', 'online')", name="ck_sale_payment_method"),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    sale_number: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    pharmacist_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    idempotency_key: Mapped[str] = mapped_column(String(80), unique=True)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    payment_method: Mapped[str] = mapped_column(String(20))
    sold_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SaleCustomer(Base):
    __tablename__ = "sale_customers"
    __table_args__ = (
        CheckConstraint("BTRIM(customer_name) <> ''", name="ck_sale_customer_name_present"),
        CheckConstraint("BTRIM(phone_number) <> ''", name="ck_sale_customer_phone_present"),
        CheckConstraint("BTRIM(address) <> ''", name="ck_sale_customer_address_present"),
    )
    sale_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"), primary_key=True
    )
    customer_name: Mapped[str] = mapped_column(String(160))
    phone_number: Mapped[str] = mapped_column(String(30))
    address: Mapped[str] = mapped_column(String(240))


class SaleFinancial(Base):
    __tablename__ = "sale_financials"
    __table_args__ = (
        CheckConstraint("subtotal_amount >= 0", name="ck_sale_financial_subtotal_nonnegative"),
        CheckConstraint("discount_amount >= 0", name="ck_sale_financial_discount_nonnegative"),
        CheckConstraint(
            "discount_amount <= subtotal_amount",
            name="ck_sale_financial_discount_not_above_subtotal",
        ),
        CheckConstraint("cost_amount >= 0", name="ck_sale_financial_cost_nonnegative"),
    )
    sale_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"), primary_key=True
    )
    subtotal_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    cost_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    profit_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class SaleLine(Base):
    __tablename__ = "sale_lines"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_sale_line_quantity_positive"),
        CheckConstraint("unit_price >= 0", name="ck_sale_line_price_nonnegative"),
        CheckConstraint("line_total >= 0", name="ck_sale_line_total_nonnegative"),
        CheckConstraint("cost_total >= 0", name="ck_sale_line_cost_nonnegative"),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    sale_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sales.id", ondelete="RESTRICT"), index=True
    )
    medicine_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("medicines.id", ondelete="RESTRICT"))
    batch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("batches.id", ondelete="RESTRICT"))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    cost_total: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class InventoryTransaction(Base):
    __tablename__ = "inventory_transactions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    transaction_number: Mapped[str] = mapped_column(String(40), unique=True)
    movement_type: Mapped[MovementType] = mapped_column(
        Enum(MovementType, native_enum=False), index=True
    )
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    sale_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sales.id", ondelete="RESTRICT"))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class InventoryTransactionLine(Base):
    __tablename__ = "inventory_transaction_lines"
    __table_args__ = (CheckConstraint("quantity_delta != 0", name="ck_inventory_delta_nonzero"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    transaction_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("inventory_transactions.id", ondelete="RESTRICT"), index=True
    )
    batch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("batches.id", ondelete="RESTRICT"))
    quantity_delta: Mapped[int] = mapped_column(Integer)
    balance_after: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    action: Mapped[str] = mapped_column(String(120), index=True)
    entity_type: Mapped[str] = mapped_column(String(80))
    entity_id: Mapped[str] = mapped_column(String(80))
    details: Mapped[str | None] = mapped_column(Text)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
