"""FastAPI application entry point with safe startup initialization."""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any, cast

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app import models as _models  # noqa: F401
from app.api.routes import audit, copilot, dashboard, devices, health, quality, suggestions
from app.core.config import get_settings
from app.core.errors import (
    AppError,
    app_error_handler,
    generic_error_handler,
    validation_error_handler,
)
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.services.csv_import import import_devices_from_csv
from app.services.data_quality import reconcile_data_quality_issues

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("asset_desk")


def bootstrap_initial_data() -> None:
    """Create schema if absent, idempotently import CSV data, and reconcile quality rules."""
    settings = get_settings()
    Base.metadata.create_all(bind=engine)
    if settings.auto_import_on_startup:
        with SessionLocal() as db:
            summary = import_devices_from_csv(db, settings.resolved_csv_path)
            dq_summary = reconcile_data_quality_issues(db)
            logger.info("Startup bootstrap complete: import=%s dq=%s", summary, dq_summary)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    bootstrap_initial_data()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Enterprise Hardware Asset Management & Human-Approved AI Data Quality API",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    application.add_exception_handler(AppError, cast(Any, app_error_handler))
    application.add_exception_handler(RequestValidationError, cast(Any, validation_error_handler))
    application.add_exception_handler(Exception, generic_error_handler)

    application.include_router(health.router, prefix="/api")
    application.include_router(devices.router, prefix="/api")
    application.include_router(dashboard.router, prefix="/api")
    application.include_router(quality.router, prefix="/api")
    application.include_router(suggestions.router, prefix="/api")
    application.include_router(copilot.router, prefix="/api")
    application.include_router(audit.router, prefix="/api")

    return application


app = create_app()
