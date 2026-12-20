"""Application service for self-service contract intake requests."""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import PurePath

from backend.core.exceptions import ConflictError, ForbiddenError, NotFoundError, ValidationError
from backend.core.utils import new_id, utc_now

ALLOWED_CURRENCIES = {'IRR', 'IRT', 'USD', 'EUR', 'AED', 'GBP'}
ALLOWED_URGENCIES = {'LOW', 'NORMAL', 'HIGH', 'URGENT'}
ALLOWED_TRIAGE_STATUSES = {'IN_TRIAGE', 'RETURNED', 'REJECTED'}


def _safe_filename(raw_name: str | None) -> str:
  name = PurePath(str(raw_name or 'attachment.docx').replace('\\', '/')).name
  name = name.replace('\x00', '').strip()[:255]
  return name or 'attachment.docx'


def _date_to_utc_datetime(value: date | None) -> datetime | None:
  if value is None:
    return None
  return datetime(value.year, value.month, value.day, tzinfo=UTC)


class ContractRequestService:
  """Handles intake, attachment storage, triage, and conversion into contracts."""

  def __init__(self, repository, contracts, storage) -> None:
    self._repository = repository
    self._contracts = contracts
    self._storage = storage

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
    file_name: str | None = None,
    file_content: bytes | None = None,
    max_upload_bytes: int = 25 * 1024 * 1024,
  ) -> dict:
    clean_title = title.strip()
    clean_counterparty = counterparty.strip()
    if not clean_title:
      raise ValidationError('Request title is required')
    if not clean_counterparty:
      raise ValidationError('Counterparty is required')
    clean_currency = currency.strip().upper() or 'IRR'
    if clean_currency not in ALLOWED_CURRENCIES:
      raise ValidationError(f'Unsupported currency: {clean_currency}')
    clean_urgency = urgency.strip().upper() or 'NORMAL'
    if clean_urgency not in ALLOWED_URGENCIES:
      raise ValidationError(f'Unsupported urgency: {clean_urgency}')
    if estimated_value is not None and estimated_value < 0:
      raise ValidationError('Estimated value cannot be negative')
    if desired_effective_date and desired_expiry_date and desired_expiry_date < desired_effective_date:
      raise ValidationError('Desired expiry date cannot be earlier than effective date')

    attachment_name: str | None = None
    attachment_path: str | None = None
    attachment_content_type: str | None = None
    if file_content is not None:
      safe_name = _safe_filename(file_name)
      lower = safe_name.lower()
      if not file_content:
        raise ValidationError('Attachment file is empty')
      if len(file_content) > max_upload_bytes:
        raise ValidationError('Attachment exceeds the configured upload limit')
      if lower.endswith('.docx'):
        if not file_content.startswith(b'PK\x03\x04'):
          raise ValidationError('Attachment is not a valid DOCX package')
        attachment_content_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      elif lower.endswith('.pdf'):
        if not file_content.startswith(b'%PDF'):
          raise ValidationError('Attachment is not a valid PDF document')
        attachment_content_type = 'application/pdf'
      else:
        raise ValidationError('Only .docx and .pdf attachments are supported')
      attachment_name = safe_name
      attachment_path = f'requests/{organization_id}/{new_id()}-{safe_name}'
      await self._storage.put(attachment_path, file_content, content_type=attachment_content_type)

    item = await self._repository.create(
      organization_id=organization_id,
      requester_id=requester_id,
      title=clean_title,
      counterparty=clean_counterparty,
      department=department.strip() if department else None,
      contract_type=contract_type.strip().upper() or 'GENERAL',
      estimated_value=estimated_value,
      currency=clean_currency,
      desired_effective_date=desired_effective_date,
      desired_expiry_date=desired_expiry_date,
      urgency=clean_urgency,
      justification=justification.strip() if justification else None,
      attachment_name=attachment_name,
      attachment_path=attachment_path,
      attachment_content_type=attachment_content_type,
    )
    return self._serialize(item)

  async def list(
    self,
    *,
    organization_id: str,
    actor_id: str,
    can_triage: bool,
    mine_only: bool = False,
    status: str | None = None,
    limit: int = 100,
    offset: int = 0,
  ) -> tuple[list[dict], int]:
    requester_filter = actor_id if (not can_triage or mine_only) else None
    clean_status = status.strip().upper() if status else None
    rows, total = await self._repository.list(
      organization_id,
      requester_id=requester_filter,
      status=clean_status,
      limit=max(1, min(limit, 200)),
      offset=max(0, offset),
    )
    return [self._serialize(row) for row in rows], total

  async def get(self, request_id: str, *, organization_id: str, actor_id: str, can_triage: bool) -> dict:
    item = await self._require_accessible(request_id, organization_id=organization_id, actor_id=actor_id, can_triage=can_triage)
    return self._serialize(item)

  async def download_attachment(
    self,
    request_id: str,
    *,
    organization_id: str,
    actor_id: str,
    can_triage: bool,
  ) -> tuple[bytes, str, str]:
    item = await self._require_accessible(request_id, organization_id=organization_id, actor_id=actor_id, can_triage=can_triage)
    if not item.attachment_path or not item.attachment_name:
      raise NotFoundError('No attachment found on this request')
    payload = await self._storage.get(item.attachment_path)
    if payload is None:
      raise NotFoundError('Attachment content is unavailable')
    content_type = item.attachment_content_type or 'application/octet-stream'
    return payload, item.attachment_name, content_type

  async def triage(
    self,
    request_id: str,
    *,
    organization_id: str,
    actor_id: str,
    status: str,
    triage_notes: str | None = None,
    assigned_manager_id: str | None = None,
  ) -> dict:
    clean_status = status.strip().upper()
    if clean_status not in ALLOWED_TRIAGE_STATUSES:
      raise ValidationError(f'Invalid triage status: {clean_status}')
    item = await self._repository.get(request_id, organization_id)
    if item is None:
      raise NotFoundError(f'Contract request not found: {request_id}')
    if item.status == 'CONVERTED':
      raise ConflictError('Converted requests cannot be retriaged')
    updated = await self._repository.update(
      request_id,
      organization_id,
      status=clean_status,
      assigned_manager_id=assigned_manager_id or actor_id,
      triage_notes=triage_notes.strip() if triage_notes is not None else item.triage_notes,
    )
    return self._serialize(updated)

  async def convert_to_contract(
    self,
    request_id: str,
    *,
    organization_id: str,
    actor_id: str,
    reference_number: str | None = None,
    triage_notes: str | None = None,
  ) -> dict:
    item = await self._repository.get(request_id, organization_id)
    if item is None:
      raise NotFoundError(f'Contract request not found: {request_id}')
    if item.status == 'CONVERTED' and item.linked_contract_id:
      raise ConflictError('This request has already been converted into a contract')
    if item.status == 'REJECTED':
      raise ConflictError('Rejected requests cannot be converted into contracts')

    year = utc_now().year
    default_ref = f'CNT-{year}-{item.request_number.split("-")[-1]}'
    contract_ref = (reference_number or default_ref).strip()[:64] or default_ref

    summary_lines = [
      f'Originated from intake request {item.request_number}.',
      f'Counterparty: {item.counterparty}',
    ]
    if item.department:
      summary_lines.append(f'Department: {item.department}')
    if item.estimated_value is not None:
      summary_lines.append(f'Estimated value: {item.estimated_value} {item.currency}')
    if item.justification:
      summary_lines.extend(['', item.justification])
    if item.attachment_name:
      summary_lines.extend(['', f'Source attachment: {item.attachment_name}'])

    tags = ['from-request', item.request_number.lower()]
    if item.department:
      tags.append(item.department.strip().lower()[:40])

    contract = await self._contracts.create_contract(
      title=item.title,
      reference_number=contract_ref,
      counterparty=item.counterparty,
      organization_id=organization_id,
      owner_id=actor_id,
      tags=tags,
      content='\n'.join(summary_lines),
      effective_date=_date_to_utc_datetime(item.desired_effective_date),
      expiry_date=_date_to_utc_datetime(item.desired_expiry_date),
    )
    updated = await self._repository.update(
      request_id,
      organization_id,
      status='CONVERTED',
      assigned_manager_id=actor_id,
      linked_contract_id=contract.id,
      triage_notes=triage_notes.strip() if triage_notes is not None else item.triage_notes,
    )
    return {
      'request': self._serialize(updated),
      'contract': {
        'id': contract.id,
        'reference_number': contract.reference_number,
        'state': contract.state,
      },
    }

  async def _require_accessible(self, request_id: str, *, organization_id: str, actor_id: str, can_triage: bool):
    item = await self._repository.get(request_id, organization_id)
    if item is None:
      raise NotFoundError(f'Contract request not found: {request_id}')
    if not can_triage and item.requester_id != actor_id:
      raise ForbiddenError('You can only access your own contract requests')
    return item

  @staticmethod
  def _serialize(item) -> dict:
    return {
      'id': item.id,
      'organization_id': item.organization_id,
      'request_number': item.request_number,
      'title': item.title,
      'counterparty': item.counterparty,
      'department': item.department,
      'contract_type': item.contract_type,
      'estimated_value': float(item.estimated_value) if item.estimated_value is not None else None,
      'currency': item.currency,
      'desired_effective_date': item.desired_effective_date.isoformat() if item.desired_effective_date else None,
      'desired_expiry_date': item.desired_expiry_date.isoformat() if item.desired_expiry_date else None,
      'urgency': item.urgency,
      'justification': item.justification,
      'status': item.status,
      'requester_id': item.requester_id,
      'assigned_manager_id': item.assigned_manager_id,
      'linked_contract_id': item.linked_contract_id,
      'triage_notes': item.triage_notes,
      'attachment_name': item.attachment_name,
      'has_attachment': bool(item.attachment_path and item.attachment_name),
      'created_at': item.created_at.isoformat() if item.created_at else None,
      'updated_at': item.updated_at.isoformat() if item.updated_at else None,
    }
