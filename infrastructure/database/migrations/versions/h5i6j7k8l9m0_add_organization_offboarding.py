"""Add offboarding tracking columns to organizations

Supports the tenant offboarding workflow with 7-year retention (governance/Tenant_Offboarding_Policy.md):
- offboarded_at: when offboarding was initiated
- offboarded_by: user who initiated offboarding
- offboarding_reason: optional reason for offboarding
- offboarding_status: current state (pending_archive, archived, purge_scheduled, purged, legal_hold)
- archive_export_path: path to the exported data archive
- archive_completed_at: when archive export was completed
- purge_scheduled_at: when automatic purge is scheduled (7 years from offboarded_at)
- purge_executed_at: when purge was actually executed
- legal_hold: boolean flag blocking purge
"""

import sqlalchemy as sa
from alembic import op

revision = 'h5i6j7k8l9m0'
down_revision = 'g4h5i6j7k8l9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('organizations', sa.Column('offboarded_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('offboarded_by', sa.String(32), nullable=True))
    op.add_column('organizations', sa.Column('offboarding_reason', sa.Text(), nullable=True))
    op.add_column('organizations', sa.Column('offboarding_status', sa.String(30), nullable=True))
    op.add_column('organizations', sa.Column('archive_export_path', sa.String(500), nullable=True))
    op.add_column('organizations', sa.Column('archive_completed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('purge_scheduled_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('purge_executed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('legal_hold', sa.Boolean(), nullable=False, server_default='false'))
    op.create_index('ix_organizations_offboarding_status', 'organizations', ['offboarding_status'])


def downgrade() -> None:
    op.drop_index('ix_organizations_offboarding_status', table_name='organizations')
    op.drop_column('organizations', 'legal_hold')
    op.drop_column('organizations', 'purge_executed_at')
    op.drop_column('organizations', 'purge_scheduled_at')
    op.drop_column('organizations', 'archive_completed_at')
    op.drop_column('organizations', 'archive_export_path')
    op.drop_column('organizations', 'offboarding_status')
    op.drop_column('organizations', 'offboarding_reason')
    op.drop_column('organizations', 'offboarded_by')
    op.drop_column('organizations', 'offboarded_at')