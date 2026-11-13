"""SQLAlchemy-backed contract repository (replaces the in-memory store).

Self-sessioning: each operation opens its own session from the shared
async session factory and commits on success.  Immutable contract
versions are written within the same unit of work as the parent
contract so the version snapshot is atomic with the save.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from sqlalchemy import func, select

from backend.core.exceptions import ConflictError, NotFoundError
from backend.core.utils import new_id
from backend.modules.contracts.domain.contract import Contract
from backend.modules.contracts.domain.structure import numbered_structure
from infrastructure.database.models.contract_access import ContractAccessGrantModel
from infrastructure.database.models.contracts import ContractModel, ContractVersionModel
from infrastructure.database.session import unit_of_work


def _to_domain(model: ContractModel) -> Contract:
  contract = Contract(
    title=model.title,
    reference_number=model.reference_number,
    counterparty=model.counterparty,
    organization_id=model.organization_id,
    owner_id=model.owner_id,
    contract_id=model.id,
  )
  contract.state = model.state
  contract.tags = json.loads(model.tags_json) if model.tags_json else []
  contract.template_key = model.template_key
  contract.template_fields = json.loads(model.template_fields_json) if model.template_fields_json else {}
  contract.effective_date = model.effective_date
  contract.expiry_date = model.expiry_date
  contract.created_at = model.created_at
  contract.updated_at = model.updated_at
  contract.current_version_id = model.current_version_id
  return contract


class SqlContractRepository:
  async def list_visible(self, *, organization_id: str, user_id: str, is_admin: bool, limit: int = 100, offset: int = 0) -> list[Contract]:
    async with unit_of_work() as session:
      now = datetime.now(UTC)
      if is_admin:
        visibility = ContractModel.organization_id == organization_id
      else:
        visibility = (ContractModel.owner_id == user_id) | (
          ContractModel.id.in_(
            select(ContractAccessGrantModel.contract_id).where(
              ContractAccessGrantModel.organization_id == organization_id,
              ContractAccessGrantModel.user_id == user_id,
              ContractAccessGrantModel.revoked_at.is_(None),
              (ContractAccessGrantModel.expires_at.is_(None) | (ContractAccessGrantModel.expires_at > now)),
            )
          )
        )
      stmt = select(ContractModel).where(ContractModel.organization_id == organization_id, visibility).order_by(ContractModel.created_at).limit(limit).offset(offset)
      return [_to_domain(m) for m in (await session.execute(stmt)).scalars().all()]

  async def count_visible(self, *, organization_id: str, user_id: str, is_admin: bool) -> int:
    async with unit_of_work() as session:
      now = datetime.now(UTC)
      if is_admin:
        visibility = ContractModel.organization_id == organization_id
      else:
        visibility = (ContractModel.owner_id == user_id) | ContractModel.id.in_(select(ContractAccessGrantModel.contract_id).where(ContractAccessGrantModel.organization_id == organization_id, ContractAccessGrantModel.user_id == user_id, ContractAccessGrantModel.revoked_at.is_(None), (ContractAccessGrantModel.expires_at.is_(None) | (ContractAccessGrantModel.expires_at > now))))
      return (await session.execute(select(func.count(ContractModel.id)).where(ContractModel.organization_id == organization_id, visibility))).scalar_one()

  async def visible_to(self, *, contract_id: str, organization_id: str, user_id: str, is_admin: bool) -> bool:
    async with unit_of_work() as session:
      contract = await session.get(ContractModel, contract_id)
      if contract is None or contract.organization_id != organization_id:
        return False
      if is_admin or contract.owner_id == user_id:
        return True
      now = datetime.now(UTC)
      grant = await session.execute(select(ContractAccessGrantModel.id).where(ContractAccessGrantModel.contract_id == contract_id, ContractAccessGrantModel.organization_id == organization_id, ContractAccessGrantModel.user_id == user_id, ContractAccessGrantModel.revoked_at.is_(None), (ContractAccessGrantModel.expires_at.is_(None) | (ContractAccessGrantModel.expires_at > now))).limit(1))
      return grant.scalar_one_or_none() is not None

  async def get_by_id(self, contract_id: str) -> Contract | None:
    async with unit_of_work() as session:
      model = await session.get(ContractModel, contract_id)
      return _to_domain(model) if model else None

  async def require_by_id(self, contract_id: str) -> Contract:
    contract = await self.get_by_id(contract_id)
    if contract is None:
      raise NotFoundError(f'Contract not found: {contract_id}')
    return contract

  async def save(self, contract: Contract, *, expected_version_id: str | None = None) -> Contract:
    async with unit_of_work() as session:
      if expected_version_id is not None:
        result = await session.execute(
          ContractModel.__table__.update()
          .where(ContractModel.id == contract.id, ContractModel.current_version_id == expected_version_id)
          .values(
            title=contract.title,
            reference_number=contract.reference_number,
            counterparty=contract.counterparty,
            tags_json=json.dumps(contract.tags, ensure_ascii=False),
            state=contract.state,
            template_key=contract.template_key,
            template_fields_json=json.dumps(contract.template_fields, ensure_ascii=False) if contract.template_fields else None,
            effective_date=contract.effective_date,
            expiry_date=contract.expiry_date,
            updated_at=contract.updated_at,
          )
        )
        if result.rowcount != 1:
          raise ConflictError('Contract changed since you opened it. Reload before saving.')
        await session.flush()
        return contract
      existing = await session.get(ContractModel, contract.id)
      if existing is None:
        session.add(
          ContractModel(
            id=contract.id,
            title=contract.title,
            reference_number=contract.reference_number,
            counterparty=contract.counterparty,
            tags_json=json.dumps(contract.tags, ensure_ascii=False),
            state=contract.state,
            organization_id=contract.organization_id,
            owner_id=contract.owner_id,
            current_version_id=contract.current_version_id,
            template_key=contract.template_key,
            template_fields_json=json.dumps(contract.template_fields, ensure_ascii=False) if contract.template_fields else None,
            effective_date=contract.effective_date,
            expiry_date=contract.expiry_date,
            created_at=contract.created_at,
            updated_at=contract.updated_at,
          )
        )
      else:
        existing.title = contract.title
        existing.reference_number = contract.reference_number
        existing.counterparty = contract.counterparty
        existing.tags_json = json.dumps(contract.tags, ensure_ascii=False)
        existing.state = contract.state
        existing.current_version_id = contract.current_version_id
        existing.template_key = contract.template_key
        existing.template_fields_json = json.dumps(contract.template_fields, ensure_ascii=False) if contract.template_fields else None
        existing.effective_date = contract.effective_date
        existing.expiry_date = contract.expiry_date
        existing.updated_at = contract.updated_at
      await session.flush()
    return contract

  async def list_all(self, *, organization_id: str, limit: int = 100, offset: int = 0) -> list[Contract]:
    async with unit_of_work() as session:
      stmt = (
        select(ContractModel)
        .where(ContractModel.organization_id == organization_id)
        .order_by(ContractModel.created_at)
        .limit(limit)
        .offset(offset)
      )
      models = (await session.execute(stmt)).scalars().all()
      return [_to_domain(m) for m in models]

  async def count(self, *, organization_id: str) -> int:
    async with unit_of_work() as session:
      stmt = select(func.count(ContractModel.id)).where(ContractModel.organization_id == organization_id)
      return (await session.execute(stmt)).scalar_one()

  async def create_version(
    self,
    contract: Contract,
    content: str | None = None,
    structure: list[dict] | None = None,
    ai_metadata: dict | None = None,
  ) -> int:
    """Create the next immutable version snapshot and mark it active.

    Written in the same transaction as the parent contract save.
    ``ai_metadata`` records provenance when the version was created by
    applying AI-review suggestions (provider, findings, approver).
    """
    async with unit_of_work() as session:
      stmt = select(ContractVersionModel.version_number).where(
        ContractVersionModel.contract_id == contract.id
      )
      numbers = (await session.execute(stmt)).scalars().all()
      version_number = max(numbers, default=0) + 1
      version_id = new_id()

      await session.execute(
        ContractVersionModel.__table__.update()
        .where(ContractVersionModel.contract_id == contract.id)
        .values(is_active=False)
      )
      session.add(
        ContractVersionModel(
          id=version_id,
          contract_id=contract.id,
          version_number=version_number,
          title=contract.title,
          counterparty=contract.counterparty,
          content=content,
          structure_json=json.dumps(structure, ensure_ascii=False) if structure is not None else None,
          is_active=True,
          created_by=contract.owner_id,
          created_at=contract.updated_at,
          ai_metadata_json=json.dumps(ai_metadata, ensure_ascii=False) if ai_metadata is not None else None,
        )
      )
      await session.execute(
        ContractModel.__table__.update()
        .where(ContractModel.id == contract.id)
        .values(current_version_id=version_id, updated_at=contract.updated_at)
      )
      await session.flush()
    contract.current_version_id = version_id
    return version_number

  async def get_active_version(self, contract_id: str) -> dict | None:
    """Return the active version snapshot, if any, as a plain dict."""
    async with unit_of_work() as session:
      stmt = (
        select(ContractVersionModel)
        .where(ContractVersionModel.contract_id == contract_id, ContractVersionModel.is_active.is_(True))
      )
      v = (await session.execute(stmt)).scalars().first()
      if v is None:
        return None
      return {
        'id': v.id,
        'version_number': v.version_number,
        'content': v.content,
        'structure': json.loads(v.structure_json) if v.structure_json else None,
      }

  async def list_versions(self, contract_id: str) -> list[dict]:
    async with unit_of_work() as session:
      stmt = (
        select(ContractVersionModel)
        .where(ContractVersionModel.contract_id == contract_id)
        .order_by(ContractVersionModel.version_number)
      )
      models = (await session.execute(stmt)).scalars().all()
      result = [
        {
          'id': v.id,
          'version_number': v.version_number,
          'title': v.title,
          'counterparty': v.counterparty,
          'content': v.content,
          'structure': json.loads(v.structure_json) if v.structure_json else None,
          'is_active': v.is_active,
          'created_at': v.created_at,
          'ai_metadata': json.loads(v.ai_metadata_json) if v.ai_metadata_json else None,
        }
        for v in models
      ]
      for item in result:
        _, articles, notes = numbered_structure(item['structure'])
        item['article_count'] = articles
        item['note_count'] = notes
      return result
