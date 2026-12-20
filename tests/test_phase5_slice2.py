"""Regression tests for Phase 5 Slice 2 contract service hardening."""

from __future__ import annotations

import asyncio

import pytest

from backend.core.events import EventBus
from backend.core.exceptions import ConflictError
from backend.modules.contracts.application.contract_service import ContractService
from backend.modules.contracts.domain.contract import Contract


class _FakeRepo:
  def __init__(self) -> None:
    self.items: dict[str, Contract] = {}
    self.versions: dict[str, list[dict]] = {}

  async def save(self, contract: Contract) -> None:
    self.items[contract.id] = contract

  async def create_version(self, contract: Contract, *, content=None, structure=None, ai_metadata=None) -> None:
    ver_id = f'ver-{len(self.versions.get(contract.id, [])) + 1}'
    contract.current_version_id = ver_id
    self.versions.setdefault(contract.id, []).append({
      'id': ver_id,
      'version_number': len(self.versions.get(contract.id, [])) + 1,
      'content': content,
      'structure': structure,
      'is_active': True,
    })

  async def require_by_id(self, contract_id: str) -> Contract:
    return self.items[contract_id]

  async def list_versions(self, contract_id: str) -> list[dict]:
    return self.versions.get(contract_id, [])

  async def list_all(self, *, organization_id: str, limit: int = 100, offset: int = 0) -> list[Contract]:
    return [c for c in self.items.values() if c.organization_id == organization_id][offset:offset + limit]


def test_renewal_increments_suffix_and_strips_signature_package(monkeypatch):
  from contextlib import asynccontextmanager

  @asynccontextmanager
  async def noop_uow():
    yield

  monkeypatch.setattr('backend.modules.contracts.application.contract_service.unit_of_work', noop_uow)

  async def _run() -> None:
    repo = _FakeRepo()
    bus = EventBus()
    service = ContractService(repo, bus)

    src = await service.create_contract(
      title='Support Agreement',
      reference_number='CNT-100',
      counterparty='Acme',
      organization_id='org-1',
      owner_id='owner-1',
      content='Initial terms',
    )
    src.template_fields = {'currency': 'IRR', 'signature_package': {'status': 'SIGNED', 'provider_envelope_id': 'env-1'}}
    await repo.save(src)

    r1 = await service.create_renewal(src.id, organization_id='org-1', owner_id='owner-2')
    r2 = await service.create_renewal(src.id, organization_id='org-1', owner_id='owner-2')

    assert r1.reference_number == 'CNT-100-R1'
    assert r2.reference_number == 'CNT-100-R2'
    assert 'signature_package' not in r1.template_fields
    assert r1.template_fields['currency'] == 'IRR'

  asyncio.run(_run())


def test_signature_callback_rejects_mismatched_envelope(monkeypatch):
  from contextlib import asynccontextmanager

  @asynccontextmanager
  async def noop_uow():
    yield

  monkeypatch.setattr('backend.modules.contracts.application.contract_service.unit_of_work', noop_uow)

  async def _run() -> None:
    repo = _FakeRepo()
    service = ContractService(repo, EventBus())
    c = await service.create_contract(
      title='NDA',
      reference_number='CNT-200',
      counterparty='Beta',
      organization_id='org-1',
      owner_id='owner-1',
    )
    await service.prepare_signature_package(c.id, organization_id='org-1', actor_id='owner-1', signers=[])
    await service.update_signature_callback(
      c.id, organization_id='org-1', actor_id='hook', status='SENT', provider='documenso', provider_envelope_id='env-real',
    )
    with pytest.raises(ConflictError):
      await service.update_signature_callback(
        c.id, organization_id='org-1', actor_id='hook', status='SIGNED', provider='documenso', provider_envelope_id='env-spoofed',
      )

  asyncio.run(_run())


def test_transition_records_actual_actor_not_owner(monkeypatch):
  from contextlib import asynccontextmanager

  @asynccontextmanager
  async def noop_uow():
    yield

  monkeypatch.setattr('backend.modules.contracts.application.contract_service.unit_of_work', noop_uow)

  async def _run() -> None:
    events = []
    bus = EventBus()

    async def capture(event):
      events.append(event)

    bus.subscribe('contract.state_changed', capture)
    repo = _FakeRepo()
    service = ContractService(repo, bus)
    c = await service.create_contract(
      title='Lease',
      reference_number='CNT-300',
      counterparty='Gamma',
      organization_id='org-1',
      owner_id='owner-1',
    )
    await service.transition(c.id, 'SUBMITTED', organization_id='org-1', actor_id='manager-99')
    assert len(events) == 1
    assert events[0].metadata['actor_id'] == 'manager-99'

  asyncio.run(_run())
