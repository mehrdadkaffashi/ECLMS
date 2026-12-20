"""Add self-service contract_requests table.

Revision ID: q4r5s6t7u8v9
Revises: p3q4r5s6t7u8
"""

import sqlalchemy as sa
from alembic import op

revision = 'q4r5s6t7u8v9'
down_revision = 'p3q4r5s6t7u8'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.create_table(
    'contract_requests',
    sa.Column('id', sa.String(length=32), primary_key=True),
    sa.Column('organization_id', sa.String(length=32), sa.ForeignKey('organizations.id'), nullable=False),
    sa.Column('request_number', sa.String(length=32), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('counterparty', sa.String(length=200), nullable=False),
    sa.Column('department', sa.String(length=120), nullable=True),
    sa.Column('contract_type', sa.String(length=80), nullable=False, server_default='GENERAL'),
    sa.Column('estimated_value', sa.Numeric(precision=18, scale=2), nullable=True),
    sa.Column('currency', sa.String(length=8), nullable=False, server_default='IRR'),
    sa.Column('desired_effective_date', sa.Date(), nullable=True),
    sa.Column('desired_expiry_date', sa.Date(), nullable=True),
    sa.Column('urgency', sa.String(length=16), nullable=False, server_default='NORMAL'),
    sa.Column('justification', sa.Text(), nullable=True),
    sa.Column('status', sa.String(length=24), nullable=False, server_default='SUBMITTED'),
    sa.Column('requester_id', sa.String(length=32), nullable=False),
    sa.Column('assigned_manager_id', sa.String(length=32), nullable=True),
    sa.Column('linked_contract_id', sa.String(length=32), sa.ForeignKey('contracts.id'), nullable=True),
    sa.Column('triage_notes', sa.Text(), nullable=True),
    sa.Column('attachment_name', sa.String(length=300), nullable=True),
    sa.Column('attachment_path', sa.String(length=500), nullable=True),
    sa.Column('attachment_content_type', sa.String(length=120), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.UniqueConstraint('organization_id', 'request_number', name='uq_contract_requests_org_number'),
  )
  op.create_index('ix_contract_requests_organization_id', 'contract_requests', ['organization_id'])
  op.create_index('ix_contract_requests_request_number', 'contract_requests', ['request_number'])
  op.create_index('ix_contract_requests_status', 'contract_requests', ['status'])
  op.create_index('ix_contract_requests_requester_id', 'contract_requests', ['requester_id'])
  op.create_index('ix_contract_requests_org_status', 'contract_requests', ['organization_id', 'status'])
  op.create_index('ix_contract_requests_org_created_at', 'contract_requests', ['organization_id', 'created_at'])


def downgrade() -> None:
  op.drop_index('ix_contract_requests_org_created_at', table_name='contract_requests')
  op.drop_index('ix_contract_requests_org_status', table_name='contract_requests')
  op.drop_index('ix_contract_requests_requester_id', table_name='contract_requests')
  op.drop_index('ix_contract_requests_status', table_name='contract_requests')
  op.drop_index('ix_contract_requests_request_number', table_name='contract_requests')
  op.drop_index('ix_contract_requests_organization_id', table_name='contract_requests')
  op.drop_table('contract_requests')
