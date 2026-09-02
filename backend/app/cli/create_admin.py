import asyncio
import getpass
import sys

from sqlalchemy import select

from app.core.security import hash_password
from app.db.models import AuditEvent, Role, User
from app.db.session import SessionLocal, engine


def required_input(label: str, *, minimum: int, maximum: int) -> str:
    value = input(label).strip()
    if not minimum <= len(value) <= maximum:
        raise ValueError(f"Value must contain between {minimum} and {maximum} characters")
    return value


async def create_admin() -> None:
    username = required_input("Admin username: ", minimum=3, maximum=80).lower()
    full_name = required_input("Admin full name: ", minimum=2, maximum=160)
    password = getpass.getpass("Admin password (minimum 12 characters): ")
    confirmation = getpass.getpass("Confirm admin password: ")
    if len(password) < 12 or len(password) > 128:
        raise ValueError("Password must contain between 12 and 128 characters")
    if password != confirmation:
        raise ValueError("Passwords do not match")

    async with SessionLocal() as session:
        async with session.begin():
            existing_admin = await session.scalar(
                select(User).where(User.role == Role.SUPER_ADMIN).limit(1)
            )
            if existing_admin:
                raise ValueError(
                    "An administrator already exists; no production account was changed"
                )
            existing_username = await session.scalar(
                select(User).where(User.username == username).limit(1)
            )
            if existing_username:
                raise ValueError("That username already exists")

            admin = User(
                username=username,
                full_name=full_name,
                password_hash=hash_password(password),
                role=Role.SUPER_ADMIN,
            )
            session.add(admin)
            await session.flush()
            session.add(
                AuditEvent(
                    actor_id=admin.id,
                    action="admin.bootstrapped",
                    entity_type="user",
                    entity_id=str(admin.id),
                    details=f"Created initial production administrator {admin.username}",
                )
            )
    print(f"Administrator '{username}' created successfully")


async def main() -> None:
    try:
        await create_admin()
    except (EOFError, KeyboardInterrupt):
        print("\nAdministrator creation cancelled", file=sys.stderr)
        raise SystemExit(1) from None
    except ValueError as exc:
        print(f"Administrator was not created: {exc}", file=sys.stderr)
        raise SystemExit(1) from None
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
