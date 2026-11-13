"""Add tamper-evident hash-chain fields to audit events."""

import sqlalchemy as sa
from alembic import op

revision = 'h5i6j7k8l9'
down_revision = 'g4h5i6j7k8l9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('audit_events', sa.Column('previous_hash', sa.String(length=64), nullable=True))
    op.add_column('audit_events', sa.Column('event_hash', sa.String(length=64), nullable=True))
    with op.batch_alter_table('audit_events', recreate='always') as batch:
        batch.create_unique_constraint('uq_audit_events_event_hash', ['event_hash'])
    # Remove broad table privileges in addition to the trigger.  The owning
    # application role is still protected by the trigger, while PUBLIC and
    # accidentally granted roles cannot mutate the audit table directly.
    if op.get_context().dialect.name == 'postgresql':
        op.execute('REVOKE UPDATE, DELETE ON audit_events FROM PUBLIC')


def downgrade() -> None:
    if op.get_context().dialect.name == 'postgresql':
        op.execute('GRANT UPDATE, DELETE ON audit_events TO PUBLIC')
    with op.batch_alter_table('audit_events', recreate='always') as batch:
        batch.drop_constraint('uq_audit_events_event_hash', type_='unique')
    op.drop_column('audit_events', 'event_hash')
    op.drop_column('audit_events', 'previous_hash')
