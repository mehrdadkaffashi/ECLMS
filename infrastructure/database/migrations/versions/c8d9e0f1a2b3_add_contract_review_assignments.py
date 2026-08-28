"""add contract review assignments (Phase 6 slice 2)"""

import sqlalchemy as sa
from alembic import op

revision = 'c8d9e0f1a2b3'
down_revision = 'b7c8d9e0f1a2'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.create_table(
    'contract_review_assignments',
    sa.Column('id', sa.String(length=32), primary_key=True),
    sa.Column('contract_id', sa.String(length=32), sa.ForeignKey('contracts.id'), nullable=False, index=True),
    sa.Column('version_id', sa.String(length=32), sa.ForeignKey('contract_versions.id'), nullable=False, index=True),
    sa.Column('reviewer_role', sa.String(length=32), nullable=False, index=True),
    sa.Column('assignee_id', sa.String(length=32), nullable=True, index=True),
    sa.Column('status', sa.String(length=24), nullable=False, index=True),
    sa.Column('sla_hours', sa.Integer(), nullable=False),
    sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('organization_id', sa.String(length=32), nullable=False, index=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
  )
  # No inline FK: SQLite cannot ALTER-add constraints; the ORM model keeps
  # the logical relationship to contract_review_assignments.
  op.add_column('contract_review_feedback', sa.Column('assignment_id', sa.String(length=32), nullable=True))


def downgrade() -> None:
  op.drop_column('contract_review_feedback', 'assignment_id')
  op.drop_table('contract_review_assignments')
