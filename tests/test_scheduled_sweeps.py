"""Tests for scheduled overdue sweeps producing auditable state changes."""

import pytest

from backend.core.events import Event
from backend.modules.finances.application.finance_service import FinanceService
from backend.modules.finances.domain.finance import FinancePayment
from backend.modules.obligations.application.obligation_service import ObligationService
from backend.modules.obligations.domain.obligation import Obligation


class FakeBus:
  def __init__(self):
    self.published = []

  async def publish(self, event: Event) -> None:
    self.published.append(event)


class FakeContracts:
  async def get_contract(self, contract_id: str, *, organization_id: str):
    return None


class FakeFinanceRepo:
  def __init__(self, overdue):
    self._overdue = overdue
    self.saved = []

  async def find_overdue_payments(self, as_of, organization_id=None):
    return self._overdue

  async def save_payment(self, payment):
    self.saved.append(payment)


class FakeObligationRepo:
  def __init__(self, overdue):
    self._overdue = overdue
    self.saved = []

  async def find_open_past_due(self, as_of, organization_id=None):
    return self._overdue

  async def save(self, obligation):
    self.saved.append(obligation)


def _make_payment(payment_id='p1', organization_id='org-acme'):
  from datetime import UTC, datetime

  return FinancePayment(
    payment_id=payment_id,
    commitment_id='c1',
    amount=1000.0,
    due_date=datetime(2026, 1, 1, tzinfo=UTC),
    organization_id=organization_id,
  )


def _make_obligation(obligation_id='o1', organization_id='org-acme'):
  from datetime import UTC, datetime

  return Obligation(
    obligation_id=obligation_id,
    contract_id='c1',
    description='Deliver report',
    due_date=datetime(2026, 1, 1, tzinfo=UTC),
    organization_id=organization_id,
    created_by='u1',
  )


@pytest.mark.asyncio
async def test_finance_sweep_publishes_overdue_event():
  payment = _make_payment()
  bus = FakeBus()
  repo = FakeFinanceRepo([payment])
  service = FinanceService(repo, FakeContracts(), event_bus=bus)

  result = await service.sweep_overdue()

  assert result == 1
  assert repo.saved == [payment]
  assert payment.status == 'OVERDUE'
  assert len(bus.published) == 1
  assert bus.published[0].event_type == 'finance.payment_overdue'
  assert bus.published[0].metadata.get('organization_id') == 'org-acme'
  assert bus.published[0].metadata.get('actor_id') == 'system'
  assert bus.published[0].payload.get('payment_id') == 'p1'


@pytest.mark.asyncio
async def test_obligation_sweep_publishes_overdue_event():
  obligation = _make_obligation()
  bus = FakeBus()
  repo = FakeObligationRepo([obligation])
  service = ObligationService(repo, FakeContracts(), event_bus=bus)

  result = await service.sweep_overdue()

  assert result == 1
  assert repo.saved == [obligation]
  assert obligation.status == 'OVERDUE'
  assert len(bus.published) == 1
  assert bus.published[0].event_type == 'obligation.overdue'
  assert bus.published[0].metadata.get('organization_id') == 'org-acme'
  assert bus.published[0].metadata.get('actor_id') == 'system'
  assert bus.published[0].payload.get('obligation_id') == 'o1'


@pytest.mark.asyncio
async def test_finance_sweep_zero_count_publishes_nothing():
  bus = FakeBus()
  repo = FakeFinanceRepo([])
  service = FinanceService(repo, FakeContracts(), event_bus=bus)

  result = await service.sweep_overdue()

  assert result == 0
  assert bus.published == []


@pytest.mark.asyncio
async def test_obligation_sweep_zero_count_publishes_nothing():
  bus = FakeBus()
  repo = FakeObligationRepo([])
  service = ObligationService(repo, FakeContracts(), event_bus=bus)

  result = await service.sweep_overdue()

  assert result == 0
  assert bus.published == []


@pytest.mark.asyncio
async def test_finance_sweep_scopes_to_organization():
  payment = _make_payment(organization_id='org-acme')
  bus = FakeBus()
  repo = FakeFinanceRepo([payment])
  service = FinanceService(repo, FakeContracts(), event_bus=bus)

  # Org with the overdue payment publishes an event.
  result = await service.sweep_overdue(organization_id='org-acme')
  assert result == 1
  assert len(bus.published) == 1
  assert bus.published[0].metadata.get('organization_id') == 'org-acme'

  # A disjoint org yields no overdue items, so nothing is published.
  repo._overdue = []
  bus.published = []
  result = await service.sweep_overdue(organization_id='org-other')
  assert result == 0
  assert bus.published == []


@pytest.mark.asyncio
async def test_obligation_sweep_scopes_to_organization():
  obligation = _make_obligation(organization_id='org-acme')
  bus = FakeBus()
  repo = FakeObligationRepo([obligation])
  service = ObligationService(repo, FakeContracts(), event_bus=bus)

  await service.sweep_overdue(organization_id='org-acme')
  assert len(bus.published) == 1
  assert bus.published[0].metadata.get('organization_id') == 'org-acme'

  repo._overdue = []
  bus.published = []
  await service.sweep_overdue(organization_id='org-other')
  assert bus.published == []