from __future__ import annotations

import json
from datetime import UTC, datetime

from sqlalchemy import select

from backend.core.utils import new_id
from infrastructure.database.models.contracts import ContractDraftModel
from infrastructure.database.session import unit_of_work


class SqlContractDraftRepository:
  async def list_for_owner(self, organization_id: str, owner_id: str) -> list[dict]:
    async with unit_of_work() as session:
      rows = (await session.execute(select(ContractDraftModel).where(ContractDraftModel.organization_id == organization_id, ContractDraftModel.owner_id == owner_id).order_by(ContractDraftModel.updated_at.desc()))).scalars().all()
      return [self._item(row) for row in rows]

  async def get(self, draft_id: str, organization_id: str, owner_id: str) -> dict | None:
    async with unit_of_work() as session:
      row = await session.get(ContractDraftModel, draft_id)
      if row is None or row.organization_id != organization_id or row.owner_id != owner_id:
        return None
      return self._item(row)

  async def save(self, *, draft_id: str | None, organization_id: str, owner_id: str, template_key: str, payload: dict, expected_version: int | None = None) -> dict:
    now = datetime.now(UTC)
    async with unit_of_work() as session:
      row = await session.get(ContractDraftModel, draft_id) if draft_id else None
      if row is None:
        row = ContractDraftModel(id=new_id(), organization_id=organization_id, owner_id=owner_id, template_key=template_key, payload_json=json.dumps(payload, ensure_ascii=False), version=1, created_at=now, updated_at=now)
        session.add(row)
      else:
        if row.organization_id != organization_id or row.owner_id != owner_id:
          return None
        if expected_version is not None and row.version != expected_version:
          return None
        row.template_key = template_key
        row.payload_json = json.dumps(payload, ensure_ascii=False)
        row.version += 1
        row.updated_at = now
      await session.flush()
      return self._item(row)

  @staticmethod
  def _item(row: ContractDraftModel) -> dict:
    return {'id': row.id, 'template_key': row.template_key, 'payload': json.loads(row.payload_json), 'version': row.version, 'created_at': row.created_at.isoformat(), 'updated_at': row.updated_at.isoformat()}
