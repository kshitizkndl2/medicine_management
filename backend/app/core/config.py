from functools import lru_cache
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Arogya Pharmacy"
    api_prefix: str = "/api"
    app_env: Literal["development", "test", "staging", "production"] = "development"
    database_url: str = "postgresql+asyncpg://pharmacy:pharmacy@localhost:5432/pharmacy"
    jwt_secret: str = "development-only-change-this-secret-key"
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    login_attempts: int = 5
    login_window_seconds: int = 900
    cors_origins: str = "http://localhost:5173"
    allowed_hosts: str = "localhost,127.0.0.1"
    pharmacy_timezone: str = "Asia/Kathmandu"
    cookie_secure: bool = False
    auto_create_tables: bool = True
    auto_seed: bool = True
    api_docs_enabled: bool = True

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url")
    @classmethod
    def require_postgresql(cls, value: str) -> str:
        if not value.startswith("postgresql+asyncpg://"):
            raise ValueError("DATABASE_URL must use PostgreSQL with the asyncpg driver")
        return value

    @model_validator(mode="after")
    def validate_deployment_security(self) -> "Settings":
        if self.app_env != "production":
            return self

        errors: list[str] = []
        if (
            len(self.jwt_secret) < 64
            or self.jwt_secret == "development-only-change-this-secret-key"
        ):
            errors.append("JWT_SECRET must be a unique value containing at least 64 characters")
        if not self.cookie_secure:
            errors.append("COOKIE_SECURE must be true")
        if self.auto_create_tables:
            errors.append("AUTO_CREATE_TABLES must be false; use Alembic migrations")
        if self.auto_seed:
            errors.append("AUTO_SEED must be false in production")
        if not self.cors_origin_list or any(
            not origin.startswith("https://") for origin in self.cors_origin_list
        ):
            errors.append("CORS_ORIGINS must contain only HTTPS origins")
        if not self.allowed_host_list or "*" in self.allowed_host_list:
            errors.append("ALLOWED_HOSTS must explicitly list the production hostnames")
        if self.api_docs_enabled:
            errors.append("API_DOCS_ENABLED must be false in production")
        if self.login_attempts < 3 or self.login_window_seconds < 60:
            errors.append("Login rate limiting cannot be disabled in production")
        if errors:
            raise ValueError("Unsafe production configuration: " + "; ".join(errors))
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def allowed_host_list(self) -> list[str]:
        return [host.strip() for host in self.allowed_hosts.split(",") if host.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
