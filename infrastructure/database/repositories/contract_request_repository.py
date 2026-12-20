"""SQL repository for self-service contract requests."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import func, select

from backend.core.utils import new_id, utc_now
from infrastructure.database.models.contract_requests import ContractRequestModel
from infrastructure.database.session import unit_of_work


class SqlContractRequestRepository:
  async def next_request_number(self, organization_id: str, year: int) -> str:
    prefix = f'REQ-{year}-'
    async with unit_of_work() as session:
      rows = (
        await session.execute(
          select(ContractRequestModel.request_number).where(
            ContractRequestModel.organization_id == organization_id,
            ContractRequestModel.request_number.like(f'{prefix}%'),
          )
        )
      ).scalars().all()
    max_seq = 0
    for number in rows:
      suffix = number.removeprefix(prefix)
      if suffix.isdigit():
        max_seq = max(max_seq, int(suffix))
    return f'{prefix}{max_seq + 1:04d}'

  async def create(
    self,
    *,
    organization_id: str,
    requester_id: str,
    title: str,
    counterparty: str,
    department: str | None = None,
    contract_type: str = 'GENERAL',
    estimated_value: Decimal | None = None,
    currency: str = 'IRR',
    desired_effective_date: date | None = None,
    desired_expiry_date: date | None = None,
    urgency: str = 'NORMAL',
    justification: str | None = None,
    attachment_name: str | None = None,
    attachment_path: str | None = None,
    attachment_content_type: str | None = None,
  ) -> ContractRequestModel:
    now = utc_now()
    request_number = await self.next_request_number(organization_id, now.year)
    item = ContractRequestModel(
      id=new_id(),
      organization_id=organization_id,
      request_number=request_number,
      title=title,
      counterparty=counterparty,
      department=department,
      contract_type=contract_type,
      estimated_value=estimated_value,
      currency=currency,
      desired_effective_date=desired_effective_date,
      desired_expiry_date=desired_expiry_date,
      urgency=urgency,
      justification=justification,
      status='SUBMITTED',
      requester_id=requester_id,
      attachment_name=attachment_name,
      attachment_path=attachment_path,
      attachment_content_type=attachment_content_type,
      created_at=now,
      updated_at=now,
    )
    async with unit_of_work() as session:
      session.add(item)
      await session.flush()
      await session.refresh(item)
    return item

  async def get(self, request_id: str, organization_id: str) -> ContractRequestModel | None:
    async with unit_of_work() as session:
      result = await session.execute(
        select(ContractRequestModel).where(
          ContractRequestModel.id == request_id,
          ContractRequestModel.organization_id == organization_id,
        )
      )
      return result.scalars().first()

  async def list(
    self,
    organization_id: str,
    *,
    requester_id: str | None = None,
    status: str | None = None,
    limit: int = 100,
    offset: int = 0,
  ) -> tuple[list[ContractRequestModel], int]:
    filters = [ContractRequestModel.organization_id == organization_id]
    if requester_id is not None:
      filters.append(ContractRequestModel.requester_id == requester_id)
    if status is not None:
      filters.append(ContractRequestModel.status == status)
    async with unit_of_work() as session:
      total = int(
        (await session.execute(select(func.count()).select_from(ContractRequestModel).where(*filters))).scalar_one()
      )
      rows = (
        await session.execute(
          select(ContractRequestModel)
          .where(*filters)
          .order_by(ContractRequestModel.created_at.desc())
          .limit(limit)
          .offset(offset)
        )
      ).scalars().all()
      return list(rows), total

  async def update(
    self,
    request_id: str,
    organization_id: str,
    *,
    status: str | None = None,
    assigned_manager_id: str | None = None,
    linked_contract_id: str | None = None,
    triage_notes: str | None = None,
  ) -> ContractRequestModel | None:
    async with unit_of_work() as session:
      result = await session.execute(
        select(ContractRequestModel).where(
          ContractRequestModel.id == request_id,
          ContractRequestModel.organization_id == organization_id,
        )
      )
      item = result.scalars().first()
      if item is None:
        return None
      if status is not None:
        item.status = status
      if assigned_manager_id is not None:
        item.assigned_manager_id = assigned_manager_id
      if linked_contract_id is not None:
        item.linked_contract_id = linked_contract_id
      if triage_notes is not None:
        item.triage_notes = triage_notes
      item.updated_at = utc_now()
      await session.flush()
      await session.refresh(item)
      return item
