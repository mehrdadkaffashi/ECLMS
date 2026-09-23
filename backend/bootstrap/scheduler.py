"""Background scheduler (roadmap item 8.6).

Runs the cross-tenant overdue sweeps — workflow escalation, finance overdue
payments, and obligation overdue — on a fixed interval.

Two things changed here versus the original single-job scheduler:

1. **All three sweeps run.** Previously only the workflow escalation sweep was
   scheduled; the finance and obligation ``sweep_overdue`` services existed and
   were reachable via manual HTTP endpoints, but their events never fired
   automatically, so overdue payments and obligations never flipped status on
   their own.

2. **A distributed lock makes the sweep single-writer.** ``AsyncIOScheduler``
   rides on each uvicorn replica, so N replicas would otherwise run N concurrent
   sweeps. When ``scheduler_lock_redis_url`` is set, each sweep takes a short
   Redis ``SET NX EX`` lease and skips itself if another replica holds it.
   Without a lock URL (single-replica dev/test) the sweep runs unconditionally.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from backend.bootstrap.container import ModuleContainer
from backend.config import get_settings

logger = logging.getLogger('eclms.scheduler')


@asynccontextmanager
async def _replica_lock(name: str, redis_url: str, ttl_seconds: int) -> AsyncIterator[bool]:
  """Acquire a cross-replica lock for ``name``; yield True if we hold it.

  Uses ``SET name NX EX ttl`` so the lock is only taken if absent and expires
  automatically if the holder crashes.  With no ``redis_url`` there is no
  distributed claim — yield True unconditionally (single-replica deployment).

  If Redis is configured but unavailable, the lock acquisition fails and the
  sweep is SKIPPED (fail-closed) rather than running unlocked. This prevents
  duplicate sweeps when multiple replicas cannot coordinate.
  """
  if not redis_url:
    yield True
    return

  acquired = False
  token = None
  client = None
  try:
    import redis.asyncio as aioredis

    client = aioredis.from_url(redis_url, decode_responses=True)
    token = f'{name}:{id(client)}'
    acquired = bool(await client.set(name, token, nx=True, ex=ttl_seconds))
    yield acquired
  except Exception:
    logger.exception('Scheduler lock unavailable; sweep %s SKIPPED (fail-closed)', name)
    yield False
  finally:
    if client is not None:
      try:
        if acquired:
          await client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
            1,
            name,
            token,
          )
      finally:
        await client.aclose()


async def _run_locked(name: str, redis_url: str, ttl_seconds: int, fn) -> None:
  async with _replica_lock(name, redis_url, ttl_seconds) as acquired:
    if not acquired:
      logger.info('Sweep %s skipped: another replica holds the lock', name)
      return
    try:
      await fn()
    except Exception:
      logger.exception('Sweep %s failed', name)


async def _sweep(container: ModuleContainer, service_name: str, method: str, lock_name: str) -> None:
  settings = get_settings()
  service = container.get_service(service_name)
  async def run() -> None:
    count = await getattr(service, method)()
    if count:
      logger.info('Sweep %s escalated %d item(s)', lock_name, count)
  await _run_locked(
    lock_name,
    settings.scheduler_lock_redis_url,
    settings.scheduler_lock_ttl_seconds,
    run,
  )


def start_scheduler(container: ModuleContainer, settings) -> Any:
  """Start the interval scheduler for the three overdue sweeps.

  Disabled by default (``scheduler_enabled``) so tests and single-process
  deployments do not spawn background jobs.  Each sweep runs as its own job but
  all share the same distributed-lock mechanism.
  """
  if not settings.scheduler_enabled:
    return None
  try:
    from apscheduler.schedulers.asyncio import AsyncIOScheduler
    from apscheduler.triggers.interval import IntervalTrigger
  except ImportError:
    logger.warning('APScheduler not installed; background sweeps disabled')
    return None

  scheduler = AsyncIOScheduler()

  jobs = [
    (
      'workflow-escalation-sweep',
      settings.escalation_interval_minutes,
      'workflow.service',
      'escalate_overdue',
      'sweep:workflow:escalation',
    ),
    (
      'finance-overdue-sweep',
      settings.overdue_sweep_interval_minutes,
      'finances.service',
      'sweep_overdue',
      'sweep:finances:overdue',
    ),
    (
      'obligation-overdue-sweep',
      settings.overdue_sweep_interval_minutes,
      'obligations.service',
      'sweep_overdue',
      'sweep:obligations:overdue',
    ),
    (
      'offboarding-purge-sweep',
      settings.overdue_sweep_interval_minutes,
      'identity.offboarding',
      'run_scheduled_purges',
      'sweep:offboarding:purge',
    ),
  ]

  for job_id, interval, service_name, method, lock_name in jobs:
    def make_job(sn=service_name, m=method, ln=lock_name):
      async def job() -> None:
        await _sweep(container, sn, m, ln)
      return job

    scheduler.add_job(
      make_job(),
      trigger=IntervalTrigger(minutes=interval),
      id=job_id,
      replace_existing=True,
      max_instances=1,
      coalesce=True,
      misfire_grace_time=max(interval, 1),
    )

  scheduler.start()
  logger.info(
    'Started background sweeps every %s min (escalation) / %s min (overdue)',
    settings.escalation_interval_minutes,
    settings.overdue_sweep_interval_minutes,
  )
  return scheduler