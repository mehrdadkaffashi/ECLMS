"""Contract application services (sequence/01_Contract_Creation.md).

Orchestrates contract creation and state transitions, publishing domain
events so other modules can react without direct coupling.

Use cases that write more than once wrap their work in ``unit_of_work`` so the
whole aggregate lands or none of it does. Before this, ``create_contract``
performed two independent commits and a failure between them left a contract
row with ``current_version_id = NULL``.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import TYPE_CHECKING

from backend.core.events import Event
from backend.core.exceptions import ConflictError, NotFoundError, ValidationError
from backend.core.utils import utc_now
from backend.modules.contracts.domain.contract import Contract
from backend.modules.contracts.domain.template import get_template, prepare_from_template
from infrastructure.database import unit_of_work

if TYPE_CHECKING:
  from backend.core.events import EventBus


def _parse_iso_datetime(value: str | None) -> datetime | None:
  if not value:
    return None
  try:
    raw = value.strip()
    if len(raw) == 10:
      parsed_date = date.fromisoformat(raw)
      return datetime(parsed_date.year, parsed_date.month, parsed_date.day, tzinfo=UTC)
    dt = datetime.fromisoformat(raw)
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
  except ValueError:
    return None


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
    effective_date: datetime | None = None,
    expiry_date: datetime | None = None,
  ) -> Contract:
    if effective_date is not None and expiry_date is not None and expiry_date < effective_date:
      raise ValidationError('Expiry date cannot be earlier than effective date')
    contract = Contract(
      title=title,
      reference_number=reference_number,
      counterparty=counterparty,
      organization_id=organization_id,
      owner_id=owner_id,
    )
    contract.tags = self._normalize_tags(tags)
    contract.effective_date = effective_date
    contract.expiry_date = expiry_date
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
    effective_date: datetime | None = None,
    expiry_date: datetime | None = None,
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
    resolved_effective = effective_date or _parse_iso_datetime(normalized_fields.get('effective_date'))
    resolved_expiry = expiry_date or _parse_iso_datetime(normalized_fields.get('expiry_date'))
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
        effective_date=resolved_effective,
        expiry_date=resolved_expiry,
      )
      contract.template_key = template.key
      contract.template_fields = normalized_fields
      await self._repository.save(contract)
    return contract

  async def create_renewal(self, contract_id: str, *, organization_id: str, owner_id: str) -> Contract:
    """Create a new draft from the latest version without mutating the original."""
    source = await self._require_scoped(contract_id, organization_id)
    versions = await self.list_versions(contract_id, organization_id=organization_id)
    active = next((item for item in versions if item.get('is_active')), None) or {}
    existing = await self._repository.list_all(organization_id=organization_id, limit=500, offset=0)
    prefix = f'{source.reference_number}-R'
    max_round = 0
    for item in existing:
      if item.reference_number.startswith(prefix):
        suffix = item.reference_number.removeprefix(prefix)
        if suffix.isdigit():
          max_round = max(max_round, int(suffix))
    next_ref = f'{prefix}{max_round + 1}'[:64]
    renewal = await self.create_contract(
      title=f'{source.title} — Renewal',
      reference_number=next_ref,
      counterparty=source.counterparty,
      organization_id=organization_id,
      owner_id=owner_id,
      tags=[*source.tags, f'renewal-of:{source.id}'],
      content=active.get('content'),
      structure=active.get('structure'),
    )
    renewal.template_key = source.template_key
    renewal.template_fields = {
      key: value
      for key, value in source.template_fields.items()
      if key != 'signature_package'
    }
    await self._repository.save(renewal)
    return renewal

  async def create_amendment(self, contract_id: str, *, organization_id: str, owner_id: str) -> Contract:
    """Create a linked child amendment draft while keeping the signed parent immutable."""
    source = await self._require_scoped(contract_id, organization_id)
    versions = await self.list_versions(contract_id, organization_id=organization_id)
    active = next((item for item in versions if item.get('is_active')), None) or {}
    existing = await self._repository.list_all(organization_id=organization_id, limit=500, offset=0)
    prefix = f'{source.reference_number}-A'
    max_seq = 0
    for item in existing:
      if item.reference_number.startswith(prefix):
        suffix = item.reference_number.removeprefix(prefix)
        if suffix.isdigit():
          max_seq = max(max_seq, int(suffix))
    next_ref = f'{prefix}{max_seq + 1}'[:64]
    amendment = await self.create_contract(
      title=f'{source.title} — Amendment {max_seq + 1}',
      reference_number=next_ref,
      counterparty=source.counterparty,
      organization_id=organization_id,
      owner_id=owner_id,
      tags=[*source.tags, f'amendment-of:{source.id}'],
      content=active.get('content'),
      structure=active.get('structure'),
    )
    amendment.template_key = source.template_key
    amendment.template_fields = {
      key: value
      for key, value in source.template_fields.items()
      if key != 'signature_package'
    }
    await self._repository.save(amendment)
    return amendment

  async def prepare_signature_package(self, contract_id: str, *, organization_id: str, actor_id: str, signers: list[dict]) -> dict:
    contract = await self._require_scoped(contract_id, organization_id)
    versions = await self.list_versions(contract_id, organization_id=organization_id)
    active = next((item for item in versions if item.get('is_active')), None)
    if active is None:
      raise ValidationError('The contract has no active version to sign')
    package = {
      'package_id': f'{contract.id}:{active["id"]}',
      'contract_id': contract.id,
      'version_id': active['id'],
      'version_number': active['version_number'],
      'status': 'READY_FOR_SIGNATURE',
      'signers': signers,
      'updated_by': actor_id,
      'updated_at': utc_now().isoformat(),
    }
    contract.template_fields = {**contract.template_fields, 'signature_package': package}
    await self._repository.save(contract)
    return package

  async def get_signature_package(self, contract_id: str, *, organization_id: str) -> dict | None:
    contract = await self._require_scoped(contract_id, organization_id)
    return contract.template_fields.get('signature_package')

  async def update_signature_status(self, contract_id: str, *, organization_id: str, actor_id: str, status: str) -> dict:
    allowed = {'READY_FOR_SIGNATURE', 'SENT', 'VIEWED', 'SIGNED', 'DECLINED', 'VOIDED'}
    if status not in allowed:
      raise ValidationError('Unsupported signature status')
    contract = await self._require_scoped(contract_id, organization_id)
    package = contract.template_fields.get('signature_package')
    if not package:
      raise NotFoundError('No signature package exists for this contract')
    package = {**package, 'status': status, 'updated_by': actor_id, 'updated_at': utc_now().isoformat()}
    contract.template_fields = {**contract.template_fields, 'signature_package': package}
    await self._repository.save(contract)
    return package

  async def update_signature_callback(self, contract_id: str, *, organization_id: str, actor_id: str, status: str, provider: str, provider_envelope_id: str) -> dict:
    contract = await self._require_scoped(contract_id, organization_id)
    existing = contract.template_fields.get('signature_package') or {}
    recorded_envelope = existing.get('provider_envelope_id')
    if recorded_envelope and recorded_envelope != provider_envelope_id:
      raise ConflictError(
        'Signature callback envelope does not match the recorded package',
        details={'contract_id': contract_id},
      )
    package = await self.update_signature_status(contract_id, organization_id=organization_id, actor_id=actor_id, status=status)
    contract = await self._require_scoped(contract_id, organization_id)
    package = {**package, 'provider': provider, 'provider_envelope_id': provider_envelope_id}
    contract.template_fields = {**contract.template_fields, 'signature_package': package}
    await self._repository.save(contract)
    return package

  async def update_external_signature_callback(self, contract_id: str, *, actor_id: str, status: str, provider: str, provider_envelope_id: str) -> dict:
    """Update a provider callback after the transport has authenticated it."""
    contract = await self._repository.get_by_id(contract_id)
    if contract is None:
      raise NotFoundError(f'Contract not found: {contract_id}')
    return await self.update_signature_callback(
      contract_id,
      organization_id=contract.organization_id,
      actor_id=actor_id,
      status=status,
      provider=provider,
      provider_envelope_id=provider_envelope_id,
    )

  async def record_wet_ink_signature(
    self,
    contract_id: str,
    *,
    organization_id: str,
    actor_id: str,
    signed_document_id: str,
    file_name: str,
    notes: str | None = None,
  ) -> dict:
    """Record a verified wet-ink signed PDF and transition approved contracts to ACTIVE."""
    contract = await self._require_scoped(contract_id, organization_id)
    versions = await self.list_versions(contract_id, organization_id=organization_id)
    active = next((item for item in versions if item.get('is_active')), versions[-1] if versions else {})
    existing = contract.template_fields.get('signature_package') or {}
    package = {
      **existing,
      'package_id': existing.get('package_id') or f'{contract.id}:{active.get("id", "wet-ink")}',
      'contract_id': contract.id,
      'version_id': active.get('id'),
      'version_number': active.get('version_number', 1),
      'status': 'SIGNED',
      'provider': 'wet-ink',
      'signed_document_id': signed_document_id,
      'signed_file_name': file_name,
      'notes': notes,
      'signers': existing.get('signers', []),
      'updated_by': actor_id,
      'updated_at': utc_now().isoformat(),
    }
    contract.template_fields = {**contract.template_fields, 'signature_package': package}
    await self._repository.save(contract)
    if contract.state == 'APPROVED':
      await self.transition(contract.id, 'EXECUTED', organization_id=organization_id, actor_id=actor_id)
      await self.transition(contract.id, 'ACTIVE', organization_id=organization_id, actor_id=actor_id)
    elif contract.state == 'EXECUTED':
      await self.transition(contract.id, 'ACTIVE', organization_id=organization_id, actor_id=actor_id)
    refreshed = await self._require_scoped(contract_id, organization_id)
    return {'package': package, 'state': refreshed.state}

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
    effective_date: datetime | None = None,
    expiry_date: datetime | None = None,
    ai_metadata: dict | None = None,
    event_type: str = 'contract.updated',
    actor_id: str | None = None,
    expected_version_id: str | None = None,
  ) -> Contract:
    """Update mutable fields and snapshot a new immutable version.

    ``ai_metadata`` records provenance when the version results from
    applying AI-review suggestions; ``event_type``/``actor_id`` keep the
    audit event truthful about who did what.
    """
    contract = await self._require_scoped(contract_id, organization_id)
    if expected_version_id is not None and contract.current_version_id != expected_version_id:
      raise ConflictError('Contract changed since you opened it. Reload before saving.', details={'current_version_id': contract.current_version_id, 'expected_version_id': expected_version_id})
    next_effective = effective_date if effective_date is not None else contract.effective_date
    next_expiry = expiry_date if expiry_date is not None else contract.expiry_date
    if next_effective is not None and next_expiry is not None and next_expiry < next_effective:
      raise ValidationError('Expiry date cannot be earlier than effective date')
    if title is not None:
      contract.title = title
    if reference_number is not None:
      contract.reference_number = reference_number
    if counterparty is not None:
      contract.counterparty = counterparty
    if tags is not None:
      contract.tags = self._normalize_tags(tags)
    if effective_date is not None:
      contract.effective_date = effective_date
    if expiry_date is not None:
      contract.expiry_date = expiry_date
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

  async def transition(
    self,
    contract_id: str,
    new_state: str,
    *,
    organization_id: str,
    actor_id: str | None = None,
  ) -> Contract:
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
          metadata={'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': actor_id or contract.owner_id, 'organization_id': organization_id},
        )
      )
    return contract

  async def get_contract(self, contract_id: str, *, organization_id: str) -> Contract:
    return await self._require_scoped(contract_id, organization_id)

  async def list_contracts(self, *, organization_id: str, user_id: str | None = None, is_admin: bool = False, limit: int = 100, offset: int = 0) -> list[Contract]:
    if user_id is None:
      return await self._repository.list_all(organization_id=organization_id, limit=limit, offset=offset)
    return await self._repository.list_visible(organization_id=organization_id, user_id=user_id, is_admin=is_admin, limit=limit, offset=offset)

  async def count_contracts(self, *, organization_id: str, user_id: str | None = None, is_admin: bool = False) -> int:
    if user_id is None:
      return await self._repository.count(organization_id=organization_id)
    return await self._repository.count_visible(organization_id=organization_id, user_id=user_id, is_admin=is_admin)

  async def can_read(self, contract_id: str, *, organization_id: str, user_id: str, is_admin: bool) -> bool:
    return await self._repository.visible_to(contract_id=contract_id, organization_id=organization_id, user_id=user_id, is_admin=is_admin)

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
