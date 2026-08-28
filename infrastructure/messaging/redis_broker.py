"""Durable event transport backed by Redis Streams.

Implements the ``MessageBroker`` contract so the core ``EventBus`` can
persist events for at-least-once delivery and re-dispatch across process
restarts.  A consumer group tracks acknowledgements; events are removed from
the stream once acknowledged, so no message is lost on worker crash (backed by
Redis AOF/RDB persistence).

## Crash recovery

Each worker is its own **consumer within the group**. Messages a crashed worker
received but never acknowledged sit in the group's pending-entries list, and
``listen`` reclaims them via ``XAUTOCLAIM`` before reading new messages, so a
surviving worker redelivers them. Two workers must never share a consumer name,
or they share one pending list and reclaim is defeated.

Transport is optional.  When ``ECLMS_EVENT_TRANSPORT=memory`` (the default)
nothing is persisted and the in-process bus is used directly.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import uuid
from typing import Any

from backend.core.events.event import Event
from infrastructure.messaging.broker import MessageBroker

logger = logging.getLogger('eclms.events.redis')

STREAM_KEY = 'eclms:events'

#: Messages idle this long in the pending-entries list are presumed abandoned by
#: their consumer and are reclaimed by this worker.
RECLAIM_IDLE_MS = 30_000
#: How many pending messages to reclaim per pass.
RECLAIM_COUNT = 100


def _default_consumer() -> str:
  """Stable per-process consumer name: <hostname>-<pid>."""
  host = socket.gethostname() or 'eclms'
  return f'{host}-{os.getpid()}'.replace(':', '_')[:100]


class RedisBroker(MessageBroker):
  """Persist events to a Redis stream and consume via a consumer group."""

  def __init__(self, url: str, stream: str = STREAM_KEY, group: str = 'eclms:messages', consumer: str = '') -> None:
    self._url = url
    self._stream = stream
    self._group = group
    #: One consumer per worker. Empty (the common case) means a unique
    #: hostname-pid name, so replica workers never share a pending list.
    self._consumer = consumer or _default_consumer()
    self._redis: Any | None = None
    self._request_id = uuid.uuid4().hex
    self._last_xreadgroup_id = '$'  # start from live; reclaims cover the PEL

  async def connect(self) -> None:
    import redis.asyncio as aioredis

    self._redis = aioredis.from_url(self._url, decode_responses=True)
    await self._redis.ping()
    try:
      await self._redis.xgroup_create(self._stream, self._group, id='0', mkstream=True)
    except Exception as exc:  # noqa: BLE001 - group may already exist
      logger.info('Consumer group setup skipped: %s', exc)
    logger.info('Connected Redis event broker (%s) as consumer %s', self._url, self._consumer)

  async def publish(self, event: Event) -> None:
    if self._redis is None:
      await self.connect()
    assert self._redis is not None
    await self._redis.xadd(self._stream, {'event': json.dumps(event.to_dict())})

  async def _reclaim_pending(self, count: int):
    """Redeliver messages a crashed consumer received but never acknowledged.

    ``XAUTOCLAIM`` scans the group's pending-entries list and reassigns entries
    idle past ``RECLAIM_IDLE_MS`` (default 0 in the call is avoided; we pass the
    real threshold) to this consumer. Old messages left over from a crash are
    the whole point of at-least-once delivery.
    """
    if self._redis is None:
      await self.connect()
    assert self._redis is not None
    try:
      returned = await self._redis.xautoclaim(
        self._stream,
        self._group,
        self._consumer,
        min_idle_time=RECLAIM_IDLE_MS,
        start_id='0-0',
        count=min(count, RECLAIM_COUNT),
      )
      # redis-py 5.0 returns (next_start_id, messages, deleted_ids).
      reclaimed = returned[1] if isinstance(returned, (list, tuple)) and len(returned) > 1 else []
      for message_id, fields in reclaimed:
        yield message_id, fields['event']
    except Exception:
      logger.exception('Pending-entry reclaim failed; continuing with new messages')

  async def listen(self, count: int = 10, block_ms: int = 5000):
    """Read reclaimed pending messages, then new messages, for this consumer."""
    if self._redis is None:
      await self.connect()
    assert self._redis is not None

    # 1. Crash recovery: messages left pending by dead/ahead-of-the-curve
    # consumers, plus messages this worker did not finish in a previous pass.
    reclaimed = 0
    async for message_id, raw in self._reclaim_pending(count):
      reclaimed += 1
      yield message_id, raw

    # 2. New messages from here on, blocking briefly for the next batch.
    entries = await self._redis.xreadgroup(
      groupname=self._group,
      consumername=self._consumer,
      streams={self._stream: '>'},
      count=max(1, count - reclaimed),
      block=block_ms,
    )
    for _stream_name, messages in entries:
      for message_id, fields in messages:
        yield message_id, fields['event']

  async def acknowledge(self, message_id: str) -> None:
    if self._redis is None:
      await self.connect()
    assert self._redis is not None
    await self._redis.xack(self._stream, self._group, message_id)

  async def close(self) -> None:
    if self._redis is not None:
      await self._redis.aclose()
      self._redis = None