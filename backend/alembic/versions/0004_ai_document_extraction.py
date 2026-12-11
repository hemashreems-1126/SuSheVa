"""AI-first upgrade: store AI-extracted fields for uploaded documents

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


def downgrade() -> None:
    with op.batch_alter_table("digital_evidence", schema=None) as batch_op:
        batch_op.drop_column("ai_extraction_json")
