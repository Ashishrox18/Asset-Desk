"""Device ORM model."""

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utc_now


class Device(Base):
    """Represents a hardware asset record imported from CSV and editable by operators."""

    __tablename__ = "devices"

    asset_tag: Mapped[str] = mapped_column(String(32), primary_key=True, index=True)
    serial_number: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    device_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    manufacturer: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    assigned_to: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    country: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # Preserve raw date strings from CSV so invalid/non-ISO values are not silently altered
    purchase_date: Mapped[str] = mapped_column(String(32), nullable=False)
    warranty_end: Mapped[str] = mapped_column(String(32), nullable=False)
    purchase_date_parsed: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    warranty_end_parsed: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)

    cost: Mapped[float | None] = mapped_column(Float, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now, index=True
    )

    issues = relationship(
        "DataQualityIssue",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    suggestions = relationship(
        "AISuggestion",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
