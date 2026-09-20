"""Add DB-level audit immutability trigger

Creates a PostgreSQL trigger that prevents UPDATE and DELETE operations
on the audit_events table, enforcing append-only semantics at the
database level (not just by convention).
"""

from alembic import op

revision = 'g4h5i6j7k8l9'
down_revision = 'a8b9c0d1e2f3'
branch_labels = None
depends_on = None


def _is_postgresql() -> bool:
    return op.get_context().dialect.name == 'postgresql'


def upgrade() -> None:
    if not _is_postgresql():
        return

    # Create trigger function to block UPDATE/DELETE on audit_events
    op.execute("""
        CREATE OR REPLACE FUNCTION enforce_audit_immutability()
        RETURNS TRIGGER AS $$
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                RAISE EXCEPTION 'audit_events table is append-only: UPDATE operations are not allowed';
            ELSIF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'audit_events table is append-only: DELETE operations are not allowed';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """)

    # Attach trigger to audit_events table
    op.execute("""
        CREATE TRIGGER audit_events_immutability
        BEFORE UPDATE OR DELETE ON audit_events
        FOR EACH ROW EXECUTE FUNCTION enforce_audit_immutability();
    """)


def downgrade() -> None:
    if not _is_postgresql():
        return

    # Drop trigger and function
    op.execute("DROP TRIGGER IF EXISTS audit_events_immutability ON audit_events;")
    op.execute("DROP FUNCTION IF EXISTS enforce_audit_immutability();")