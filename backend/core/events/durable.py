"""Durable event bus.

Composes the in-memory ``EventBus`` with a ``MessageBroker`` so every
published event is persisted to the broker *and* dispatched to local handlers.

Dispatch happens on publish, not on a background drain, so handlers (audit
writes, notifications, webhooks) run promptly rather than on a multi-second
drain interval. The broker additionally redelivers anything that was persisted
but never acknowledged - a crash between persist and dispatch, or while a
handler was running - giving at-least-once delivery. Handlers must therefore
be idempotent; dispatch deduplicates by ``event_id`` within a process.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import deque
from typing import Any

from backend.core.events import bus as _bus_module
from backend.core.events.bus import EventBus
from backend.core.events.event import Event
from infrastructure.messaging.broker import MessageBroker

logger = logging.getLogger('eclms.events')

DEFAULT_DRAIN_INTERVAL = 5.0
DEFAULT_BATCH_SIZE = 100
MAX_HANDLED_EVENT_IDS = 10_000


class DurableEventBus(EventBus):
  """Persist events to a broker and dispatch to local in-process handlers."""

  def __init__(
    self,
    broker: MessageBroker,
    drain_interval: float = DEFAULT_DRAIN_INTERVAL,
    batch_size: int = DEFAULT_BATCH_SIZE,
  ) -> None:
    super().__init__()
    self._broker = broker
    self._drain_interval = drain_interval
    self._batch_size = batch_size
    self._drain_task: asyncio.Task | None = None
    self._started = False
    #: Event ids this process has already dispatched, so broker redelivery
    #: (at-least-once) cannot double-fire a handler in-process.
    self._handled: set[str] = set()
    self._handled_order: deque[str] = deque()

  async def publish(self, event: Event) -> None:
    """Persist to the broker and dispatch locally, honoring after-commit deferral.

    When called inside a unit of work, both broker persistence and local
    dispatch are deferred until the transaction commits so rolled-back writes
    never emit phantom events.
    """
    async def _publish_now() -> None:
      await self._broker.publish(event)
      logger.info('Published event %s to broker', event.event_type)
      await self._dispatch_once(event)

    if _bus_module._defer is not None and _bus_module._defer(_publish_now):
      logger.debug('Deferred durable event %s until commit', event.event_type)
      return
    await _publish_now()

  async def start(self) -> None:
    """Connect the broker and start the recovery drain task.

    The drain task does **not** dispatch new events (``publish`` already did);
    it redelivers messages a crashed worker left pending, and acks this
    worker's own deliveries.
    """
    await self._broker.connect()
    self._drain_task = asyncio.create_task(self._recover_loop())
    self._started = True
    logger.info('Durable event bus started')

  async def stop(self) -> None:
    if self._drain_task is not None:
      self._drain_task.cancel()
      try:
        await self._drain_task
      except asyncio.CancelledError:
        pass
    await self._broker.close()
    self._started = False

  def _event_from_json(self, raw: str) -> Event:
    data: dict[str, Any] = json.loads(raw)
    return Event(
      event_type=data['event_type'],
      source_module=data['source_module'],
      payload=data.get('payload', {}),
      metadata=data.get('metadata', {}),
      event_version=data.get('event_version', '1.0'),
      event_id=data['event_id'],
      timestamp=data.get('timestamp', ''),
    )

  async def _dispatch_once(self, event: Event) -> bool:
    """Dispatch an event exactly once per process, regardless of redelivery."""
    if event.event_id in self._handled:
      logger.debug('Skipping already-handled event %s', event.event_id)
      return True
    # Claim the event before awaiting handlers. Recovery can run concurrently
    # with publish, so marking only after dispatch permits duplicate delivery.
    self._handled.add(event.event_id)
    dispatched = await self._dispatch(event)
    if dispatched:
      self._handled_order.append(event.event_id)
      while len(self._handled_order) > MAX_HANDLED_EVENT_IDS:
        expired = self._handled_order.popleft()
        self._handled.discard(expired)
    else:
      # Failed handling must remain eligible for broker redelivery.
      self._handled.discard(event.event_id)
    return dispatched

  async def _recover_loop(self) -> None:
    """Redeliver and ack messages left pending by previous workers."""
    while True:
      try:
        async for message_id, raw in self._broker.pending(count=self._batch_size):
          try:
            event = self._event_from_json(raw)
            dispatched = await self._dispatch_once(event)
          except Exception:
            logger.exception('Failed to process persisted event %s', message_id)
            dispatched = False
          if dispatched:
            try:
              await self._broker.acknowledge(message_id)
            except Exception:
              logger.exception('Failed to acknowledge event %s', message_id)
          else:
            logger.warning('Leaving persisted event %s pending after dispatch failure', message_id)
        await asyncio.sleep(self._drain_interval)
      except asyncio.CancelledError:
        raise
      except Exception:
        logger.exception('Drain loop error; retrying')
        await asyncio.sleep(self._drain_interval)
