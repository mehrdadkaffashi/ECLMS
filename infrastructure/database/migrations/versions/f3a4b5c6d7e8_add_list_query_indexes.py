"""add composite indexes for org-scoped list queries (roadmap item 9.8)

List endpoints filter on organization_id plus a sort/status column. Single-
column indexes already exist; these composites match the actual WHERE + ORDER
BY shapes so PostgreSQL can satisfy the query from one index.
"""

from alembic import op

revision = 'f3a4b5c6d7e8'
down_revision = 'e1a2b3c4d5e6'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.create_index('ix_contracts_org_created_at', 'contracts', ['organization_id', 'created_at'])
  op.create_index('ix_finance_commitments_org_status', 'finance_commitments', ['organization_id', 'status'])
  op.create_index(
    'ix_finance_payments_org_status_due',
    'finance_payments',
    ['organization_id', 'status', 'due_date'],
  )
  op.create_index(
    'ix_obligations_org_status_due',
    'obligations',
    ['organization_id', 'status', 'due_date'],
  )


def downgrade() -> None:
  op.drop_index('ix_obligations_org_status_due', table_name='obligations')
  op.drop_index('ix_finance_payments_org_status_due', table_name='finance_payments')
  op.drop_index('ix_finance_commitments_org_status', table_name='finance_commitments')
  op.drop_index('ix_contracts_org_created_at', table_name='contracts')
