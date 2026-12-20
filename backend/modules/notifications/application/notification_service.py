"""Notifications & Integration application service & repository."""

from __future__ import annotations

from typing import ClassVar

from sqlalchemy import func, select, update

from backend.core.base.entity import Entity
from backend.core.events import Event
from backend.core.exceptions import NotFoundError
from backend.core.security.secrets import decrypt_secret, encrypt_secret
from infrastructure.database.models.integration import (
  EmailDeliveryModel,
  SmsDeliveryModel,
  WebhookDeliveryModel,
)
from infrastructure.database.models.notifications import (
  NotificationModel,
  WebhookSubscriptionModel,
)
from infrastructure.database.session import unit_of_work


class Notification(Entity):
  def __init__(
    self,
    recipient_id: str,
    organization_id: str,
    subject: str,
    body: str,
    channel: str = 'in_app',
    notification_id: str | None = None,
    is_read: bool = False,
    created_at=None,
  ) -> None:
    super().__init__(notification_id)
    self.recipient_id = recipient_id
    self.organization_id = organization_id
    self.subject = subject
    self.body = body
    self.channel = channel
    self.is_read = is_read
    if created_at is not None:
      self.created_at = created_at


class WebhookSubscription(Entity):
  def __init__(
    self,
    organization_id: str,
    url: str,
    event_type: str,
    secret: str,
    subscription_id: str | None = None,
    *,
    is_active: bool = True,
  ) -> None:
    super().__init__(subscription_id)
    self.organization_id = organization_id
    self.url = url
    self.event_type = event_type
    self.secret = secret
    self.is_active = is_active


class NotificationRepository:
  def __init__(self, webhook_encryption_key: str | None = None) -> None:
    self._webhook_encryption_key = webhook_encryption_key

  def _protect_webhook_secret(self, secret: str) -> str:
    if not self._webhook_encryption_key:
      return secret
    return encrypt_secret(secret, self._webhook_encryption_key)

  def _read_webhook_secret(self, secret: str) -> str:
    return decrypt_secret(secret, self._webhook_encryption_key)

  def _materialize_webhook_secret(self, model: WebhookSubscriptionModel) -> str:
    """Read a secret and opportunistically upgrade legacy plaintext storage."""
    secret = self._read_webhook_secret(model.secret)
    if self._webhook_encryption_key and not model.secret.startswith('v1:'):
      model.secret = self._protect_webhook_secret(secret)
    return secret

  async def create_notification(self, notification: Notification) -> Notification:
    async with unit_of_work() as session:
      session.add(
        NotificationModel(
          id=notification.id,
          recipient_id=notification.recipient_id,
          organization_id=notification.organization_id,
          channel=notification.channel,
          subject=notification.subject,
          body=notification.body,
          is_read=notification.is_read,
          created_at=notification.created_at,
        )
      )
      await session.flush()
    return notification

  async def list_for_user(
    self, recipient_id: str, organization_id: str, *, limit: int = 100, offset: int = 0
  ) -> list[Notification]:
    async with unit_of_work() as session:
      stmt = (
        select(NotificationModel)
        .where(
          NotificationModel.recipient_id == recipient_id,
          NotificationModel.organization_id == organization_id,
        )
        .order_by(NotificationModel.created_at.desc())
        .limit(limit)
        .offset(offset)
      )
      models = (await session.execute(stmt)).scalars().all()
      return [
        Notification(
          recipient_id=m.recipient_id,
          organization_id=m.organization_id,
          subject=m.subject,
          body=m.body,
          channel=m.channel,
          notification_id=m.id,
          is_read=m.is_read,
          created_at=m.created_at,
        )
        for m in models
      ]

  async def count_unread(self, recipient_id: str, organization_id: str) -> int:
    async with unit_of_work() as session:
      stmt = (
        select(func.count())
        .select_from(NotificationModel)
        .where(
          NotificationModel.recipient_id == recipient_id,
          NotificationModel.organization_id == organization_id,
          NotificationModel.is_read.is_(False),
        )
      )
      return int((await session.execute(stmt)).scalar_one())

  async def mark_read(self, notification_id: str, organization_id: str, *, recipient_id: str | None = None) -> None:
    async with unit_of_work() as session:
      m = await session.get(NotificationModel, notification_id)
      if m is None or m.organization_id != organization_id or (recipient_id is not None and m.recipient_id != recipient_id):
        raise NotFoundError(f'Notification not found: {notification_id}')
      m.is_read = True
      await session.flush()

  async def mark_all_read(self, recipient_id: str, organization_id: str) -> int:
    async with unit_of_work() as session:
      result = await session.execute(
        update(NotificationModel)
        .where(
          NotificationModel.recipient_id == recipient_id,
          NotificationModel.organization_id == organization_id,
          NotificationModel.is_read.is_(False),
        )
        .values(is_read=True)
      )
      await session.flush()
      return int(result.rowcount or 0)

  async def create_subscription(self, sub: WebhookSubscription) -> WebhookSubscription:
    async with unit_of_work() as session:
      session.add(
        WebhookSubscriptionModel(
          id=sub.id,
          organization_id=sub.organization_id,
          url=sub.url,
          event_type=sub.event_type,
          secret=self._protect_webhook_secret(sub.secret),
          is_active=sub.is_active,
          created_at=sub.created_at,
        )
      )
      await session.flush()
    return sub

  async def list_subscriptions(self, organization_id: str) -> list[WebhookSubscription]:
    async with unit_of_work() as session:
      stmt = select(WebhookSubscriptionModel).where(WebhookSubscriptionModel.organization_id == organization_id)
      models = (await session.execute(stmt)).scalars().all()
      return [
        WebhookSubscription(
          organization_id=m.organization_id,
          url=m.url,
          event_type=m.event_type,
          secret=self._materialize_webhook_secret(m),
          subscription_id=m.id,
          is_active=bool(m.is_active),
        )
        for m in models
      ]

  async def update_subscription(
    self,
    organization_id: str,
    subscription_id: str,
    *,
    secret: str | None = None,
    is_active: bool | None = None,
  ) -> WebhookSubscription:
    """Rotate a webhook secret or disable delivery within one organization."""
    async with unit_of_work() as session:
      model = await session.get(WebhookSubscriptionModel, subscription_id)
      if model is None or model.organization_id != organization_id:
        raise NotFoundError(f'Webhook subscription not found: {subscription_id}')
      if secret is not None:
        model.secret = self._protect_webhook_secret(secret)
      if is_active is not None:
        model.is_active = is_active
      await session.flush()
      return WebhookSubscription(
        organization_id=model.organization_id,
        url=model.url,
        event_type=model.event_type,
        secret=self._materialize_webhook_secret(model),
        subscription_id=model.id,
        is_active=bool(model.is_active),
      )

  async def list_active_for_event(self, organization_id: str, event_type: str) -> list[WebhookSubscription]:
    """Active subscriptions matching an event type (exact match or wildcard '*')."""
    async with unit_of_work() as session:
      stmt = (
        select(WebhookSubscriptionModel)
        .where(
          WebhookSubscriptionModel.organization_id == organization_id,
          WebhookSubscriptionModel.is_active.is_(True),
          (WebhookSubscriptionModel.event_type == event_type) | (WebhookSubscriptionModel.event_type == '*'),
        )
      )
      models = (await session.execute(stmt)).scalars().all()
      return [
        WebhookSubscription(
          organization_id=m.organization_id,
          url=m.url,
          event_type=m.event_type,
          secret=self._materialize_webhook_secret(m),
          subscription_id=m.id,
          is_active=bool(m.is_active),
        )
        for m in models
      ]

  async def list_deliveries(
    self,
    organization_id: str,
    subscription_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> list[dict]:
    """Recent webhook delivery attempts for a subscription (newest first)."""
    async with unit_of_work() as session:
      stmt = (
        select(WebhookDeliveryModel)
        .where(
          WebhookDeliveryModel.organization_id == organization_id,
          WebhookDeliveryModel.subscription_id == subscription_id,
        )
        .order_by(WebhookDeliveryModel.delivered_at.desc())
        .limit(limit)
        .offset(offset)
      )
      rows = (await session.execute(stmt)).scalars().all()
      return [
        {
          'id': row.id,
          'event_type': row.event_type,
          'url': row.url,
          'status_code': row.status_code,
          'error': row.error,
          'delivered_at': row.delivered_at,
        }
        for row in rows
      ]

  async def delivery_summary(self, organization_id: str, subscription_id: str) -> dict:
    """Counts of successful vs failed deliveries for a subscription."""
    async with unit_of_work() as session:
      scope = (
        WebhookDeliveryModel.organization_id == organization_id,
        WebhookDeliveryModel.subscription_id == subscription_id,
      )
      total = (await session.execute(
        select(func.count(WebhookDeliveryModel.id)).where(*scope)
      )).scalar_one()
      failed = (await session.execute(
        select(func.count(WebhookDeliveryModel.id)).where(
          *scope,
          (WebhookDeliveryModel.status_code.is_(None)) | (WebhookDeliveryModel.status_code >= 300),
        )
      )).scalar_one()
      return {'total': total, 'failed': failed, 'succeeded': total - failed}

  async def list_email_deliveries(
    self,
    organization_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> list[dict]:
    """Recent email delivery attempts for an organization (newest first)."""
    async with unit_of_work() as session:
      stmt = (
        select(EmailDeliveryModel)
        .where(EmailDeliveryModel.organization_id == organization_id)
        .order_by(EmailDeliveryModel.delivered_at.desc())
        .limit(limit)
        .offset(offset)
      )
      rows = (await session.execute(stmt)).scalars().all()
      return [
        {
          'id': row.id,
          'recipient_id': row.recipient_id,
          'recipient_email': row.recipient_email,
          'event_type': row.event_type,
          'subject': row.subject,
          'body': row.body,
          'status': row.status,
          'error': row.error,
          'delivered_at': row.delivered_at,
        }
        for row in rows
      ]

  async def email_delivery_summary(self, organization_id: str) -> dict:
    """Counts of sent vs failed email deliveries for an organization."""
    async with unit_of_work() as session:
      scope = EmailDeliveryModel.organization_id == organization_id
      total = (await session.execute(
        select(func.count(EmailDeliveryModel.id)).where(scope)
      )).scalar_one()
      sent = (await session.execute(
        select(func.count(EmailDeliveryModel.id)).where(scope, EmailDeliveryModel.status == 'sent')
      )).scalar_one()
      return {'total': total, 'failed': total - sent, 'sent': sent}

  async def list_sms_deliveries(
    self,
    organization_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> list[dict]:
    """Recent SMS delivery attempts for an organization (newest first)."""
    async with unit_of_work() as session:
      stmt = (
        select(SmsDeliveryModel)
        .where(SmsDeliveryModel.organization_id == organization_id)
        .order_by(SmsDeliveryModel.delivered_at.desc())
        .limit(limit)
        .offset(offset)
      )
      rows = (await session.execute(stmt)).scalars().all()
      return [
        {
          'id': row.id,
          'recipient_id': row.recipient_id,
          'recipient_phone': row.recipient_phone,
          'event_type': row.event_type,
          'body': row.body,
          'status': row.status,
          'error': row.error,
          'delivered_at': row.delivered_at,
        }
        for row in rows
      ]

  async def sms_delivery_summary(self, organization_id: str) -> dict:
    """Counts of sent vs failed SMS deliveries for an organization."""
    async with unit_of_work() as session:
      scope = SmsDeliveryModel.organization_id == organization_id
      total = (await session.execute(
        select(func.count(SmsDeliveryModel.id)).where(scope)
      )).scalar_one()
      sent = (await session.execute(
        select(func.count(SmsDeliveryModel.id)).where(scope, SmsDeliveryModel.status == 'sent')
      )).scalar_one()
      return {'total': total, 'failed': total - sent, 'sent': sent}


class NotificationService:
  def __init__(
    self,
    repository: NotificationRepository,
    user_repository=None,
  ) -> None:
    self._repository = repository
    self._users = user_repository

  #: Route domain events to in-app notification templates.
  #: Each mapping lists the audience roles (org scoped).  ``None`` means
  #: "no in-app notification" for that event type.
  ROUTES: ClassVar[dict[str, tuple[str, str, tuple[str, ...]]]] = {
    'workflow.started': (
      'Workflow Started',
      'Workflow {workflow_id} started for contract {contract_id} (step: {current_step}).',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'workflow.step_decided': (
      'Workflow Decision Recorded',
      'Step {step} was {decision} on workflow {workflow_id}.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'workflow.paused': (
      'Workflow Paused',
      'Workflow {workflow_id} for contract {contract_id} was paused.',
      ('ADMIN',),
    ),
    'workflow.resumed': (
      'Workflow Resumed',
      'Workflow {workflow_id} for contract {contract_id} resumed.',
      ('ADMIN',),
    ),
    'workflow.step_delegated': (
      'Workflow Step Delegated',
      'Step {step} on workflow {workflow_id} delegated.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'workflow.step_escalated': (
      'Workflow Step Escalated',
      'Step {step} on workflow {workflow_id} escalated to {escalation_role}.',
      ('ADMIN',),
    ),
    'contract.created': (
      'Contract Created',
      'Contract {contract_id} created.',
      ('CONTRACT_MANAGER',),
    ),
    'contract.review_requested': (
      'Contract Sent for Review',
      'Contract {reference_number} was sent for independent {roles} review (due {due_at}).',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'contract.state_changed': (
      'Contract State Changed',
      'Contract {contract_id} transitioned {from} -> {to}.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'document.uploaded': (
      'Document Uploaded',
      'Document uploaded for contract {contract_id}.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'obligation.created': (
      'Obligation Created',
      'Obligation {obligation_id} created for contract {contract_id} (due {due_date}).',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'obligation.completed': (
      'Obligation Completed',
      'Obligation {obligation_id} for contract {contract_id} completed.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'obligation.overdue': (
      'Obligation Overdue',
      'Obligation {obligation_id} (contract {contract_id}) is now OVERDUE.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
    'finance.payment_overdue': (
      'Payment Overdue',
      'Payment for contract {contract_id} is OVERDUE.',
      ('ADMIN', 'CONTRACT_MANAGER'),
    ),
  }

  async def notify(self, recipient_id: str, organization_id: str, subject: str, body: str, channel: str = 'in_app') -> Notification:
    notif = Notification(recipient_id, organization_id, subject, body, channel)
    return await self._repository.create_notification(notif)

  async def list_notifications(
    self, recipient_id: str, organization_id: str, *, limit: int = 100, offset: int = 0
  ) -> list[Notification]:
    return await self._repository.list_for_user(
      recipient_id, organization_id, limit=limit, offset=offset
    )

  async def unread_count(self, recipient_id: str, organization_id: str) -> int:
    return await self._repository.count_unread(recipient_id, organization_id)

  async def mark_read(self, notification_id: str, organization_id: str, *, recipient_id: str | None = None) -> None:
    await self._repository.mark_read(notification_id, organization_id, recipient_id=recipient_id)

  async def mark_all_read(self, recipient_id: str, organization_id: str) -> int:
    return await self._repository.mark_all_read(recipient_id, organization_id)

  async def subscribe_webhook(self, organization_id: str, url: str, event_type: str, secret: str) -> WebhookSubscription:
    sub = WebhookSubscription(organization_id, url, event_type, secret)
    return await self._repository.create_subscription(sub)

  async def update_webhook(
    self,
    organization_id: str,
    subscription_id: str,
    *,
    secret: str | None = None,
    is_active: bool | None = None,
  ) -> WebhookSubscription:
    return await self._repository.update_subscription(
      organization_id, subscription_id, secret=secret, is_active=is_active,
    )

  async def list_subscriptions(self, organization_id: str) -> list[WebhookSubscription]:
    return await self._repository.list_subscriptions(organization_id)

  async def list_subscription_deliveries(
    self,
    organization_id: str,
    subscription_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> dict:
    sub = await self._require_subscription(organization_id, subscription_id)
    items = await self._repository.list_deliveries(
      organization_id, sub.id, limit=limit, offset=offset
    )
    summary = await self._repository.delivery_summary(organization_id, sub.id)
    return {'items': items, 'subscription_id': sub.id, **summary}

  async def list_email_deliveries(
    self,
    organization_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> dict:
    items = await self._repository.list_email_deliveries(
      organization_id, limit=limit, offset=offset
    )
    summary = await self._repository.email_delivery_summary(organization_id)
    return {'items': items, **summary}

  async def list_sms_deliveries(
    self,
    organization_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> dict:
    items = await self._repository.list_sms_deliveries(
      organization_id, limit=limit, offset=offset
    )
    summary = await self._repository.sms_delivery_summary(organization_id)
    return {'items': items, **summary}

  async def _require_subscription(self, organization_id: str, subscription_id: str) -> WebhookSubscription:
    for sub in await self._repository.list_subscriptions(organization_id):
      if sub.id == subscription_id:
        return sub
    raise NotFoundError(f'Webhook subscription not found: {subscription_id}')

  async def _recipients_for(self, organization_id: str, roles: tuple[str, ...]) -> set[str]:
    """Resolve in-organization user ids that hold at least one of the roles."""
    ids: set[str] = set()
    if self._users is None:
      return ids
    for role in roles:
      for user in await self._users.list_by_role_in_org(organization_id, role):
        ids.add(user.id)
    return ids

  async def handle_event(self, event: Event) -> None:
    """Create in-app notifications when domain events fire.

    Audiences are derived from the event type routing table and resolved
    to in-organization users by role.  Unrouted events are skipped.
    """
    route = self.ROUTES.get(event.event_type)
    if route is None:
      return
    subject_template, body_template, roles = route
    organization_id = event.metadata.get('organization_id')
    if not organization_id:
      return
    recipient_ids = await self._recipients_for(organization_id, roles)
    actor_id = event.metadata.get('actor_id')
    if actor_id and actor_id != 'system':
      recipient_ids.add(actor_id)
    if not recipient_ids:
      return
    payload = {**event.payload}
    try:
      subject = subject_template.format(**payload)
      body = body_template.format(**payload)
    except (KeyError, ValueError):
      subject, body = subject_template, f'{event.event_type}: {event.payload}'
    for recipient_id in recipient_ids:
      await self.notify(recipient_id, organization_id, subject, body)
