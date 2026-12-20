"""Add Legal/Admin Clause Library table.

Revision ID: r5s6t7u8v9w0
Revises: q4r5s6t7u8v9
"""

import sqlalchemy as sa
from alembic import op

revision = 'r5s6t7u8v9w0'
down_revision = 'q4r5s6t7u8v9'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.create_table(
    'clauses',
    sa.Column('id', sa.String(length=32), primary_key=True),
    sa.Column('organization_id', sa.String(length=32), sa.ForeignKey('organizations.id'), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('category', sa.String(length=64), nullable=False, server_default='LEGAL'),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('is_mandatory', sa.Boolean(), nullable=False, server_default=sa.false()),
    sa.Column('is_locked', sa.Boolean(), nullable=False, server_default=sa.false()),
    sa.Column('created_by', sa.String(length=32), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
  )
  op.create_index('ix_clauses_organization_id', 'clauses', ['organization_id'])
  op.create_index('ix_clauses_org_category', 'clauses', ['organization_id', 'category'])


def downgrade() -> None:
  op.drop_index('ix_clauses_org_category', table_name='clauses')
  op.drop_index('ix_clauses_organization_id', table_name='clauses')
  op.drop_table('clauses')
