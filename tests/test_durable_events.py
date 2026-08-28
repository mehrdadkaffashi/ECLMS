"""Tests for the durable event transport (Redis-backed, at-least-once).

Uses an in-memory fake broker so the durable semantics can be verified
without a running Redis server.

Phase 8.4 changed the transport contract: ``publish`` now persists *and*
dispatches locally, and ``pending()`` is where crash recovery lives (messages
a dead consumer left unacknowledged). Background drain in this design is
recovery-only.
"""

from __future__ import annotations

import asyncio
import json

from backend.core.events import DurableEventBus, Event
from infrastructure.messaging.broker import MessageBroker


class FakeBroker(MessageBroker):
  """In-memory broker recording published, pending, and acknowledged messages."""

  def __init__(self) -> None:
    self.messages: list[tuple[str, str]] = []
    self.pending_messages: list[tuple[str, str]] = []
    self.consumed: list[str] = []
    self.acknowledged: list[str] = []
    self.connected = False
    self.closed = False
    self.deliver = True
    self.fail_delivery = 0

  async def connect(self) -> None:
    self.connected = True

  async def publish(self, event: Event) -> None:
    self.messages.append((event.event_id, json.dumps(event.to_dict())))

  async def pending(self, count=100):
    """Simulate messages a crashed worker left unacknowledged.

    Mirrors XAUTOCLAIM: the message stays in the pending list until it has
    been successfully delivered, so a transient failure is retried on the next
    pass rather than losing the message.
    """
    for message_id, raw in list(self.pending_messages):
      if self.fail_delivery > 0:
        self.fail_delivery -= 1
        raise RuntimeError('recovery delivery failed')
      self.pending_messages.remove((message_id, raw))
      yield message_id, raw

  async def listen(self, count=1, block_ms=None):
    if not self.deliver:
      return
    for message_id, raw in self.messages:
      if message_id not in self.consumed:
        self.consumed.append(message_id)
        yield message_id, raw

  async def acknowledge(self, message_id: str) -> None:
    self.acknowledged.append(message_id)

  async def close(self) -> None:
    self.closed = True


async def _record(received: list[Event], event: Event) -> None:
  received.append(event)


# --- publish persists AND dispatches locally -------------------------------


async def test_publish_dispatches_immediately_and_persists():
  """Phase 8.4: publish dispatches to local handlers right away rather than
  waiting for a background drain, and still persists to the broker."""
  broker = FakeBroker()
  bus = DurableEventBus(broker)
  received: list[Event] = []
  bus.subscribe('test.event', lambda e: _record(received, e))

  await bus.start()
  await bus.publish(Event(event_type='test.event', source_module='test', payload={'a': 1}))

  assert received, 'local handler never ran on publish'
  assert received[0].event_type == 'test.event'
  assert len(broker.messages) == 1, 'event not persisted to the broker'
  await bus.stop()


# --- crash recovery: pending entries are redelivered and acked --------------


async def test_pending_entries_are_recovered_and_acked():
  """A message persisted but never acknowledged (crash before dispatch) is
  redelivered by the recovery loop and then acknowledged."""
  broker = FakeBroker()
  event = Event(event_type='test.event', source_module='test', payload={'a': 1})
  broker.pending_messages.append((event.event_id, json.dumps(event.to_dict())))

  bus = DurableEventBus(broker)
  received: list[Event] = []
  bus.subscribe('test.event', lambda e: _record(received, e))

  await bus.start()
  await asyncio.sleep(0.2)
  await bus.stop()

  assert received, 'pending event was never recovered'
  assert received[0].event_id == event.event_id
  assert event.event_id in broker.acknowledged


async def test_pending_recovery_is_deduplicated():
  """The same event delivered once via publish and again via recovery (a crash
  race) must reach its handler exactly once within a process."""
  broker = FakeBroker()
  event = Event(event_type='test.event', source_module='test')
  # Trick: put the identical event both in the live queue and the pending queue,
  # as a crash between persist and local-dispatch would.
  broker.messages.append((event.event_id, json.dumps(event.to_dict())))
  broker.pending_messages.append((event.event_id, json.dumps(event.to_dict())))

  bus = DurableEventBus(broker)
  received: list[Event] = []
  bus.subscribe('test.event', lambda e: _record(received, e))

  await bus.start()
  await bus.publish(event)
  await asyncio.sleep(0.2)
  await bus.stop()

  assert len(received) == 1, f'handler ran {len(received)} times for one event'


async def test_recovery_failure_does_not_die():
  """A transient failure while recovering pending entries must not kill the
  recovery loop; it retries on the next pass."""
  broker = FakeBroker()
  event = Event(event_type='test.event', source_module='test')
  broker.pending_messages.append((event.event_id, json.dumps(event.to_dict())))
  broker.fail_delivery = 1

  bus = DurableEventBus(broker, drain_interval=0.05)
  received: list[Event] = []
  bus.subscribe('test.event', lambda e: _record(received, e))

  await bus.start()
  await asyncio.sleep(0.3)
  await bus.stop()

  assert received, 'event not redelivered after a transient recovery failure'
  assert event.event_id in broker.acknowledged


# --- still-durable with no subscriber --------------------------------------


async def test_message_persisted_even_when_no_subscriber():
  broker = FakeBroker()
  bus = DurableEventBus(broker)
  await bus.start()
  # No subscriber registered; event should still be durable (persisted).
  await bus.publish(Event(event_type='test.event', source_module='test'))
  assert len(broker.messages) == 1
  await bus.stop()


# --- memory bus does not touch the broker ----------------------------------


async def test_memory_bus_does_not_use_broker():
  from backend.core.events import EventBus

  bus = EventBus()
  out: list[str] = []

  async def handler(event: Event) -> None:
    out.append(event.event_type)

  bus.subscribe('x', handler)
  await bus.publish(Event(event_type='x', source_module='t'))
  assert out == ['x']