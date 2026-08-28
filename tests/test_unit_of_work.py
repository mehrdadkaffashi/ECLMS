"""Unit-of-work semantics: one transaction per use case, events after commit.

These tests pin the behaviour the Phase 8 refactor exists to guarantee:

- the outermost ``unit_of_work`` commutes on success and rolls back everything
  on failure;
- a nested scope joins the ambient transaction and does **not** commit early;
- events published inside a transaction dispatch only after commit (the
  transactional outbox), so a handler that reads the database sees the row;
- events published without a transaction dispatch immediately;
- a rolled-back transaction never dispatches its events.

The specific multi-step use cases (contract creation, workflow start/decide,
review merge) get their atomicity from this primitive; their integration
behaviour is covered by the main suite.
"""

import pytest

from backend.core.events import Event, EventBus, set_transaction_hooks
from backend.core.exceptions import ValidationError
from backend.core.utils import utc_now
from infrastructure.database import dispose_database, init_database, unit_of_work
from infrastructure.database.models.identity import OrganizationModel
from infrastructure.database.session import after_commit as after_commit_hook
from infrastructure.database.session import get_session_factory


@pytest.fixture
async def db():
  """A scratch SQLite database, initialised once per test."""
  init_database()
  from infrastructure.database import create_schema

  await create_schema()
  yield
  await dispose_database()


@pytest.fixture(autouse=True)
def _install_outbox_hook(db):
  """The real app installs this in _build_event_bus; unit tests use it too."""
  set_transaction_hooks(after_commit_hook)
  yield
  set_transaction_hooks(None)


def _org(org_id: str = 'org-test') -> OrganizationModel:
  return OrganizationModel(
    id=org_id,
    name='Test Organization',
    org_type='default',
    status='active',
    created_at=utc_now(),
    updated_at=utc_now(),
  )


async def test_commit_persists_work(db):
  async with unit_of_work() as session:
    session.add(_org('org-commit'))
    await session.flush()

  async with get_session_factory()() as session:
    assert await session.get(OrganizationModel, 'org-commit') is not None


async def test_rollback_reverts_inserted_rows(db):
  with pytest.raises(ValidationError):
    async with unit_of_work() as session:
      session.add(_org('org-rollback'))
      await session.flush()
      raise ValidationError('boom after flush')

  async with get_session_factory()() as session:
    assert await session.get(OrganizationModel, 'org-rollback') is None


async def test_inner_scope_shares_the_ambient_session_and_does_not_commit(db):
  """A nested unit_of_work must join the outer transaction. The row written in
  the inner scope is invisible to a fresh session until the outer commits."""
  async with unit_of_work():
    async with unit_of_work() as inner:
      inner.add(_org('org-nested'))
      await inner.flush()

    # Outer still open: a separate session must not see the row yet.
    async with get_session_factory()() as other:
      assert await other.get(OrganizationModel, 'org-nested') is None

  # Outer committed: the row is now durable and visible elsewhere.
  async with get_session_factory()() as other:
    assert await other.get(OrganizationModel, 'org-nested') is not None


async def test_events_dispatch_after_commit_not_before(db):
  """The outbox: a handler must not observe the event until the transaction
  that produced it is durable."""
  bus = EventBus()
  seen: list[str] = []

  async def handler(event: Event) -> None:
    seen.append(event.event_type)

  bus.subscribe('contract.created', handler)

  async with unit_of_work():
    await bus.publish(Event(event_type='contract.created', source_module='contracts', payload={'id': 'x'}))
    assert seen == [], 'event dispatched before commit'

  assert seen == ['contract.created']


async def test_event_outside_transaction_dispatches_immediately(db):
  bus = EventBus()
  seen: list[str] = []

  async def handler(event: Event) -> None:
    seen.append(event.event_type)

  bus.subscribe('contract.created', handler)
  await bus.publish(Event(event_type='contract.created', source_module='contracts', payload={'id': 'x'}))
  assert seen == ['contract.created']


async def test_rollback_never_dispatches_its_events(db):
  bus = EventBus()
  seen: list[str] = []

  async def handler(event: Event) -> None:
    seen.append(event.event_type)

  bus.subscribe('contract.created', handler)

  with pytest.raises(ValidationError):
    async with unit_of_work():
      await bus.publish(Event(event_type='contract.created', source_module='contracts', payload={'id': 'x'}))
      raise ValidationError('boom')

  assert seen == [], 'event escaped a rolled-back transaction'