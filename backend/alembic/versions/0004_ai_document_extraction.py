"""AI-first upgrade: AI-extracted document fields; indexed filing decision/tier for the review inbox

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("digital_evidence", schema=None) as batch_op:
        batch_op.add_column(sa.Column("ai_extraction_json", sa.JSON(), nullable=True))
    with op.batch_alter_table("investigation_cases", schema=None) as batch_op:
        batch_op.add_column(sa.Column("filing_decision_code", sa.String(length=16), nullable=True))
        batch_op.add_column(sa.Column("filing_tier_code", sa.String(length=32), nullable=True))
        batch_op.create_index("ix_investigation_cases_filing_decision_code", ["filing_decision_code"])
        batch_op.create_index("ix_investigation_cases_filing_tier_code", ["filing_tier_code"])

    # Backfill from the stored report JSON.
    import json
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, sar_narrative_json FROM investigation_cases")).fetchall()
    for row_id, raw in rows:
        nar = raw if isinstance(raw, dict) else (json.loads(raw) if raw else {})
        fd = (nar or {}).get("filing_decision") or {}
        if fd:
            conn.execute(sa.text("UPDATE investigation_cases SET filing_decision_code = :d, filing_tier_code = :t WHERE id = :i"),
                         {"d": fd.get("decision"), "t": fd.get("tier"), "i": row_id})


def downgrade() -> None:
    with op.batch_alter_table("investigation_cases", schema=None) as batch_op:
        batch_op.drop_index("ix_investigation_cases_filing_tier_code")
        batch_op.drop_index("ix_investigation_cases_filing_decision_code")
        batch_op.drop_column("filing_tier_code")
        batch_op.drop_column("filing_decision_code")
    with op.batch_alter_table("digital_evidence", schema=None) as batch_op:
        batch_op.drop_column("ai_extraction_json")
