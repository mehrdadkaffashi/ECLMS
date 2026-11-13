"""Add role ceilings and contract edit scopes."""
import sqlalchemy as sa
from alembic import op

revision = 'l9m0n1o2p3q4'
down_revision = 'k8l9m0n1o2p3'
branch_labels = None
depends_on = None

def upgrade() -> None:
    op.create_table(
        'role_edit_policies',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('role_id', sa.String(32), sa.ForeignKey('roles.id'), nullable=False),
        sa.Column('organization_id', sa.String(32), nullable=False),
        sa.Column('policy_json', sa.Text(), nullable=False),
        sa.Column('updated_by', sa.String(32), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('organization_id', 'role_id', name='uq_role_edit_policy_org_role'),
    )
    op.create_index('ix_role_edit_policies_organization_id', 'role_edit_policies', ['organization_id'])
    op.create_table(
        'contract_edit_scopes',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('contract_id', sa.String(32), sa.ForeignKey('contracts.id'), nullable=False),
        sa.Column('organization_id', sa.String(32), nullable=False),
        sa.Column('subject_type', sa.String(10), nullable=False),
        sa.Column('subject_id', sa.String(32), nullable=False),
        sa.Column('scope_json', sa.Text(), nullable=False),
        sa.Column('granted_by', sa.String(32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('contract_id', 'subject_type', 'subject_id', name='uq_contract_edit_scope_subject'),
    )
    op.create_index('ix_contract_edit_scopes_contract', 'contract_edit_scopes', ['organization_id', 'contract_id'])

def downgrade() -> None:
    op.drop_index('ix_contract_edit_scopes_contract', table_name='contract_edit_scopes')
    op.drop_table('contract_edit_scopes')
    op.drop_index('ix_role_edit_policies_organization_id', table_name='role_edit_policies')
    op.drop_table('role_edit_policies')
