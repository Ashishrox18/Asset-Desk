"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_sqlalchemy_url(raw_url: str) -> str:
    """Normalize postgres:// or postgresql:// URLs to SQLAlchemy psycopg3 driver."""
    cleaned = raw_url.strip().strip('"').strip("'")
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


class Settings(BaseSettings):
    """Typed runtime settings for Asset Desk backend."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env", "../.env.local", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Asset Desk API"
    app_version: str = "1.0.0"

    database_url: str = "sqlite:///./asset_desk.db"
    database_url_unpooled: str = ""
    csv_data_path: str = ""
    auto_import_on_startup: bool = True

    @property
    def resolved_csv_path(self) -> Path:
        if self.csv_data_path.strip():
            return Path(self.csv_data_path)
        for candidate in (
            Path.cwd() / "data" / "devices_setA.csv",
            Path.cwd().parent / "data" / "devices_setA.csv",
            Path(__file__).resolve().parents[3] / "data" / "devices_setA.csv",
            Path(__file__).resolve().parents[2] / "data" / "devices_setA.csv",
        ):
            if candidate.exists():
                return candidate
        return Path("data/devices_setA.csv")

    ai_provider: Literal["mock", "gemini", "groq"] = "mock"
    gemini_api_key: str = ""
    ai_model: str = "gemini-2.5-flash"
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"
    ai_timeout_seconds: float = 12.0
    ai_max_retries: int = 1

    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://localhost:8080"

    @field_validator("ai_provider", mode="before")
    @classmethod
    def normalize_provider(cls, value: str) -> str:
        if not value:
            return "mock"
        cleaned = str(value).strip().lower()
        return cleaned if cleaned in {"mock", "gemini", "groq"} else "mock"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        """Pooled connection URL for application traffic."""
        return normalize_sqlalchemy_url(self.database_url)

    @property
    def sqlalchemy_migration_url(self) -> str:
        """Direct (unpooled) connection URL for Alembic migrations when available."""
        raw = self.database_url_unpooled.strip() or self.database_url
        return normalize_sqlalchemy_url(raw)

    @property
    def effective_ai_provider(self) -> Literal["mock", "gemini", "groq"]:
        if self.ai_provider == "gemini" and self.gemini_api_key.strip():
            return "gemini"
        if self.ai_provider == "groq" and self.groq_api_key.strip():
            return "groq"
        return "mock"


@lru_cache
def get_settings() -> Settings:
    return Settings()
