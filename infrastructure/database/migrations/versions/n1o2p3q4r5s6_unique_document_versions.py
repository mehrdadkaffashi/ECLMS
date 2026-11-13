"""Prevent duplicate version numbers for a document."""

from alembic import op

revision = 'n1o2p3q4r5s6'
down_revision = 'm0n1o2p3q4r5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # This intentionally fails if legacy data already violates the invariant;
    # silently deleting or merging versions would be unsafe.
    with op.batch_alter_table('document_versions', recreate='always') as batch:
        batch.create_unique_constraint(
            'uq_document_version_number',
            ['document_id', 'version_number'],
        )


def downgrade() -> None:
    with op.batch_alter_table('document_versions', recreate='always') as batch:
        batch.drop_constraint('uq_document_version_number', type_='unique')
