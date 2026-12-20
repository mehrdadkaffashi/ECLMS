from datetime import date, timedelta

from backend.core.exceptions import NotFoundError, StateTransitionError, ValidationError
from backend.core.utils import utc_now
from backend.modules.contracts.domain.guarantee import Guarantee

ALLOWED_GUARANTEE_TRANSITIONS = {
  'ACTIVE': {'EXTENDED', 'RELEASED', 'CLAIMED', 'EXPIRED'},
  'EXTENDED': {'EXTENDED', 'RELEASED', 'CLAIMED', 'EXPIRED'},
}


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

  async def transition(
    self,
    guarantee_id: str,
    *,
    organization_id: str,
    new_state: str,
    new_expires_on: date | None = None,
  ):
    row = await self._repository.get(guarantee_id)
    if row is None:
      raise NotFoundError(f'Guarantee not found: {guarantee_id}')
    await self._contracts.get_contract(row['contract_id'], organization_id=organization_id)
    target = new_state.strip().upper()
    allowed = ALLOWED_GUARANTEE_TRANSITIONS.get(row['state'], set())
    if target not in allowed:
      raise StateTransitionError(
        f'Invalid guarantee transition from {row["state"]} to {target}',
        details={'current': row['state'], 'requested': target},
      )
    if target == 'EXTENDED' and (new_expires_on is None or new_expires_on < row['expires_on']):
      raise ValidationError('Extending a guarantee requires a new expiry date on or after the current expiry date')
    updated = await self._repository.update_state(guarantee_id, state=target, expires_on=new_expires_on)
    return updated

  async def warnings(self, organization_id, days=30):
    rows = await self._repository.list_expiring(utc_now().date() + timedelta(days=days), organization_id=organization_id)
    result = []
    for row in rows:
      row['warning'] = Guarantee(**{key: row[key] for key in ('contract_id','guarantee_type','direction','amount','currency','issuer','beneficiary','serial_number','valid_from','expires_on','id','state','created_at')}).warning()
      result.append(row)
    return result
