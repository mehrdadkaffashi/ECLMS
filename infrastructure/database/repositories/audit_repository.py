"""SQLAlchemy-backed append-only audit store (replaces the in-memory store).

Audit records are immutable: rows are inserted, never updated or deleted
(Constitution Article VIII).

Records carry the owning ``organization_id`` taken from the event metadata
and every read is filtered by tenant, so one organization can never observe
another organization's trail (ADR-007).
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime

from sqlalchemy import select, text

from backend.core.events import Event
from infrastructure.database.models.documents_audit import AuditEventModel
from infrastructure.database.session import unit_of_work


def _canonical_hash(record: AuditEventModel) -> str:
  canonical = json.dumps({
    'id': record.id,
    'event_type': record.event_type,
    'source_module': record.source_module,
    'actor_id': record.actor_id,
    'organization_id': record.organization_id,
    'entity_type': record.entity_type,
    'entity_id': record.entity_id,
    'before_state': record.before_state,
    'after_state': record.after_state,
    'payload': record.payload,
    'created_at': record.created_at.isoformat(),
    'previous_hash': record.previous_hash,
  }, sort_keys=True, separators=(',', ':'))
  return hashlib.sha256(canonical.encode('utf-8')).hexdigest()


def _to_record(event: Event, previous_hash: str | None) -> AuditEventModel:
  record = AuditEventModel(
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
    previous_hash=previous_hash,
  )
  record.event_hash = _canonical_hash(record)
  return record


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
      # Serialize chain-head selection on PostgreSQL.  Without a transaction
      # lock, concurrent writers could both observe the same predecessor and
      # create a fork in the tamper-evidence chain.
      if session.bind is not None and session.bind.dialect.name == 'postgresql':
        await session.execute(text("SELECT pg_advisory_xact_lock(hashtextextended('eclms.audit_events', 0))"))
      previous = (await session.execute(
        select(AuditEventModel.event_hash)
        .where(AuditEventModel.event_hash.is_not(None))
        .order_by(AuditEventModel.created_at.desc(), AuditEventModel.id.desc())
        .limit(1)
      )).scalar_one_or_none()
      session.add(_to_record(event, previous))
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
          'created_at': m.created_at.isoformat() if m.created_at else None,
        }
        for m in models
      ]

  async def verify_hashes(self, organization_id: str) -> dict[str, int | bool]:
    """Verify stored event hashes and predecessor links without exposing payloads."""
    async with unit_of_work() as session:
      stmt = (
        select(AuditEventModel)
        .where(AuditEventModel.organization_id == organization_id)
        .order_by(AuditEventModel.created_at.asc(), AuditEventModel.id.asc())
      )
      models = (await session.execute(stmt)).scalars().all()
      org_hashes = {m.event_hash for m in models if m.event_hash}
      missing_refs = {m.previous_hash for m in models if m.previous_hash and m.previous_hash not in org_hashes}
      global_refs: set[str] = set()
      if missing_refs:
        # Audit chain heads span organizations; verify cross-org predecessors exist.
        ref_rows = (
          await session.execute(
            select(AuditEventModel.event_hash).where(AuditEventModel.event_hash.in_(missing_refs))
          )
        ).scalars().all()
        global_refs = set(ref_rows)
    known_hashes = org_hashes | global_refs
    legacy = 0
    mismatches = 0
    chain_breaks = 0
    seen_prev: set[str] = set()
    for model in models:
      if not model.event_hash:
        legacy += 1
        continue
      if model.event_hash != _canonical_hash(model):
        mismatches += 1
      if model.previous_hash:
        if model.previous_hash not in known_hashes or model.previous_hash in seen_prev:
          chain_breaks += 1
        seen_prev.add(model.previous_hash)
    return {
      'checked': len(models),
      'legacy_unhashed': legacy,
      'hash_mismatches': mismatches,
      'chain_breaks': chain_breaks,
      'valid': mismatches == 0 and chain_breaks == 0,
    }
