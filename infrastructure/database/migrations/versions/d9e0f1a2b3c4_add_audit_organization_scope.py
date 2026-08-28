"""add organization scope to audit events (tenancy isolation, ADR-007)

The audit trail had no tenant column, so any ``user.manage`` holder could
read and export every tenant's events.  Backfill uses the organization id
already recorded in the event payload metadata where available.
"""

import sqlalchemy as sa
from alembic import op

revision = 'd9e0f1a2b3c4'
down_revision = 'c8d9e0f1a2b3'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.add_column('audit_events', sa.Column('organization_id', sa.String(length=32), nullable=True))
  op.create_index('ix_audit_events_organization_id', 'audit_events', ['organization_id'])

  # Backfill from contracts for contract-scoped events; anything else stays
  # NULL and is treated as infrastructure-level (visible to no tenant list).
  op.execute(
    """
    UPDATE audit_events
       SET organization_id = (
             SELECT c.organization_id FROM contracts c WHERE c.id = audit_events.entity_id
           )
     WHERE entity_type = 'contract'
       AND organization_id IS NULL
    """
  )


def downgrade() -> None:
  op.drop_index('ix_audit_events_organization_id', table_name='audit_events')
  op.drop_column('audit_events', 'organization_id')
