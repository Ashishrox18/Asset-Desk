"""Isolated test database and FastAPI TestClient fixtures."""

from collections.abc import Generator
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app import models as _models  # noqa: F401
from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.services.csv_import import import_devices_from_csv
from app.services.data_quality import reconcile_data_quality_issues

CSV_PATH = Path(__file__).resolve().parents[2] / "data" / "devices_setA.csv"


@pytest.fixture()
def db_session(tmp_path: Path) -> Generator[Session, None, None]:
    db_file = tmp_path / "test_asset_desk.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as session:
        import_devices_from_csv(session, CSV_PATH)
        reconcile_data_quality_issues(session)
        yield session


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[TestClient, None, None]:
    db_file = tmp_path / "api_test.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as seed_session:
        import_devices_from_csv(seed_session, CSV_PATH)
        reconcile_data_quality_issues(seed_session)

    # Prevent FastAPI lifespan from touching external Neon/dev DB during isolated tests
    import app.main as app_main

    monkeypatch.setattr(app_main, "bootstrap_initial_data", lambda: None)

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    def override_settings() -> Settings:
        settings_cls = cast(Any, Settings)
        return cast(
            Settings,
            settings_cls(
                _env_file=None,
                database_url=f"sqlite:///{db_file}",
                csv_data_path=str(CSV_PATH),
                auto_import_on_startup=False,
                ai_provider="mock",
                gemini_api_key="",
                groq_api_key="",
            ),
        )

    app = create_app()
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = override_settings

    with TestClient(app) as test_client:
        yield test_client
