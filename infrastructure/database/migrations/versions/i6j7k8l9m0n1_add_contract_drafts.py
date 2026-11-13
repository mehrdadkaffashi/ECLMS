"""Add organization-scoped resumable contract drafts."""

import sqlalchemy as sa
from alembic import op

revision = 'i6j7k8l9m0n1'
down_revision = 'h5i6j7k8l9m0'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'contract_drafts',
        sa.Column('id', sa.String(length=32), nullable=False),
        sa.Column('organization_id', sa.String(length=32), nullable=False),
        sa.Column('owner_id', sa.String(length=32), nullable=False),
        sa.Column('template_key', sa.String(length=64), nullable=False),
        sa.Column('payload_json', sa.Text(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_contract_drafts_organization_id', 'contract_drafts', ['organization_id'])
    op.create_index('ix_contract_drafts_owner_id', 'contract_drafts', ['owner_id'])


def downgrade() -> None:
    op.drop_index('ix_contract_drafts_owner_id', table_name='contract_drafts')
    op.drop_index('ix_contract_drafts_organization_id', table_name='contract_drafts')
    op.drop_table('contract_drafts')
