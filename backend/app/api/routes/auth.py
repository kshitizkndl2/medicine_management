import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import APIRouter, Cookie, HTTPException, Request, Response, status
from sqlalchemy import select, update

from app.api.deps import CurrentUser, SessionDep
from app.core.config import settings
from app.core.rate_limit import LoginRateLimiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    permissions_for,
    refresh_jti_hash,
    verify_password,
)
from app.db.models import RefreshSession, Role, User
from app.schemas.api import AuthResponse, LoginRequest, UserResponse

router = APIRouter(prefix="/auth", tags=["auth"])
REFRESH_COOKIE = "pharmacy_refresh"
login_limiter = LoginRateLimiter(settings.login_attempts, settings.login_window_seconds)


def user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        role="admin",
        permissions=permissions_for(user.role),
    )


def set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=settings.refresh_token_days * 24 * 60 * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api/auth",
    )


def is_expired(value: datetime) -> bool:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value <= datetime.now(UTC)


@router.post("/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: SessionDep,
) -> AuthResponse:
    client_ip = request.client.host if request.client else "unknown"
    limit_key = login_limiter.key(client_ip, payload.username)
    retry_after = await login_limiter.register(limit_key)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in attempts; try again later",
            headers={"Retry-After": str(retry_after)},
        )
    user = await session.scalar(select(User).where(User.username == payload.username.lower()))
    if (
        not user
        or not user.is_active
        or user.role != Role.SUPER_ADMIN
        or not verify_password(payload.password, user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password"
        )

    await login_limiter.clear(limit_key)
    jti = secrets.token_hex(24)
    session.add(
        RefreshSession(
            user_id=user.id,
            jti_hash=refresh_jti_hash(jti),
            expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_days),
        )
    )
    refresh = create_refresh_token(user_id=str(user.id), token_version=user.token_version, jti=jti)
    set_refresh_cookie(response, refresh)
    return AuthResponse(
        access_token=create_access_token(
            user_id=str(user.id), role=user.role, token_version=user.token_version
        ),
        user=user_response(user),
    )


@router.post("/refresh", response_model=AuthResponse)
async def refresh_access_token(
    response: Response,
    session: SessionDep,
    refresh_cookie: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None,
) -> AuthResponse:
    if not refresh_cookie:
        raise HTTPException(status_code=401, detail="Refresh session not found")
    try:
        payload = decode_token(refresh_cookie, expected_kind="refresh")
        user_id = uuid.UUID(payload["sub"])
        jti = str(payload["jti"])
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Invalid refresh session") from exc

    stored = await session.scalar(
        select(RefreshSession)
        .where(RefreshSession.jti_hash == refresh_jti_hash(jti))
        .with_for_update()
    )
    user = await session.get(User, user_id)
    if (
        not stored
        or not user
        or not user.is_active
        or user.role != Role.SUPER_ADMIN
        or is_expired(stored.expires_at)
    ):
        raise HTTPException(status_code=401, detail="Refresh session expired")
    if stored.revoked_at:
        await session.execute(
            update(RefreshSession)
            .where(RefreshSession.user_id == user.id, RefreshSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
        user.token_version += 1
        raise HTTPException(
            status_code=401, detail="Refresh token reuse detected; sessions revoked"
        )
    if user.token_version != int(payload.get("token_version", 0)):
        raise HTTPException(status_code=401, detail="Refresh session revoked")

    new_jti = secrets.token_hex(24)
    new_hash = refresh_jti_hash(new_jti)
    stored.revoked_at = datetime.now(UTC)
    stored.replaced_by_hash = new_hash
    session.add(
        RefreshSession(
            user_id=user.id,
            jti_hash=new_hash,
            expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_days),
        )
    )
    refresh = create_refresh_token(
        user_id=str(user.id), token_version=user.token_version, jti=new_jti
    )
    set_refresh_cookie(response, refresh)
    return AuthResponse(
        access_token=create_access_token(
            user_id=str(user.id), role=user.role, token_version=user.token_version
        ),
        user=user_response(user),
    )


@router.post("/logout", status_code=204)
async def logout(
    response: Response,
    session: SessionDep,
    refresh_cookie: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None,
) -> None:
    if refresh_cookie:
        try:
            payload = decode_token(refresh_cookie, expected_kind="refresh")
            stored = await session.scalar(
                select(RefreshSession).where(
                    RefreshSession.jti_hash == refresh_jti_hash(str(payload["jti"]))
                )
            )
            if stored and not stored.revoked_at:
                stored.revoked_at = datetime.now(UTC)
        except (jwt.InvalidTokenError, KeyError):
            pass
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")


@router.get("/me", response_model=UserResponse)
async def me(user: CurrentUser) -> UserResponse:
    return user_response(user)
