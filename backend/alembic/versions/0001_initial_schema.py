"""Initial Asset Desk database schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-02 15:05:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "devices",
        sa.Column("asset_tag", sa.String(length=32), nullable=False),
        sa.Column("serial_number", sa.String(length=64), nullable=True),
        sa.Column("device_type", sa.String(length=32), nullable=False),
        sa.Column("manufacturer", sa.String(length=64), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("assigned_to", sa.String(length=128), nullable=True),
        sa.Column("country", sa.String(length=64), nullable=False),
        sa.Column("purchase_date", sa.String(length=32), nullable=False),
        sa.Column("warranty_end", sa.String(length=32), nullable=False),
        sa.Column("purchase_date_parsed", sa.Date(), nullable=True),
        sa.Column("warranty_end_parsed", sa.Date(), nullable=True),
        sa.Column("cost", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("asset_tag"),
    )
    op.create_index("ix_devices_asset_tag", "devices", ["asset_tag"])
    op.create_index("ix_devices_serial_number", "devices", ["serial_number"])
    op.create_index("ix_devices_device_type", "devices", ["device_type"])
    op.create_index("ix_devices_manufacturer", "devices", ["manufacturer"])
    op.create_index("ix_devices_status", "devices", ["status"])
    op.create_index("ix_devices_assigned_to", "devices", ["assigned_to"])
    op.create_index("ix_devices_country", "devices", ["country"])
    op.create_index("ix_devices_purchase_date_parsed", "devices", ["purchase_date_parsed"])
    op.create_index("ix_devices_warranty_end_parsed", "devices", ["warranty_end_parsed"])
    op.create_index("ix_devices_updated_at", "devices", ["updated_at"])

    op.create_table(
        "data_quality_issues",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("issue_key", sa.String(length=128), nullable=False),
        sa.Column("asset_tag", sa.String(length=32), nullable=False),
        sa.Column("field_name", sa.String(length=64), nullable=False),
        sa.Column("issue_type", sa.String(length=64), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("original_value", sa.Text(), nullable=True),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("suggested_correction", sa.Text(), nullable=True),
        sa.Column("resolution_status", sa.String(length=24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["asset_tag"], ["devices.asset_tag"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("issue_key"),
    )
    op.create_index("ix_dq_issues_issue_key", "data_quality_issues", ["issue_key"], unique=True)
    op.create_index("ix_dq_issues_asset_tag", "data_quality_issues", ["asset_tag"])
    op.create_index("ix_dq_issues_field_name", "data_quality_issues", ["field_name"])
    op.create_index("ix_dq_issues_issue_type", "data_quality_issues", ["issue_type"])
    op.create_index("ix_dq_issues_severity", "data_quality_issues", ["severity"])
    op.create_index("ix_dq_issues_resolution_status", "data_quality_issues", ["resolution_status"])

    op.create_table(
        "ai_suggestions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("issue_id", sa.String(length=36), nullable=True),
        sa.Column("asset_tag", sa.String(length=32), nullable=False),
        sa.Column("field_name", sa.String(length=64), nullable=False),
        sa.Column("original_value", sa.Text(), nullable=True),
        sa.Column("suggested_value", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("model_name", sa.String(length=64), nullable=False),
        sa.Column("is_mock", sa.Boolean(), nullable=False),
        sa.Column("validation_status", sa.String(length=24), nullable=False),
        sa.Column("review_status", sa.String(length=24), nullable=False),
        sa.Column("reviewed_by", sa.String(length=64), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["asset_tag"], ["devices.asset_tag"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["issue_id"], ["data_quality_issues.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_ai_suggestions_issue_id", "ai_suggestions", ["issue_id"])
    op.create_index("ix_ai_suggestions_asset_tag", "ai_suggestions", ["asset_tag"])
    op.create_index("ix_ai_suggestions_review_status", "ai_suggestions", ["review_status"])
    op.create_index("ix_ai_suggestions_created_at", "ai_suggestions", ["created_at"])

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("asset_tag", sa.String(length=32), nullable=True),
        sa.Column("actor", sa.String(length=64), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
    op.create_index("ix_audit_logs_asset_tag", "audit_logs", ["asset_tag"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("ai_suggestions")
    op.drop_table("data_quality_issues")
    op.drop_table("devices")
