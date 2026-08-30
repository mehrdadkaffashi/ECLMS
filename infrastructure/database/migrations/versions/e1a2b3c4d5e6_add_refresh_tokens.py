"""add refresh token revocation store (roadmap item 9.1)

Access tokens can now be revoked before expiry and long-lived refresh tokens
are rotated.  Only the SHA-256 digest of each opaque token is persisted, so a
database leak cannot be replayed as tokens.
"""

import sqlalchemy as sa
from alembic import op

revision = 'e1a2b3c4d5e6'
down_revision = 'd9e0f1a2b3c4'
branch_labels = None
depends_on = None


def upgrade() -> None:
  op.create_table(
    'refresh_tokens',
    sa.Column('id', sa.String(64), primary_key=True),
    sa.Column('user_id', sa.String(32), nullable=False),
    sa.Column('organization_id', sa.String(32), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('replaced_by', sa.String(64), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['users.id']),
  )
  op.create_index('ix_refresh_tokens_user_id', 'refresh_tokens', ['user_id'])
  op.create_index('ix_refresh_tokens_organization_id', 'refresh_tokens', ['organization_id'])
  op.create_index('ix_refresh_tokens_expires_at', 'refresh_tokens', ['expires_at'])


def downgrade() -> None:
  op.drop_index('ix_refresh_tokens_expires_at', table_name='refresh_tokens')
  op.drop_index('ix_refresh_tokens_organization_id', table_name='refresh_tokens')
  op.drop_index('ix_refresh_tokens_user_id', table_name='refresh_tokens')
  op.drop_table('refresh_tokens')