"""Live Redis coverage for the durable event transport."""

import json
import os
import uuid

import pytest

from backend.core.events.event import Event
from infrastructure.messaging.redis_broker import RedisBroker


@pytest.mark.redis_integration
async def test_redis_broker_round_trip():
  suffix = uuid.uuid4().hex
  broker = RedisBroker(
    os.getenv('ECLMS_REDIS_URL', 'redis://localhost:6379/0'),
    stream=f'eclms:test:{suffix}',
    group=f'group:{suffix}',
    consumer=f'consumer:{suffix}',
  )
  try:
    await broker.connect()
    await broker.publish(Event(event_type='test.round_trip', source_module='tests', payload={'ok': True}))

    messages = [message async for message in broker.listen(count=1, block_ms=2_000)]
    assert len(messages) == 1
    message_id, raw = messages[0]
    assert json.loads(raw)['payload'] == {'ok': True}

    await broker.acknowledge(message_id)
    assert [message async for message in broker.pending()] == []
  finally:
    await broker.close()
