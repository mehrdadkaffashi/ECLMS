"""Allow multiple independent permissions per contract user."""
from alembic import op

revision = 'k8l9m0n1o2p3'
down_revision = 'j7k8l9m0n1o2'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # SQLite cannot ALTER a table constraint directly.  Batch mode uses the
    # portable copy-and-move strategy while remaining a no-op equivalent on
    # PostgreSQL.
    with op.batch_alter_table('contract_access_grants', recreate='always') as batch:
        batch.drop_constraint('uq_contract_access_grant_user', type_='unique')
        batch.create_unique_constraint(
            'uq_contract_access_grant_permission',
            ['contract_id', 'user_id', 'access_level'],
        )


def downgrade() -> None:
    with op.batch_alter_table('contract_access_grants', recreate='always') as batch:
        batch.drop_constraint('uq_contract_access_grant_permission', type_='unique')
        batch.create_unique_constraint(
            'uq_contract_access_grant_user',
            ['contract_id', 'user_id'],
        )
