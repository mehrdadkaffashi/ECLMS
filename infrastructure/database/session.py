"""Database infrastructure (ADR-001: PostgreSQL).

Manages the async SQLAlchemy engine, the session factory, and the unit of work.

## Unit of work

Repositories do not open their own transactions. They call
:func:`unit_of_work`, which either joins an **ambient** transaction opened
higher up the call stack or, when there is none, opens and owns one:

    # Service coordinating several repository calls - one transaction:
    async with unit_of_work():
      await contracts.save(contract)
      await contracts.create_version(contract, ...)
    # commits here, or rolls everything back

    # Single repository call with no ambient transaction - it owns one:
    await contracts.save(contract)   # opens, flushes, commits

Repositories therefore ``flush()`` and never ``commit()``: the owner of the
outermost scope decides whether the work is durable. Before this existed,
``create_contract`` performed two independent commits and a crash between them
left a contract row with no version.

The ambient session is tracked in a :class:`contextvars.ContextVar`, so it is
per-task. FastAPI runs each request in its own task, and the scheduler's jobs
run in theirs, so scopes never bleed between concurrent requests.

## Transactional outbox

An event published inside a unit of work is held until the transaction commits
(see :func:`after_commit`). A commit that succeeds followed by a lost publish,
or a publish for work that was later rolled back, are both eliminated.

## Scope

Scoping is deliberately **not** applied per HTTP request. A request-wide
transaction would hold a database transaction open across DOCX/PDF rendering
and outbound HTTP calls, which is worse than the problem it solves. Services
declare the boundary where atomicity is actually required.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from contextvars import ContextVar

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from backend.config import get_settings


class Base(DeclarativeBase):
  """Declarative base for all ORM models."""


_engine = None
_session_factory: async_sessionmaker[AsyncSession] | None = None

#: The transaction the current task is participating in, if any.
_ambient_session: ContextVar[AsyncSession | None] = ContextVar('eclms_ambient_session', default=None)

#: Callbacks to run once the outermost transaction has committed. Used by the
#: transactional outbox so events are dispatched only for work that is durable.
_after_commit: ContextVar[list[AfterCommit] | None] = ContextVar('eclms_after_commit', default=None)

AfterCommit = Callable[[], Awaitable[None]]

logger = logging.getLogger('eclms.database')


def init_database() -> None:
  """Create the engine and session factory from settings.

  For local development, ECLMS_DATABASE_URL may point at a SQLite file
  (e.g. sqlite+aiosqlite:///./eclms.db); production targets PostgreSQL.
  """
  global _engine, _session_factory
  settings = get_settings()
  url = settings.database_url
  kwargs: dict = {'echo': settings.database_echo}
  if 'postgresql' in url:
    kwargs['pool_size'] = settings.database_pool_size
    kwargs['max_overflow'] = settings.database_max_overflow
    kwargs['pool_pre_ping'] = settings.database_pool_pre_ping
    kwargs['pool_recycle'] = settings.database_pool_recycle
  _engine = create_async_engine(url, **kwargs)
  _session_factory = async_sessionmaker(_engine, class_=AsyncSession, expire_on_commit=False)


async def create_schema() -> None:
  """Create all tables directly from the ORM metadata.

  **Tests only.** Alembic is the sole schema authority for any running
  deployment; see ADR-001 and roadmap item 8.5. Calling this alongside
  migrations produced two model/migration divergences that are documented in
  the migration files themselves.
  """
  if _engine is None:
    init_database()
  from infrastructure.database import models  # noqa: F401  (register all models)

  async with _engine.begin() as conn:
    await conn.run_sync(Base.metadata.create_all)


async def dispose_database() -> None:
  """Dispose the engine and release pooled connections."""
  if _engine is not None:
    await _engine.dispose()


def get_session_factory() -> async_sessionmaker[AsyncSession]:
  if _session_factory is None:
    raise RuntimeError('Database not initialised. Call init_database() during bootstrap.')
  return _session_factory


@asynccontextmanager
async def unit_of_work() -> AsyncIterator[AsyncSession]:
  """Join the ambient transaction, or open and own a new one.

  The outermost caller commits on success and rolls back on any exception.
  Nested callers - repositories, mostly - receive the same session and must
  ``flush()`` rather than ``commit()``.

  After a successful commit, callbacks registered with
  :func:`after_commit` are invoked in registration order. A callback failure is
  logged and does not fail the transaction: the work is already durable, and
  raising here would tell the caller the write failed when it did not.
  """
  ambient = _ambient_session.get()
  if ambient is not None:
    # Inner scope: the owner decides durability. Exceptions propagate so the
    # owner can roll the whole unit back.
    yield ambient
    return

  async with get_session_factory()() as session:
    session_token = _ambient_session.set(session)
    callbacks: list[AfterCommit] = []
    callback_token = _after_commit.set(callbacks)
    try:
      yield session
      await session.commit()
    except BaseException:
      await session.rollback()
      raise
    finally:
      _ambient_session.reset(session_token)
      _after_commit.reset(callback_token)

  # Outside the session scope: the transaction is committed and closed.
  for callback in callbacks:
    try:
      await callback()
    except Exception:
      logger.exception('after-commit callback failed')


def after_commit(callback: AfterCommit) -> bool:
  """Run ``callback`` once the outermost transaction commits.

  Returns False when there is no transaction to attach to, in which case the
  caller should invoke the side effect itself. This is what lets a service
  publish events safely whether or not it was called inside a unit of work.
  """
  callbacks = _after_commit.get()
  if callbacks is None:
    return False
  callbacks.append(callback)
  return True


def in_unit_of_work() -> bool:
  """True when the current task is inside a transaction someone else owns."""
  return _ambient_session.get() is not None


async def get_session() -> AsyncGenerator[AsyncSession, None]:
  """FastAPI dependency that yields a session participating in the unit of work."""
  async with unit_of_work() as session:
    yield session


async def check_database_health() -> bool:
  """Return True when the database is reachable.

  A missing or unreachable database must never crash the health endpoint;
  it is reported as unavailable so operators can react.
  """
  if _engine is None:
    return False
  from sqlalchemy import text
  from sqlalchemy.exc import SQLAlchemyError

  try:
    async with _engine.connect() as conn:
      await conn.execute(text('SELECT 1'))
    return True
  except (SQLAlchemyError, OSError):
    return False


def database_pool_stats() -> dict | None:
  """Expose live connection-pool gauges for observability.

  Returns None when the database isn't initialised or the engine is not a
  pooled engine (e.g. SQLite), so consumers can omit the block safely.
  """
  if _engine is None:
    return None
  sync_engine = getattr(_engine, 'sync_engine', None)
  pool = getattr(sync_engine, 'pool', None) if sync_engine is not None else None
  if pool is None or not hasattr(pool, 'checkedout'):
    return None
  try:
    return {
      'checked_out': pool.checkedout(),
      'size': pool.size(),
      'overflow': pool.overflow(),
    }
  except (AttributeError, RuntimeError, ValueError):  # pragma: no cover
    return None
