from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select

from backend.core.utils import new_id
from infrastructure.database.models.contract_access import ContractAccessGrantModel
from infrastructure.database.models.contracts import ContractModel
from infrastructure.database.models.identity import UserModel
from infrastructure.database.session import unit_of_work


class ContractAccessRepository:
  async def list(self, contract_id: str, organization_id: str) -> list[dict]:
    async with unit_of_work() as session:
      rows = (await session.execute(select(ContractAccessGrantModel, UserModel).join(UserModel, UserModel.id == ContractAccessGrantModel.user_id).where(ContractAccessGrantModel.contract_id == contract_id, ContractAccessGrantModel.organization_id == organization_id).order_by(ContractAccessGrantModel.created_at))).all()
      return [{**self._grant(g), 'user': {'id': u.id, 'username': u.username, 'email': u.email, 'full_name': u.full_name}} for g, u in rows]

  async def upsert(self, *, contract_id: str, organization_id: str, user_id: str, access_level: str, granted_by: str, reason: str | None, expires_at: datetime | None) -> dict:
    async with unit_of_work() as session:
      contract = await session.get(ContractModel, contract_id)
      user = await session.get(UserModel, user_id)
      if not contract or contract.organization_id != organization_id or not user or user.organization_id != organization_id:
        return None
      row = (await session.execute(select(ContractAccessGrantModel).where(ContractAccessGrantModel.contract_id == contract_id, ContractAccessGrantModel.user_id == user_id, ContractAccessGrantModel.access_level == access_level))).scalars().first()
      now = datetime.now(UTC)
      if row:
        row.access_level, row.granted_by, row.reason, row.expires_at, row.revoked_at = access_level, granted_by, reason, expires_at, None
      else:
        row = ContractAccessGrantModel(id=new_id(), contract_id=contract_id, organization_id=organization_id, user_id=user_id, access_level=access_level, granted_by=granted_by, reason=reason, expires_at=expires_at, created_at=now)
        session.add(row)
      await session.flush()
      return self._grant(row)

  async def revoke(self, *, contract_id: str, organization_id: str, grant_id: str) -> bool:
    async with unit_of_work() as session:
      row = (await session.execute(select(ContractAccessGrantModel).where(ContractAccessGrantModel.id == grant_id, ContractAccessGrantModel.contract_id == contract_id, ContractAccessGrantModel.organization_id == organization_id, ContractAccessGrantModel.revoked_at.is_(None)))).scalars().first()
      if not row:
        return False
      row.revoked_at = datetime.now(UTC)
      await session.flush()
      return True

  @staticmethod
  def _grant(row: ContractAccessGrantModel) -> dict:
    return {'id': row.id, 'contract_id': row.contract_id, 'user_id': row.user_id, 'access_level': row.access_level, 'granted_by': row.granted_by, 'reason': row.reason, 'expires_at': row.expires_at, 'revoked_at': row.revoked_at, 'created_at': row.created_at}
