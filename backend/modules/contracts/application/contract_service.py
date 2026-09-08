"""Contract application services (sequence/01_Contract_Creation.md).

Orchestrates contract creation and state transitions, publishing domain
events so other modules can react without direct coupling.

Use cases that write more than once wrap their work in ``unit_of_work`` so the
whole aggregate lands or none of it does. Before this, ``create_contract``
performed two independent commits and a failure between them left a contract
row with ``current_version_id = NULL``.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from backend.core.events import Event
from backend.core.exceptions import NotFoundError, ValidationError
from backend.core.utils import utc_now
from backend.modules.contracts.domain.contract import Contract
from backend.modules.contracts.domain.template import get_template, prepare_from_template
from infrastructure.database import unit_of_work

if TYPE_CHECKING:
  from backend.core.events import EventBus


class ContractService:
  """Use cases for the contract aggregate."""

  def __init__(self, repository, event_bus: EventBus) -> None:
    self._repository = repository
    self._event_bus = event_bus

  async def _require_scoped(self, contract_id: str, organization_id: str) -> Contract:
    """Load a contract, enforcing that it belongs to the organization.

    A contract outside the caller's org is reported as not found so the
    caller cannot infer it exists (org scoping, ADR-007).
    """
    contract = await self._repository.require_by_id(contract_id)
    if contract.organization_id != organization_id:
      raise NotFoundError(f'Contract not found: {contract_id}')
    return contract

  async def create_contract(
    self,
    *,
    title: str,
    reference_number: str,
    counterparty: str,
    organization_id: str,
    owner_id: str,
    tags: list[str] | None = None,
    content: str | None = None,
    structure: list[dict] | None = None,
  ) -> Contract:
    contract = Contract(
      title=title,
      reference_number=reference_number,
      counterparty=counterparty,
      organization_id=organization_id,
      owner_id=owner_id,
    )
    contract.tags = self._normalize_tags(tags)
    # The contract row and its first version are one unit: a contract with no
    # version is not a valid aggregate.
    async with unit_of_work():
      await self._repository.save(contract)
      await self._repository.create_version(contract, content=content, structure=structure)
      await self._event_bus.publish(
        Event(
          event_type='contract.created',
          source_module='contracts',
          payload={
            'contract_id': contract.id,
            'reference_number': contract.reference_number,
            'version': contract.current_version_id,
          },
          metadata={'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': owner_id, 'organization_id': organization_id},
        )
      )
    return contract

  async def create_from_template(
    self,
    *,
    template_key: str,
    title: str,
    reference_number: str,
    counterparty: str,
    field_values: dict[str, str],
    organization_id: str,
    owner_id: str,
    tags: list[str] | None = None,
  ) -> Contract:
    """Prepare a contract from an approved template (Phase 6 slice 1).

    Field values are validated against the template, stored as structured
    data on the contract, and rendered into the initial content version.
    """
    template = get_template(template_key)
    if template is None:
      raise ValidationError(f'Unknown contract template: {template_key}', details={'template_key': template_key})
    try:
      content, normalized_fields = prepare_from_template(template, field_values)
    except ValueError as exc:
      raise ValidationError(str(exc)) from exc
    # One transaction spanning creation and provenance, so `contract.created`
    # is not observable before `template_key` is persisted.
    async with unit_of_work():
      contract = await self.create_contract(
        title=title,
        reference_number=reference_number,
        counterparty=counterparty,
        organization_id=organization_id,
        owner_id=owner_id,
        tags=tags,
        content=content,
      )
      contract.template_key = template.key
      contract.template_fields = normalized_fields
      await self._repository.save(contract)
    return contract

  async def update_contract(
    self,
    contract_id: str,
    *,
    organization_id: str,
    title: str | None = None,
    reference_number: str | None = None,
    counterparty: str | None = None,
    content: str | None = None,
    structure: list[dict] | None = None,
    tags: list[str] | None = None,
    ai_metadata: dict | None = None,
    event_type: str = 'contract.updated',
    actor_id: str | None = None,
  ) -> Contract:
    """Update mutable fields and snapshot a new immutable version.

    ``ai_metadata`` records provenance when the version results from
    applying AI-review suggestions; ``event_type``/``actor_id`` keep the
    audit event truthful about who did what.
    """
    contract = await self._require_scoped(contract_id, organization_id)
    if title is not None:
      contract.title = title
    if reference_number is not None:
      contract.reference_number = reference_number
    if counterparty is not None:
      contract.counterparty = counterparty
    if tags is not None:
      contract.tags = self._normalize_tags(tags)
    contract.updated_at = utc_now()
    if content is None or structure is None:
      # A metadata-only update (title/reference/counterparty/tags) must not
      # orphan the active text: carry the active version's content/structure
      # forward so the new active version keeps analyzing the same document.
      active = await self._repository.get_active_version(contract.id)
      if active is not None:
        if content is None:
          content = active.get('content')
        if structure is None:
          structure = active.get('structure')
    async with unit_of_work():
      await self._repository.save(contract)
      await self._repository.create_version(contract, content=content, structure=structure, ai_metadata=ai_metadata)
      await self._event_bus.publish(
        Event(
          event_type=event_type,
          source_module='contracts',
          payload={'contract_id': contract.id, 'version': contract.current_version_id},
          metadata={'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': actor_id or contract.owner_id, 'organization_id': organization_id},
        )
      )
    return contract

  async def transition(self, contract_id: str, new_state: str, *, organization_id: str) -> Contract:
    contract = await self._require_scoped(contract_id, organization_id)
    previous = contract.state
    contract.transition_to(new_state)
    async with unit_of_work():
      await self._repository.save(contract)
      await self._event_bus.publish(
        Event(
          event_type='contract.state_changed',
          source_module='contracts',
          payload={'contract_id': contract.id, 'from': previous, 'to': contract.state},
          metadata={'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': contract.owner_id, 'organization_id': organization_id},
        )
      )
    return contract

  async def get_contract(self, contract_id: str, *, organization_id: str) -> Contract:
    return await self._require_scoped(contract_id, organization_id)

  async def list_contracts(self, *, organization_id: str, limit: int = 100, offset: int = 0) -> list[Contract]:
    return await self._repository.list_all(organization_id=organization_id, limit=limit, offset=offset)

  async def count_contracts(self, *, organization_id: str) -> int:
    return await self._repository.count(organization_id=organization_id)

  async def list_versions(self, contract_id: str, *, organization_id: str) -> list[dict]:
    await self._require_scoped(contract_id, organization_id)
    return await self._repository.list_versions(contract_id)

  @staticmethod
  def _normalize_tags(tags: list[str] | None) -> list[str]:
    result: list[str] = []
    for tag in tags or []:
      value = ' '.join(str(tag).strip().split())
      if value and value.lower() not in {item.lower() for item in result}:
        result.append(value[:80])
    return result[:30]
