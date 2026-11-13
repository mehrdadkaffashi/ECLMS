"""Persist tenant identity on review feedback records."""

import sqlalchemy as sa
from alembic import op

revision = 'o2p3q4r5s6t7'
down_revision = 'n1o2p3q4r5s6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('contract_review_feedback', sa.Column('organization_id', sa.String(length=32), nullable=True))
    op.execute(
        sa.text(
            'UPDATE contract_review_feedback AS feedback '
            'SET organization_id = contracts.organization_id '
            'FROM contracts '
            'WHERE contracts.id = feedback.contract_id'
        )
    )
    with op.batch_alter_table('contract_review_feedback', recreate='always') as batch:
        batch.alter_column('organization_id', nullable=False)
    op.create_index(
        'ix_contract_review_feedback_organization_id',
        'contract_review_feedback',
        ['organization_id'],
    )


def downgrade() -> None:
    op.drop_index('ix_contract_review_feedback_organization_id', table_name='contract_review_feedback')
    op.drop_column('contract_review_feedback', 'organization_id')
