"""add ai metadata to contract versions

Versions created by applying AI suggestions carry provenance so any reader
can see who applied which AI-generated change and when. The column is a
nullable JSON text blob: hand-authored versions leave it null.
"""

import sqlalchemy as sa
from alembic import op

revision = 'a8b9c0d1e2f3'
down_revision = 'f3a4b5c6d7e8'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.add_column('contract_versions', sa.Column('ai_metadata_json', sa.Text(), nullable=True))


def downgrade() -> None:
  op.drop_column('contract_versions', 'ai_metadata_json')
