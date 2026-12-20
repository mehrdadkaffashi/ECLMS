from datetime import date

from sqlalchemy import select

from backend.modules.contracts.domain.guarantee import Guarantee
from infrastructure.database.models.contracts import ContractModel
from infrastructure.database.models.guarantees import GuaranteeModel
from infrastructure.database.session import unit_of_work


class SqlGuaranteeRepository:
  async def save(self, item: Guarantee):
    async with unit_of_work() as session:
      session.add(GuaranteeModel(**item.__dict__))
      await session.flush()
    return item

  async def list_for_contract(self, contract_id):
    async with unit_of_work() as session:
      rows = (await session.execute(select(GuaranteeModel).where(GuaranteeModel.contract_id == contract_id))).scalars().all()
      return [self._serialize(row) for row in rows]

  async def list_for_organization(self, organization_id: str):
    async with unit_of_work() as session:
      stmt = (
        select(GuaranteeModel)
        .join(ContractModel, ContractModel.id == GuaranteeModel.contract_id)
        .where(ContractModel.organization_id == organization_id)
      )
      rows = (await session.execute(stmt)).scalars().all()
      return [self._serialize(row) for row in rows]

  async def list_expiring(self, before: date, organization_id: str | None = None):
    async with unit_of_work() as session:
      stmt = select(GuaranteeModel).where(GuaranteeModel.expires_on <= before, GuaranteeModel.state == 'ACTIVE')
      if organization_id is not None:
        stmt = stmt.join(ContractModel, ContractModel.id == GuaranteeModel.contract_id).where(
          ContractModel.organization_id == organization_id
        )
      rows = (await session.execute(stmt)).scalars().all()
      return [self._serialize(row) for row in rows]

  @staticmethod
  def _serialize(row):
    return {key: getattr(row, key) for key in ('id', 'contract_id', 'guarantee_type', 'direction', 'amount', 'currency', 'issuer', 'beneficiary', 'serial_number', 'valid_from', 'expires_on', 'state', 'created_at')}
