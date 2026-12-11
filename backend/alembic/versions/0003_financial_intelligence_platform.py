"""financial intelligence platform modules A-P

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-11 15:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add extended transaction provenance, case workspace columns, and Modules A-P tables."""
    with op.batch_alter_table("transactions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("payment_reference", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("source_institution", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("txn_status", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("source_dataset", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("evidence_ref", sa.String(length=128), nullable=True))
        batch_op.create_index(batch_op.f("ix_transactions_payment_reference"), ["payment_reference"], unique=False)
        batch_op.create_index(batch_op.f("ix_transactions_source_dataset"), ["source_dataset"], unique=False)

    with op.batch_alter_table("investigation_cases", schema=None) as batch_op:
        batch_op.alter_column("alert_id", existing_type=sa.String(length=64), nullable=True)
        batch_op.add_column(sa.Column("title", sa.String(length=255), nullable=True))
        batch_op.add_column(sa.Column("priority", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("assigned_to", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("complaint_ref", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("reported_loss_amount", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("origin_txn_id", sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column("fiu_workflow_status", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("allowed_roles_json", sa.JSON(), nullable=True))
        batch_op.create_index(batch_op.f("ix_investigation_cases_assigned_to"), ["assigned_to"], unique=False)
        batch_op.create_index(batch_op.f("ix_investigation_cases_complaint_ref"), ["complaint_ref"], unique=False)

    op.create_table(
        "ingestion_batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_id", sa.String(length=64), nullable=False),
        sa.Column("source_name", sa.String(length=255), nullable=False),
        sa.Column("file_format", sa.String(length=32), nullable=False),
        sa.Column("institution_name", sa.String(length=128), nullable=True),
        sa.Column("uploaded_by", sa.String(length=128), nullable=True),
        sa.Column("total_rows", sa.Integer(), nullable=True),
        sa.Column("imported_rows", sa.Integer(), nullable=True),
        sa.Column("duplicate_rows", sa.Integer(), nullable=True),
        sa.Column("invalid_rows", sa.Integer(), nullable=True),
        sa.Column("validation_errors_json", sa.JSON(), nullable=True),
        sa.Column("column_mapping_json", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_ingestion_batches_batch_id"), "ingestion_batches", ["batch_id"], unique=True)

    op.create_table(
        "digital_evidence",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("evidence_id", sa.String(length=64), nullable=False),
        sa.Column("case_id", sa.String(length=64), sa.ForeignKey("investigation_cases.case_id"), nullable=True),
        sa.Column("account_id", sa.String(length=64), nullable=True),
        sa.Column("txn_id", sa.String(length=64), nullable=True),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=128), nullable=True),
        sa.Column("file_size_bytes", sa.Integer(), nullable=True),
        sa.Column("sha256_hash", sa.String(length=64), nullable=False),
        sa.Column("storage_path", sa.String(length=512), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("tags_json", sa.JSON(), nullable=True),
        sa.Column("uploaded_by", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_digital_evidence_evidence_id"), "digital_evidence", ["evidence_id"], unique=True)
    op.create_index(op.f("ix_digital_evidence_case_id"), "digital_evidence", ["case_id"], unique=False)
    op.create_index(op.f("ix_digital_evidence_account_id"), "digital_evidence", ["account_id"], unique=False)
    op.create_index(op.f("ix_digital_evidence_txn_id"), "digital_evidence", ["txn_id"], unique=False)
    op.create_index(op.f("ix_digital_evidence_sha256_hash"), "digital_evidence", ["sha256_hash"], unique=False)

    op.create_table(
        "evidence_access_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("evidence_id", sa.String(length=64), sa.ForeignKey("digital_evidence.evidence_id"), nullable=False),
        sa.Column("actor", sa.String(length=128), nullable=False),
        sa.Column("action", sa.String(length=32), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("timestamp", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_evidence_access_logs_evidence_id"), "evidence_access_logs", ["evidence_id"], unique=False)

    op.create_table(
        "case_tasks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("case_id", sa.String(length=64), sa.ForeignKey("investigation_cases.case_id"), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("assigned_to", sa.String(length=128), nullable=True),
        sa.Column("priority", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=True),
        sa.Column("due_date", sa.String(length=32), nullable=True),
        sa.Column("created_by", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_case_tasks_case_id"), "case_tasks", ["case_id"], unique=False)

    op.create_table(
        "case_comments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("case_id", sa.String(length=64), sa.ForeignKey("investigation_cases.case_id"), nullable=False),
        sa.Column("author", sa.String(length=128), nullable=False),
        sa.Column("author_role", sa.String(length=64), nullable=True),
        sa.Column("comment_type", sa.String(length=32), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("linked_txn_id", sa.String(length=64), nullable=True),
        sa.Column("linked_account_id", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_case_comments_case_id"), "case_comments", ["case_id"], unique=False)

    op.create_table(
        "fund_recovery_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("recovery_id", sa.String(length=64), nullable=False),
        sa.Column("case_id", sa.String(length=64), sa.ForeignKey("investigation_cases.case_id"), nullable=False),
        sa.Column("txn_id", sa.String(length=64), nullable=True),
        sa.Column("account_id", sa.String(length=64), nullable=True),
        sa.Column("institution_name", sa.String(length=128), nullable=True),
        sa.Column("reported_amount", sa.String(length=32), nullable=True),
        sa.Column("identified_amount", sa.String(length=32), nullable=True),
        sa.Column("traced_amount", sa.String(length=32), nullable=True),
        sa.Column("notified_amount", sa.String(length=32), nullable=True),
        sa.Column("bank_action_amount", sa.String(length=32), nullable=True),
        sa.Column("frozen_amount", sa.String(length=32), nullable=True),
        sa.Column("recovered_amount", sa.String(length=32), nullable=True),
        sa.Column("untraced_amount", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=True),
        sa.Column("bank_reference", sa.String(length=128), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_fund_recovery_records_recovery_id"), "fund_recovery_records", ["recovery_id"], unique=True)
    op.create_index(op.f("ix_fund_recovery_records_case_id"), "fund_recovery_records", ["case_id"], unique=False)
    op.create_index(op.f("ix_fund_recovery_records_txn_id"), "fund_recovery_records", ["txn_id"], unique=False)
    op.create_index(op.f("ix_fund_recovery_records_account_id"), "fund_recovery_records", ["account_id"], unique=False)

    op.create_table(
        "fund_recovery_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("recovery_id", sa.String(length=64), sa.ForeignKey("fund_recovery_records.recovery_id"), nullable=False),
        sa.Column("previous_status", sa.String(length=32), nullable=True),
        sa.Column("new_status", sa.String(length=32), nullable=False),
        sa.Column("amount_delta", sa.String(length=32), nullable=True),
        sa.Column("actor", sa.String(length=128), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("timestamp", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_fund_recovery_events_recovery_id"), "fund_recovery_events", ["recovery_id"], unique=False)

    op.create_table(
        "assistant_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("case_id", sa.String(length=64), nullable=True),
        sa.Column("session_id", sa.String(length=64), nullable=False),
        sa.Column("actor", sa.String(length=128), nullable=True),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("tools_used_json", sa.JSON(), nullable=True),
        sa.Column("citations_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index(op.f("ix_assistant_messages_case_id"), "assistant_messages", ["case_id"], unique=False)
    op.create_index(op.f("ix_assistant_messages_session_id"), "assistant_messages", ["session_id"], unique=False)


def downgrade() -> None:
    op.drop_table("assistant_messages")
    op.drop_table("fund_recovery_events")
    op.drop_table("fund_recovery_records")
    op.drop_table("case_comments")
    op.drop_table("case_tasks")
    op.drop_table("evidence_access_logs")
    op.drop_table("digital_evidence")
    op.drop_table("ingestion_batches")

    with op.batch_alter_table("investigation_cases", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_investigation_cases_complaint_ref"))
        batch_op.drop_index(batch_op.f("ix_investigation_cases_assigned_to"))
        batch_op.drop_column("allowed_roles_json")
        batch_op.drop_column("fiu_workflow_status")
        batch_op.drop_column("origin_txn_id")
        batch_op.drop_column("reported_loss_amount")
        batch_op.drop_column("complaint_ref")
        batch_op.drop_column("assigned_to")
        batch_op.drop_column("priority")
        batch_op.drop_column("title")

    with op.batch_alter_table("transactions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_transactions_source_dataset"))
        batch_op.drop_index(batch_op.f("ix_transactions_payment_reference"))
        batch_op.drop_column("evidence_ref")
        batch_op.drop_column("source_dataset")
        batch_op.drop_column("txn_status")
        batch_op.drop_column("source_institution")
        batch_op.drop_column("payment_reference")
