import asyncio
import getpass
import sys
from datetime import UTC, datetime

from sqlalchemy import select, update

from app.core.security import hash_password
from app.db.models import AuditEvent, RefreshSession, Role, User
from app.db.session import SessionLocal, engine


async def reset_password() -> None:
    username = input("Existing admin username: ").strip().lower()
    password = getpass.getpass("New password (minimum 12 characters): ")
    confirmation = getpass.getpass("Confirm new password: ")
    if len(password) < 12 or len(password) > 128:
        raise ValueError("Password must contain between 12 and 128 characters")
    if password != confirmation:
        raise ValueError("Passwords do not match")

    async with SessionLocal() as session:
        async with session.begin():
            admin = await session.scalar(
                select(User).where(
                    User.username == username,
                    User.role == Role.SUPER_ADMIN,
                    User.is_active.is_(True),
                )
            )
            if not admin:
                raise ValueError("Active administrator not found")

            admin.password_hash = hash_password(password)
            admin.token_version += 1
            await session.execute(
                update(RefreshSession)
                .where(
                    RefreshSession.user_id == admin.id,
                    RefreshSession.revoked_at.is_(None),
                )
                .values(revoked_at=datetime.now(UTC))
            )
            session.add(
                AuditEvent(
                    actor_id=admin.id,
                    action="admin.password_reset",
                    entity_type="user",
                    entity_id=str(admin.id),
                    details=f"Reset password and revoked sessions for {admin.username}",
                )
            )
    print(f"Password reset for administrator '{username}'")


async def main() -> None:
    try:
        await reset_password()
    except (EOFError, KeyboardInterrupt):
        print("\nPassword reset cancelled", file=sys.stderr)
        raise SystemExit(1) from None
    except ValueError as exc:
        print(f"Password was not reset: {exc}", file=sys.stderr)
        raise SystemExit(1) from None
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
