"""DB-level audit immutability enforcement.

The audit_events table must be append-only at the database level.
This test verifies that PostgreSQL triggers prevent UPDATE and DELETE
operations on audit rows, raising exceptions instead of silently
allowing mutations.

Note: These tests require PostgreSQL (the trigger uses PL/pgSQL).
They are skipped when running against SQLite.
"""

import os
import uuid

import pytest
from sqlalchemy import select, text

from infrastructure.database import init_database
from infrastructure.database.models.documents_audit import AuditEventModel
from infrastructure.database.session import get_session_factory


@pytest.fixture(autouse=True, scope="module")
def _init_pg_database():
    """Initialize database engine for PostgreSQL tests."""
    init_database()


def _is_postgresql() -> bool:
    """Check if we're running against PostgreSQL."""
    db_url = os.getenv('ECLMS_DATABASE_URL', '')
    return db_url.startswith('postgresql')


def _unique_id(prefix: str) -> str:
    return f'{prefix}-{uuid.uuid4().hex[:8]}'


@pytest.mark.skipif(not _is_postgresql(), reason="Audit immutability trigger requires PostgreSQL")
@pytest.mark.asyncio
async def test_audit_update_is_blocked_by_trigger():
    """UPDATE on audit_events must raise an exception."""
    audit_id = _unique_id('audit-update')

    async with get_session_factory()() as session:
        row = AuditEventModel(
            id=audit_id,
            event_type='test.event',
            source_module='test',
            actor_id='test-actor',
            organization_id='test-org',
            entity_type='test_entity',
            entity_id='test-entity-1',
            payload='{}',
            created_at=text("NOW() AT TIME ZONE 'utc'"),
        )
        session.add(row)
        await session.commit()

    async with get_session_factory()() as session:
        row = await session.get(AuditEventModel, audit_id)
        assert row is not None
        row.payload = '{"tampered": true}'
        with pytest.raises(Exception, match='append-only|immutable|UPDATE'):
            await session.commit()


@pytest.mark.skipif(not _is_postgresql(), reason="Audit immutability trigger requires PostgreSQL")
@pytest.mark.asyncio
async def test_audit_delete_is_blocked_by_trigger():
    """DELETE on audit_events must raise an exception."""
    audit_id = _unique_id('audit-delete')

    async with get_session_factory()() as session:
        row = AuditEventModel(
            id=audit_id,
            event_type='test.event',
            source_module='test',
            actor_id='test-actor',
            organization_id='test-org',
            entity_type='test_entity',
            entity_id='test-entity-1',
            payload='{}',
            created_at=text("NOW() AT TIME ZONE 'utc'"),
        )
        session.add(row)
        await session.commit()

    async with get_session_factory()() as session:
        row = await session.get(AuditEventModel, audit_id)
        assert row is not None
        await session.delete(row)
        with pytest.raises(Exception, match='append-only|immutable|DELETE'):
            await session.commit()


@pytest.mark.skipif(not _is_postgresql(), reason="Audit immutability trigger requires PostgreSQL")
@pytest.mark.asyncio
async def test_audit_insert_still_works():
    """INSERT on audit_events must continue to work normally."""
    audit_id = _unique_id('audit-insert')

    async with get_session_factory()() as session:
        row = AuditEventModel(
            id=audit_id,
            event_type='test.insert_ok',
            source_module='test',
            actor_id='test-actor',
            organization_id='test-org',
            entity_type='test_entity',
            entity_id='test-entity-2',
            payload='{"ok": true}',
            created_at=text("NOW() AT TIME ZONE 'utc'"),
        )
        session.add(row)
        await session.commit()

        # Read it back
        read = await session.get(AuditEventModel, audit_id)
        assert read is not None
        assert read.event_type == 'test.insert_ok'


@pytest.mark.skipif(not _is_postgresql(), reason="Audit immutability trigger requires PostgreSQL")
@pytest.mark.asyncio
async def test_audit_select_still_works():
    """SELECT on audit_events must continue to work normally."""
    audit_id = _unique_id('audit-select')

    async with get_session_factory()() as session:
        row = AuditEventModel(
            id=audit_id,
            event_type='test.select_ok',
            source_module='test',
            actor_id='test-actor',
            organization_id='test-org',
            entity_type='test_entity',
            entity_id='test-entity-3',
            payload='{"ok": true}',
            created_at=text("NOW() AT TIME ZONE 'utc'"),
        )
        session.add(row)
        await session.commit()

    async with get_session_factory()() as session:
        result = await session.execute(
            select(AuditEventModel).where(AuditEventModel.event_type == 'test.select_ok')
        )
        found = result.scalars().first()
        assert found is not None
        assert found.event_type == 'test.select_ok'