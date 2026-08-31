import secrets
from datetime import UTC, datetime, time
from zoneinfo import ZoneInfo

from app.core.config import settings


def document_number(prefix: str) -> str:
    timestamp = datetime.now(UTC).strftime("%y%m%d%H%M%S")
    return f"{prefix}-{timestamp}-{secrets.token_hex(2).upper()}"


def business_today():
    return datetime.now(ZoneInfo(settings.pharmacy_timezone)).date()


def business_day_start_utc() -> datetime:
    local_start = datetime.combine(
        business_today(),
        time.min,
        tzinfo=ZoneInfo(settings.pharmacy_timezone),
    )
    return local_start.astimezone(UTC)
