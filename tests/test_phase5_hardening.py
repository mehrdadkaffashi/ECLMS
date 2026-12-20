"""Regression tests for Phase 5 security, audit integrity, and reliability fixes."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from backend.core.events import Event
from backend.core.events import bus as bus_module
from backend.core.events.durable import DurableEventBus
from backend.core.exceptions import NotFoundError
from backend.main import app
from backend.modules.integration.application.email_service import EmailDeliveryService
from backend.modules.notifications.application.notification_service import (
  Notification,
  NotificationRepository,
  WebhookSubscription,
)
from infrastructure.database.models.documents_audit import AuditEventModel
from infrastructure.database.repositories.audit_repository import SqlAuditStore, _canonical_hash
from infrastructure.database.repositories.edit_policy_repository import EditPolicyRepository
from infrastructure.database.session import unit_of_work


class _RecordingBroker:
  def __init__(self) -> None:
    self.events: list[Event] = []

  async def publish(self, event: Event) -> None:
    self.events.append(event)

  async def connect(self) -> None:
    return None

  async def close(self) -> None:
    return None


@pytest.mark.asyncio
async def test_durable_event_bus_defers_publish_until_commit():
  broker = _RecordingBroker()
  durable = DurableEventBus(broker)  # type: ignore[arg-type]
  pending = []
  previous = bus_module._defer
  bus_module.set_transaction_hooks(lambda cb: (pending.append(cb), True)[1])
  try:
    await durable.publish(Event('contract.created', 'contracts', {'id': 'c1'}))
    assert broker.events == []
    assert len(pending) == 1
    await pending[0]()
    assert len(broker.events) == 1
  finally:
    bus_module.set_transaction_hooks(previous)


def test_email_service_refuses_mock_smtp_in_production():
  class _ProdSettings:
    email_enabled = True
    environment = 'production'
    smtp_host = 'localhost'
    smtp_port = 587
    smtp_user = ''
    smtp_password = ''
    smtp_from = 'eclms@example.com'

  service = EmailDeliveryService(_ProdSettings())  # type: ignore[arg-type]
  with pytest.raises(RuntimeError, match='SMTP is not configured'):
    service._send('user@example.com', 'Subject', 'Body')


def test_edit_policy_blocks_self_unlocking_before_governance():
  policy = {'can_edit': True, 'areas': ['LEGAL'], 'can_publish': False}
  before = [
    {
      'id': 'art-1',
      'title': 'Indemnity',
      'body': 'Locked text.',
      'governance': {'classifications': ['LEGAL'], 'control_mode': 'COMMENT_ONLY'},
    }
  ]
  after = [
    {
      'id': 'art-1',
      'title': 'Indemnity',
      'body': 'Unlocked text.',
      'governance': {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'},
    }
  ]
  assert EditPolicyRepository.allows_structure(policy, after, {'art-1'}, before=before) is False


def test_audit_chain_verification_webhook_state_and_notification_recipient():
  with TestClient(app):
    async def _run() -> None:
      # 1. Audit hash chain detects broken previous_hash links.
      store = SqlAuditStore()
      async with unit_of_work() as session:
        bad = AuditEventModel(
          id='aud-chain-break-1',
          event_type='test.broken',
          source_module='test',
          organization_id='org-chain-test',
          created_at=datetime.now(UTC),
          previous_hash='f' * 64,
        )
        bad.event_hash = _canonical_hash(bad)
        session.add(bad)
        await session.flush()
      report = await store.verify_hashes('org-chain-test')
      assert report['chain_breaks'] == 1
      assert report['valid'] is False

      # 2. Webhook is_active accurately reflects persisted False on PATCH & GET.
      repo = NotificationRepository()
      sub = await repo.create_subscription(
        WebhookSubscription('org-notif-test', 'https://example.com/hook', '*', 'secret-value')
      )
      updated = await repo.update_subscription('org-notif-test', sub.id, is_active=False)
      assert updated.is_active is False
      listed = await repo.list_subscriptions('org-notif-test')
      assert next(item for item in listed if item.id == sub.id).is_active is False

      # 3. mark_read enforces recipient_id when supplied.
      notif = Notification('user-a', 'org-notif-test', 'Subject', 'Body')
      await repo.create_notification(notif)
      with pytest.raises(NotFoundError):
        await repo.mark_read(notif.id, 'org-notif-test', recipient_id='user-b')
      await repo.mark_read(notif.id, 'org-notif-test', recipient_id='user-a')

    asyncio.run(_run())
