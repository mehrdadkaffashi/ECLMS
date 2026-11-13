"""Add explicit item-level contract access grants."""
import sqlalchemy as sa
from alembic import op

revision = 'j7k8l9m0n1o2'
down_revision = 'i6j7k8l9m0n1'
branch_labels = None
depends_on = None

def upgrade() -> None:
    op.create_table(
        'contract_access_grants',
        sa.Column('id', sa.String(32), nullable=False),
        sa.Column('contract_id', sa.String(32), nullable=False),
        sa.Column('organization_id', sa.String(32), nullable=False),
        sa.Column('user_id', sa.String(32), nullable=False),
        sa.Column('access_level', sa.String(20), nullable=False, server_default='VIEW'),
        sa.Column('granted_by', sa.String(32), nullable=False),
        sa.Column('reason', sa.Text(), nullable=True),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['contract_id'], ['contracts.id']),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('contract_id', 'user_id', name='uq_contract_access_grant_user'),
    )
    op.create_index('ix_contract_access_grants_organization_id', 'contract_access_grants', ['organization_id'])
    op.create_index('ix_contract_access_grants_user_active', 'contract_access_grants', ['organization_id', 'user_id', 'revoked_at'])

def downgrade() -> None:
    op.drop_index('ix_contract_access_grants_user_active', table_name='contract_access_grants')
    op.drop_index('ix_contract_access_grants_organization_id', table_name='contract_access_grants')
    op.drop_table('contract_access_grants')
