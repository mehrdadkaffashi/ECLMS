"""Record stable event identifiers for idempotent webhook consumers."""

import sqlalchemy as sa
from alembic import op

revision = 'i7j8k9l0m1n2'
down_revision = 'h5i6j7k8l9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('webhook_deliveries', sa.Column('event_id', sa.String(length=64), nullable=True))
    op.create_index('ix_webhook_deliveries_event_id', 'webhook_deliveries', ['event_id'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_webhook_deliveries_event_id', table_name='webhook_deliveries')
    op.drop_column('webhook_deliveries', 'event_id')
