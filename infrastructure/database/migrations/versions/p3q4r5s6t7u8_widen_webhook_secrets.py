"""Widen encrypted webhook secrets.

Revision ID: p3q4r5s6t7u8
Revises: o2p3q4r5s6t7
"""

import sqlalchemy as sa
from alembic import op

revision = 'p3q4r5s6t7u8'
down_revision = 'o2p3q4r5s6t7'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('webhook_subscriptions', recreate='always') as batch:
        batch.alter_column('secret', existing_type=sa.String(length=100), type_=sa.String(length=300), existing_nullable=False)


def downgrade() -> None:
    with op.batch_alter_table('webhook_subscriptions', recreate='always') as batch:
        batch.alter_column('secret', existing_type=sa.String(length=300), type_=sa.String(length=100), existing_nullable=False)
