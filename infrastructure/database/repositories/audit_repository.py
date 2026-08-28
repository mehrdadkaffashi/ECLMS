"""SQLAlchemy-backed append-only audit store (replaces the in-memory store).

Audit records are immutable: rows are inserted, never updated or deleted
(Constitution Article VIII).

Records carry the owning ``organization_id`` taken from the event metadata
and every read is filtered by tenant, so one organization can never observe
another organization's trail (ADR-007).
"""

from __future__ import annotations

import json
from datetime import datetime

from sqlalchemy import select

from backend.core.events import Event
from infrastructure.database.models.documents_audit import AuditEventModel
from infrastructure.database.session import unit_of_work


def _to_record(event: Event) -> AuditEventModel:
  return AuditEventModel(
    id=event.event_id,
    event_type=event.event_type,
    source_module=event.source_module,
    actor_id=event.metadata.get('actor_id'),
    organization_id=event.metadata.get('organization_id'),
    entity_type=event.metadata.get('entity_type'),
    entity_id=event.metadata.get('entity_id'),
    before_state=json.dumps(event.metadata.get('before')) if event.metadata.get('before') else None,
    after_state=json.dumps(event.metadata.get('after')) if event.metadata.get('after') else None,
    payload=json.dumps(event.payload, ensure_ascii=False) if event.payload else None,
    created_at=datetime.fromisoformat(event.timestamp),
  )


class SqlAuditStore:
  async def append(self, event: Event) -> None:
    """Record an event, skipping it if already recorded.

    Delivery is at-least-once (the durable bus redelivers unacknowledged
    messages), so an event whose row was flushed but whose acknowledgement was
    lost would otherwise raise an IntegrityError on re-delivery. ``event_id``
    is the primary key, which makes the append idempotent.
    """
    async with unit_of_work() as session:
      existing = await session.get(AuditEventModel, event.event_id)
      if existing is not None:
        return
      session.add(_to_record(event))
      await session.flush()

  async def list_all(self, organization_id: str, *, limit: int = 100, offset: int = 0) -> list[dict]:
    """Return the calling tenant's audit events, newest first.

    ``organization_id`` is required and always applied: an unscoped read of
    the audit trail is a cross-tenant disclosure.
    """
    async with unit_of_work() as session:
      stmt = (
        select(AuditEventModel)
        .where(AuditEventModel.organization_id == organization_id)
        .order_by(AuditEventModel.created_at.desc())
        .limit(limit)
        .offset(offset)
      )
      models = (await session.execute(stmt)).scalars().all()
      return [
        {
          'id': m.id,
          'event_type': m.event_type,
          'source_module': m.source_module,
          'actor_id': m.actor_id,
          'entity_type': m.entity_type,
          'entity_id': m.entity_id,
          'created_at': m.created_at,
        }
        for m in models
      ]
