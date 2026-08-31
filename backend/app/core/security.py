import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash

from app.core.config import settings
from app.db.models import Role

password_hash = PasswordHash.recommended()

ROLE_PERMISSIONS: dict[Role, tuple[str, ...]] = {
    Role.SUPER_ADMIN: (
        "dashboard.read",
        "inventory.read",
        "inventory.manage",
        "sales.read",
        "sales.create",
        "audit.read",
    ),
}


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    return password_hash.verify(password, encoded)


def permissions_for(role: Role) -> list[str]:
    return list(ROLE_PERMISSIONS.get(role, ()))


def create_access_token(*, user_id: str, role: Role, token_version: int) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": user_id,
        "role": "admin" if role == Role.SUPER_ADMIN else "inactive",
        "permissions": permissions_for(role),
        "token_version": token_version,
        "kind": "access",
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "iss": "arogya-pharmacy",
        "aud": "arogya-web",
        "jti": secrets.token_hex(16),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def create_refresh_token(*, user_id: str, token_version: int, jti: str) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": user_id,
            "token_version": token_version,
            "kind": "refresh",
            "iat": now,
            "nbf": now,
            "exp": now + timedelta(days=settings.refresh_token_days),
            "iss": "arogya-pharmacy",
            "aud": "arogya-web",
            "jti": jti,
        },
        settings.jwt_secret,
        algorithm="HS256",
    )


def decode_token(token: str, *, expected_kind: str) -> dict[str, Any]:
    payload = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=["HS256"],
        audience="arogya-web",
        issuer="arogya-pharmacy",
    )
    if payload.get("kind") != expected_kind:
        raise jwt.InvalidTokenError("Incorrect token kind")
    return payload


def refresh_jti_hash(jti: str) -> str:
    return hashlib.sha256(jti.encode()).hexdigest()
