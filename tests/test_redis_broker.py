"""Focused tests for Redis broker safety and import behavior."""

from infrastructure.messaging.redis_broker import _redact_url
from infrastructure.messaging.redis_broker import RedisBroker


def test_redis_log_url_redacts_credentials():
  assert _redact_url('redis://user:password@redis.example:6379/0') == 'redis://redis.example:6379/0'
  assert _redact_url('rediss://redis.example:6380/0') == 'rediss://redis.example:6380/0'


class _PendingRedis:
  async def xautoclaim(self, stream, group, consumer, min_idle_time, start_id, count):
    return ('0-0', [('1-0', {'event': '{"event_id":"e1"}'})], [])


async def _collect(aiter):
  return [item async for item in aiter]


def test_pending_reuses_redis_crash_recovery_reclaim():
  broker = RedisBroker('redis://localhost:6379/0', consumer='test-consumer')
  broker._redis = _PendingRedis()

  import asyncio
  items = asyncio.run(_collect(broker.pending(count=10)))

  assert items == [('1-0', '{"event_id":"e1"}')]
