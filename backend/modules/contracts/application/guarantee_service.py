from datetime import timedelta

from backend.core.utils import utc_now
from backend.modules.contracts.domain.guarantee import Guarantee


class GuaranteeService:
  def __init__(self, repository, contracts):
    self._repository = repository
    self._contracts = contracts

  async def create(self, *, organization_id, **data):
    await self._contracts.get_contract(data['contract_id'], organization_id=organization_id)
    return await self._repository.save(Guarantee(**data))

  async def list(self, contract_id, organization_id):
    await self._contracts.get_contract(contract_id, organization_id=organization_id)
    return await self._repository.list_for_contract(contract_id)

  async def list_for_organization(self, organization_id: str):
    return await self._repository.list_for_organization(organization_id)

  async def warnings(self, organization_id, days=30):
    rows = await self._repository.list_expiring(utc_now().date() + timedelta(days=days), organization_id=organization_id)
    result = []
    for row in rows:
      row['warning'] = Guarantee(**{key: row[key] for key in ('contract_id','guarantee_type','direction','amount','currency','issuer','beneficiary','serial_number','valid_from','expires_on','id','state','created_at')}).warning()
      result.append(row)
    return result
