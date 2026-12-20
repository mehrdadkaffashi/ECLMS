"""Contract API routes (API_CONTRACT_SPECIFICATION section 4.2).

    POST   /api/v1/contracts                       (contract.create)
    GET    /api/v1/contracts                       (contract.read)
    GET    /api/v1/contracts/{id}                  (contract.read)
    PATCH  /api/v1/contracts/{id}                  (contract.update)
    GET    /api/v1/contracts/{id}/versions         (contract.read)
    POST   /api/v1/contracts/{id}/transition       (contract.transition)

Controllers only validate and delegate to the application layer.
Authorization is enforced by the shared RBAC guards.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from io import BytesIO
from pathlib import PurePath
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_abac, require_permission
from backend.config import get_settings
from backend.core.events import Event
from backend.core.exceptions import (
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
)


def _coded(exc_cls, code: str, message: str):
  exc = exc_cls(message)
  exc.code = code
  return exc
from backend.core.utils import new_id
from backend.modules.contracts.application.contract_service import ContractService
from backend.modules.contracts.application.documenso_client import (
  DocumensoClient,
  DocumensoDeliveryError,
  DocumensoNotConfigured,
)
from backend.modules.contracts.application.export_service import build_docx, build_pdf
from backend.modules.contracts.domain.structure import normalize_structure, numbered_structure, render_structure
from backend.modules.contracts.domain.template import list_templates

router = APIRouter(tags=['contracts'])
logger = logging.getLogger('eclms.contracts.api')


def _valid_signature(body: bytes, provided: str, secret: str) -> bool:
  if not provided or not secret:
    return False
  supplied = provided.removeprefix('sha256=').strip()
  expected = hmac.new(secret.encode('utf-8'), body, hashlib.sha256).hexdigest()
  return hmac.compare_digest(supplied, expected)


class CreateContractRequest(BaseModel):
  title: str = Field(min_length=1, max_length=300)
  reference_number: str = Field(min_length=1, max_length=64)
  counterparty: str = Field(min_length=1, max_length=200)
  content: str | None = Field(default=None, max_length=200_000)
  structure: list[dict] | None = None
  tags: list[str] | None = Field(default=None, max_length=30)
  effective_date: datetime | None = None
  expiry_date: datetime | None = None


class CreateFromTemplateRequest(BaseModel):
  template_key: str = Field(min_length=1, max_length=64)
  title: str = Field(min_length=1, max_length=300)
  reference_number: str = Field(min_length=1, max_length=64)
  counterparty: str = Field(min_length=1, max_length=200)
  field_values: dict[str, str] = Field(default_factory=dict)
  tags: list[str] | None = Field(default=None, max_length=30)
  effective_date: datetime | None = None
  expiry_date: datetime | None = None


class DraftRequest(BaseModel):
  id: str | None = Field(default=None, max_length=32)
  template_key: str = Field(min_length=1, max_length=64)
  payload: dict = Field(default_factory=dict)
  expected_version: int | None = Field(default=None, ge=1)


class SignatureSigner(BaseModel):
  name: str = Field(min_length=1, max_length=200)
  email: str = Field(min_length=3, max_length=320)
  role: str = Field(min_length=1, max_length=80)
  recipient_type: str = Field(default='SIGNER', pattern='^(SIGNER|APPROVER|WITNESS|CC)$')
  organization_role: str = Field(default='AUTHORIZED_REPRESENTATIVE', max_length=120)
  order: int = Field(default=1, ge=1)


class SignaturePackageRequest(BaseModel):
  signers: list[SignatureSigner] = Field(default_factory=list, max_length=20)


class SignatureStatusRequest(BaseModel):
  status: str = Field(pattern='^(READY_FOR_SIGNATURE|SENT|VIEWED|SIGNED|DECLINED|VOIDED)$')


class SignatureCallbackRequest(BaseModel):
  contract_id: str = Field(min_length=1, max_length=32)
  status: str = Field(pattern='^(SENT|VIEWED|SIGNED|DECLINED|VOIDED)$')
  provider: str = Field(min_length=1, max_length=80)
  provider_envelope_id: str = Field(min_length=1, max_length=200)


class ContractAccessRequest(BaseModel):
  user_id: str = Field(min_length=1, max_length=32)
  access_level: str = Field(pattern='^(VIEW|REVIEW|EDIT|APPROVE|SIGN)$')
  reason: str | None = Field(default=None, max_length=1000)
  expires_at: datetime | None = None


class UpdateContractRequest(BaseModel):
  expected_version_id: str | None = Field(default=None, min_length=1, max_length=32)
  title: str | None = Field(default=None, min_length=1, max_length=300)
  reference_number: str | None = Field(default=None, min_length=1, max_length=64)
  counterparty: str | None = Field(default=None, min_length=1, max_length=200)
  content: str | None = Field(default=None, max_length=200_000)
  structure: list[dict] | None = None
  tags: list[str] | None = Field(default=None, max_length=30)
  effective_date: datetime | None = None
  expiry_date: datetime | None = None


class TransitionRequest(BaseModel):
  new_state: str = Field(min_length=1)


class FeedbackRequest(BaseModel):
  version_id: str = Field(min_length=1)
  reviewer_role: str = Field(pattern='^(LEGAL|FINANCE)$')
  kind: str = Field(pattern='^(COMMENT|SUGGESTION|REJECTION)$')
  body: str = Field(min_length=1, max_length=10000)
  proposed_text: str | None = Field(default=None, max_length=200000)
  assignment_id: str | None = Field(default=None, min_length=1, max_length=32)


class SendForReviewRequest(BaseModel):
  assignees: dict[str, str] | None = Field(default=None)


class AssignmentRequest(BaseModel):
  assignee_id: str | None = Field(default=None, min_length=1, max_length=32)


class EditPolicyRequest(BaseModel):
  policy: dict


class EditScopeRequest(BaseModel):
  subject_type: str = Field(pattern='^(ROLE|USER)$')
  subject_id: str = Field(min_length=1, max_length=32)
  scope: dict


class FeedbackDecisionRequest(BaseModel):
  status: str = Field(pattern='^(ACCEPTED|REJECTED)$')


class FeedbackMergeRequest(BaseModel):
  new_content: str = Field(min_length=1, max_length=200000)


class GuaranteeRequest(BaseModel):
  guarantee_type: str
  direction: str
  amount: float = Field(gt=0)
  currency: str = Field(min_length=1, max_length=8)
  issuer: str = Field(min_length=1, max_length=200)
  beneficiary: str = Field(min_length=1, max_length=200)
  serial_number: str = Field(min_length=1, max_length=100)
  valid_from: date
  expires_on: date


def _service(request: Request) -> ContractService:
  return request.app.state.container.get_service('contracts.service')


def _review_service(request: Request):
  return request.app.state.container.get_service('contracts.review.service')


def _guarantee_service(request: Request):
  return request.app.state.container.get_service('contracts.guarantee.service')


def _template_service(request: Request):
  return request.app.state.container.get_service('contracts.template.service')


def _request_service(request: Request):
  return request.app.state.container.get_service('contracts.request.service')


class TriageContractRequestBody(BaseModel):
  status: str = Field(pattern='^(IN_TRIAGE|RETURNED|REJECTED)$')
  triage_notes: str | None = Field(default=None, max_length=4000)
  assigned_manager_id: str | None = Field(default=None, max_length=32)


class ConvertContractRequestBody(BaseModel):
  reference_number: str | None = Field(default=None, max_length=64)
  triage_notes: str | None = Field(default=None, max_length=4000)


class GuaranteeTransitionBody(BaseModel):
  new_state: str = Field(pattern='^(EXTENDED|RELEASED|CLAIMED|EXPIRED)$')
  new_expires_on: date | None = None


class ClauseCreateBody(BaseModel):
  title: str = Field(min_length=1, max_length=300)
  category: str = Field(default='LEGAL', pattern='^(LEGAL|FINANCE|OPERATIONAL|COMPLIANCE|DATA_PROTECTION|RISK|COMMERCIAL)$')
  body: str = Field(min_length=1, max_length=50_000)
  is_mandatory: bool = False
  is_locked: bool = False


@router.get('/edit-policies')
async def list_edit_policies(request: Request):
  actor = await require_permission(request, 'user.manage')
  repo = request.app.state.container.get_service('contracts.edit-policy.repository')
  return ok({'items': await repo.list_role_policies(actor.organization_id)}, get_trace_id())


@router.put('/edit-policies/{role_id}')
async def save_edit_policy(role_id: str, payload: EditPolicyRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  item = await request.app.state.container.get_service('contracts.edit-policy.repository').upsert_role_policy(role_id=role_id, organization_id=actor.organization_id, policy=payload.policy, updated_by=actor.id)
  if item is None:
    raise NotFoundError('Role not found')
  return ok(item, get_trace_id())


@router.get('/{contract_id}/edit-scopes')
async def list_edit_scopes(contract_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  await _service(request).get_contract(contract_id, organization_id=actor.organization_id)
  items = await request.app.state.container.get_service('contracts.edit-policy.repository').list_scopes(contract_id, actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.put('/{contract_id}/edit-scopes')
async def save_edit_scope(contract_id: str, payload: EditScopeRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  await _service(request).get_contract(contract_id, organization_id=actor.organization_id)
  item = await request.app.state.container.get_service('contracts.edit-policy.repository').upsert_scope(contract_id=contract_id, organization_id=actor.organization_id, subject_type=payload.subject_type, subject_id=payload.subject_id, scope=payload.scope, granted_by=actor.id)
  return ok(item, get_trace_id())


@router.get('/templates')
async def get_contract_templates(request: Request):
  """Return the approved Phase 6 template library for contract preparation."""
  actor = await require_permission(request, 'contract.read')
  custom = await _template_service(request).list(actor.organization_id)
  return ok({'items': list_templates(), 'word_templates': custom}, get_trace_id())


@router.post('/templates/upload')
async def upload_contract_template(
  request: Request,
  file: UploadFile = File(...),
  name: str = Form(...),
  contract_type: str = Form('GENERAL'),
  description: str = Form(''),
):
  actor = await require_permission(request, 'user.manage')
  file_name = PurePath(str(file.filename or 'contract-template.docx').replace('\\', '/')).name
  file_name = file_name.replace('\x00', '').strip()[:255] or 'contract-template.docx'
  if not file_name.lower().endswith('.docx'):
    raise _coded(ValidationError, 'INVALID_TEMPLATE', 'Only .docx Word templates are supported')
  max_bytes = get_settings().document_upload_max_bytes
  content = await file.read(max_bytes + 1)
  if len(content) > max_bytes:
    raise _coded(ValidationError, 'INVALID_TEMPLATE', 'The template exceeds the configured upload limit')
  if not content:
    raise _coded(ValidationError, 'INVALID_TEMPLATE', 'The template file is empty')
  if not content.startswith(b'PK\x03\x04'):
    raise _coded(ValidationError, 'INVALID_TEMPLATE', 'The template is not a valid DOCX package')
  item = await _template_service(request).upload(organization_id=actor.organization_id, name=name, contract_type=contract_type, description=description or None, file_name=file_name, content=content, created_by=actor.id)
  return ok(item, get_trace_id())


@router.post('')
async def create_contract(payload: CreateContractRequest, request: Request):
  actor = await require_permission(request, 'contract.create')
  service = _service(request)
  create = payload.model_dump(exclude_none=True)
  if payload.structure is not None:
    normalized = normalize_structure(payload.structure)
    create['structure'] = normalized
    create['content'] = render_structure(normalized)
  contract = await service.create_contract(
    **create,
    organization_id=actor.organization_id,
    owner_id=actor.id,
  )
  return ok({'id': contract.id, 'state': contract.state}, get_trace_id())


@router.post('/{contract_id}/clone')
async def clone_contract(contract_id: str, request: Request):
  """Create a new editable draft from the source contract's current text.

  A clone is intentionally a new aggregate: workflow execution, approvals,
  review assignments, access grants, signatures, and audit history are not
  copied. Only the current contract content/structure and basic metadata are
  used as authoring material.
  """
  actor = await require_permission(request, 'contract.create')
  service = _service(request)
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  if not await service.can_read(
    contract_id,
    organization_id=actor.organization_id,
    user_id=actor.id,
    is_admin=('user.manage' in permissions or 'contract.read' in permissions),
  ):
    from backend.core.exceptions import NotFoundError
    raise NotFoundError(f'Contract not found: {contract_id}')
  source = await service.get_contract(contract_id, organization_id=actor.organization_id)
  versions = await service.list_versions(contract_id, organization_id=actor.organization_id)
  active = next((item for item in versions if item.get('is_active')), None) or (versions[-1] if versions else {})
  source_reference = source.reference_number[:48]
  reference_number = f'{source_reference}-COPY-{new_id()[:6].upper()}'[:64]
  tags = list(source.tags or [])
  if not any(tag.lower() == 'cloned' for tag in tags):
    tags.append('cloned')
  clone = await service.create_contract(
    title=f'Copy of {source.title}'[:300],
    reference_number=reference_number,
    counterparty=source.counterparty,
    organization_id=actor.organization_id,
    owner_id=actor.id,
    tags=tags,
    content=active.get('content'),
    structure=active.get('structure'),
  )
  return ok(
    {
      'id': clone.id,
      'state': clone.state,
      'reference_number': clone.reference_number,
      'source_contract_id': source.id,
    },
    get_trace_id(),
  )


@router.post('/from-template')
async def create_contract_from_template(payload: CreateFromTemplateRequest, request: Request):
  """Prepare a contract from an approved template (Phase 6 slice 1).

  The template's structured fields are validated, stored as data, and
  rendered into the initial contract version.
  """
  actor = await require_permission(request, 'contract.create')
  service = _service(request)
  contract = await service.create_from_template(
    template_key=payload.template_key,
    title=payload.title,
    reference_number=payload.reference_number,
    counterparty=payload.counterparty,
    field_values=payload.field_values,
    tags=payload.tags,
    effective_date=payload.effective_date,
    expiry_date=payload.expiry_date,
    organization_id=actor.organization_id,
    owner_id=actor.id,
  )
  return ok(
    {
      'id': contract.id,
      'state': contract.state,
      'template_key': contract.template_key,
      'template_fields': contract.template_fields,
      'effective_date': contract.effective_date.isoformat() if contract.effective_date else None,
      'expiry_date': contract.expiry_date.isoformat() if contract.expiry_date else None,
    },
    get_trace_id(),
  )


@router.get('/drafts')
async def list_contract_drafts(request: Request):
  actor = await require_permission(request, 'contract.create')
  drafts = await request.app.state.container.get_service('contracts.draft.repository').list_for_owner(actor.organization_id, actor.id)
  return ok({'items': drafts}, get_trace_id())


@router.post('/drafts')
async def save_contract_draft(payload: DraftRequest, request: Request):
  actor = await require_permission(request, 'contract.create')
  draft = await request.app.state.container.get_service('contracts.draft.repository').save(draft_id=payload.id, organization_id=actor.organization_id, owner_id=actor.id, template_key=payload.template_key, payload=payload.payload, expected_version=payload.expected_version)
  if draft is None:
    raise _coded(ConflictError, 'DRAFT_CONFLICT', 'This draft changed elsewhere. Reload it before saving.')
  return ok(draft, get_trace_id())


@router.get('/drafts/{draft_id}')
async def get_contract_draft(draft_id: str, request: Request):
  actor = await require_permission(request, 'contract.create')
  draft = await request.app.state.container.get_service('contracts.draft.repository').get(draft_id, actor.organization_id, actor.id)
  if draft is None:
    raise NotFoundError('Draft not found')
  return ok(draft, get_trace_id())


@router.get('')
async def list_contracts(request: Request, limit: int = 100, offset: int = 0):
  actor = await require_permission(request, 'contract.read')
  service = _service(request)
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  is_admin = 'user.manage' in permissions
  limit = max(1, min(limit, 200))
  offset = max(0, offset)
  items = await service.list_contracts(organization_id=actor.organization_id, user_id=actor.id, is_admin=is_admin, limit=limit, offset=offset)
  total = await service.count_contracts(organization_id=actor.organization_id, user_id=actor.id, is_admin=is_admin)
  return ok(
    {
      'items': [{'id': c.id, 'title': c.title, 'state': c.state, 'reference_number': c.reference_number, 'counterparty': c.counterparty, 'tags': c.tags, 'owner_id': c.owner_id, 'effective_date': c.effective_date.isoformat() if c.effective_date else None, 'expiry_date': c.expiry_date.isoformat() if c.expiry_date else None, 'folder': ('SENT' if c.owner_id == actor.id else ('RETURNED' if c.state == 'REJECTED' else ('WAITING_FOR_ME' if c.state in {'SUBMITTED', 'UNDER_REVIEW'} else 'RECEIVED')))} for c in items],
      'total': total,
      'limit': limit,
      'offset': offset,
    },
    get_trace_id(),
  )


@router.get('/review-queue')
async def review_queue(request: Request, role: str | None = None):
  """Open review assignments across the organization (role landing pages)."""
  actor = await require_permission(request, 'contract.review')
  items = await _review_service(request).review_queue(actor.organization_id, role)
  return ok({'items': items}, get_trace_id())


@router.get('/requests')
async def list_contract_requests(request: Request, status: str | None = None, mine: bool = False, limit: int = 100, offset: int = 0):
  """List intake requests: full org triage queue for managers, own requests for requesters."""
  actor = await require_permission(request, 'contract_request.read')
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  can_triage = 'contract_request.triage' in permissions or 'user.manage' in permissions
  items, total = await _request_service(request).list(
    organization_id=actor.organization_id,
    actor_id=actor.id,
    can_triage=can_triage,
    mine_only=mine,
    status=status,
    limit=limit,
    offset=offset,
  )
  return ok({'items': items, 'total': total, 'can_triage': can_triage}, get_trace_id())


@router.post('/requests')
async def create_contract_request(
  request: Request,
  title: str = Form(...),
  counterparty: str = Form(...),
  department: str = Form(''),
  contract_type: str = Form('GENERAL'),
  estimated_value: str = Form(''),
  currency: str = Form('IRR'),
  desired_effective_date: str = Form(''),
  desired_expiry_date: str = Form(''),
  urgency: str = Form('NORMAL'),
  justification: str = Form(''),
  file: UploadFile | None = File(default=None),
):
  """Submit a self-service contract intake request with optional Word/PDF attachment."""
  actor = await require_permission(request, 'contract_request.create')
  parsed_value: Decimal | None = None
  if estimated_value.strip():
    try:
      parsed_value = Decimal(estimated_value.strip())
    except InvalidOperation as exc:
      from backend.core.exceptions import ValidationError
      raise ValidationError('Estimated value must be a valid number') from exc
  eff_date: date | None = None
  exp_date: date | None = None
  if desired_effective_date.strip():
    try:
      eff_date = date.fromisoformat(desired_effective_date.strip())
    except ValueError as exc:
      from backend.core.exceptions import ValidationError
      raise ValidationError('Desired effective date must be YYYY-MM-DD') from exc
  if desired_expiry_date.strip():
    try:
      exp_date = date.fromisoformat(desired_expiry_date.strip())
    except ValueError as exc:
      from backend.core.exceptions import ValidationError
      raise ValidationError('Desired expiry date must be YYYY-MM-DD') from exc
  file_bytes: bytes | None = None
  file_name: str | None = None
  max_bytes = get_settings().document_upload_max_bytes
  if file is not None and file.filename:
    file_name = file.filename
    file_bytes = await file.read(max_bytes + 1)
  item = await _request_service(request).create(
    organization_id=actor.organization_id,
    requester_id=actor.id,
    title=title,
    counterparty=counterparty,
    department=department or None,
    contract_type=contract_type,
    estimated_value=parsed_value,
    currency=currency,
    desired_effective_date=eff_date,
    desired_expiry_date=exp_date,
    urgency=urgency,
    justification=justification or None,
    file_name=file_name,
    file_content=file_bytes,
    max_upload_bytes=max_bytes,
  )
  return ok(item, get_trace_id())


@router.get('/requests/{request_id}')
async def get_contract_request(request_id: str, request: Request):
  actor = await require_permission(request, 'contract_request.read')
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  can_triage = 'contract_request.triage' in permissions or 'user.manage' in permissions
  item = await _request_service(request).get(
    request_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    can_triage=can_triage,
  )
  return ok(item, get_trace_id())


@router.get('/requests/{request_id}/attachment')
async def download_contract_request_attachment(request_id: str, request: Request):
  actor = await require_permission(request, 'contract_request.read')
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  can_triage = 'contract_request.triage' in permissions or 'user.manage' in permissions
  payload, file_name, content_type = await _request_service(request).download_attachment(
    request_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    can_triage=can_triage,
  )
  return Response(
    content=payload,
    media_type=content_type,
    headers={
      'Content-Disposition': f"attachment; filename*=UTF-8''{quote(file_name)}",
      'X-Content-Type-Options': 'nosniff',
    },
  )


@router.post('/requests/{request_id}/triage')
async def triage_contract_request(request_id: str, payload: TriageContractRequestBody, request: Request):
  actor = await require_permission(request, 'contract_request.triage')
  item = await _request_service(request).triage(
    request_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    status=payload.status,
    triage_notes=payload.triage_notes,
    assigned_manager_id=payload.assigned_manager_id,
  )
  return ok(item, get_trace_id())


@router.post('/requests/{request_id}/convert')
async def convert_contract_request(request_id: str, payload: ConvertContractRequestBody, request: Request):
  actor = await require_permission(request, 'contract_request.triage')
  await require_permission(request, 'contract.create')
  result = await _request_service(request).convert_to_contract(
    request_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    reference_number=payload.reference_number,
    triage_notes=payload.triage_notes,
  )
  return ok(result, get_trace_id())


@router.get('/guarantees')
async def list_org_guarantees(request: Request):
  """List all guarantees scoped to the caller's organization in one query."""
  actor = await require_permission(request, 'contract.read')
  items = await _guarantee_service(request).list_for_organization(actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.post('/guarantees/{guarantee_id}/transition')
async def transition_guarantee(guarantee_id: str, payload: GuaranteeTransitionBody, request: Request):
  """Advance a guarantee lifecycle state (EXTENDED / RELEASED / CLAIMED / EXPIRED)."""
  actor = await require_permission(request, 'contract.update')
  updated = await _guarantee_service(request).transition(
    guarantee_id,
    organization_id=actor.organization_id,
    new_state=payload.new_state,
    new_expires_on=payload.new_expires_on,
  )
  return ok(updated, get_trace_id())


@router.get('/clauses')
async def list_clauses(request: Request):
  """List organization Clause Library items."""
  actor = await require_permission(request, 'contract.read')
  items = await request.app.state.container.get_service('contracts.clause.repository').list(actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.post('/clauses')
async def create_clause(payload: ClauseCreateBody, request: Request):
  """Create a Clause Library entry (Admin or Legal only)."""
  actor = await require_permission(request, 'contract.read')
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  users_service = request.app.state.container.get_service('identity.users.service')
  user = await users_service._target(actor.id, actor.organization_id)
  roles = set(user.roles or [])
  if 'user.manage' not in permissions and 'LEGAL' not in roles and 'ADMIN' not in roles:
    from backend.core.exceptions import ForbiddenError
    raise ForbiddenError('Only Legal or Admin users may manage the Clause Library')
  item = await request.app.state.container.get_service('contracts.clause.repository').create(
    organization_id=actor.organization_id,
    title=payload.title.strip(),
    category=payload.category,
    body=payload.body.strip(),
    is_mandatory=payload.is_mandatory,
    is_locked=payload.is_locked,
    created_by=actor.id,
  )
  return ok(item, get_trace_id())


@router.delete('/clauses/{clause_id}')
async def delete_clause(clause_id: str, request: Request):
  """Delete a Clause Library entry (Admin or Legal only)."""
  actor = await require_permission(request, 'contract.read')
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  users_service = request.app.state.container.get_service('identity.users.service')
  user = await users_service._target(actor.id, actor.organization_id)
  roles = set(user.roles or [])
  if 'user.manage' not in permissions and 'LEGAL' not in roles and 'ADMIN' not in roles:
    from backend.core.exceptions import ForbiddenError
    raise ForbiddenError('Only Legal or Admin users may manage the Clause Library')
  deleted = await request.app.state.container.get_service('contracts.clause.repository').delete(
    clause_id, actor.organization_id
  )
  if not deleted:
    raise NotFoundError(f'Clause not found: {clause_id}')
  return ok({'deleted': True, 'id': clause_id}, get_trace_id())


@router.get('/{contract_id}')
async def get_contract(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  service = _service(request)
  permissions = await request.app.state.container.get_service('identity.authz').permissions_for(actor.id)
  # ``contract.read`` is the organization-level read permission.  Item-level
  # grants further restrict users who do not hold that permission; applying
  # the grant filter to every authenticated reader would make the permission
  # itself ineffective and break normal same-tenant read access.
  if not await service.can_read(
    contract_id,
    organization_id=actor.organization_id,
    user_id=actor.id,
    is_admin=('user.manage' in permissions or 'contract.read' in permissions),
  ):
    from backend.core.exceptions import NotFoundError
    raise NotFoundError(f'Contract not found: {contract_id}')
  contract = await service.get_contract(contract_id, organization_id=actor.organization_id)
  return ok(
    {
      'id': contract.id,
      'title': contract.title,
      'reference_number': contract.reference_number,
      'counterparty': contract.counterparty,
      'state': contract.state,
      'organization_id': contract.organization_id,
      'owner_id': contract.owner_id,
      'current_version_id': contract.current_version_id,
      'tags': contract.tags,
      'template_key': contract.template_key,
      'template_fields': contract.template_fields,
      'effective_date': contract.effective_date.isoformat() if contract.effective_date else None,
      'expiry_date': contract.expiry_date.isoformat() if contract.expiry_date else None,
    },
    get_trace_id(),
  )


@router.get('/{contract_id}/workflow')
async def get_contract_workflow(contract_id: str, request: Request):
  """Return the active (or most recent) workflow instance for a contract."""
  from backend.modules.workflow.interfaces.routes import _serialize as serialize_workflow

  actor = await require_permission(request, 'contract.read')
  workflow_service = request.app.state.container.get_service('workflow.service')
  workflow = await workflow_service.latest_for_contract(contract_id, organization_id=actor.organization_id)
  return ok({'workflow': serialize_workflow(workflow) if workflow is not None else None}, get_trace_id())


@router.get('/{contract_id}/review-assignments')
async def list_review_assignments(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  items = await _review_service(request).list_assignments(contract_id, actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.get('/{contract_id}/access')
async def list_contract_access(contract_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  contract = await _service(request).get_contract(contract_id, organization_id=actor.organization_id)
  items = await request.app.state.container.get_service('contracts.access.repository').list(contract.id, actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.put('/{contract_id}/access')
async def grant_contract_access(contract_id: str, payload: ContractAccessRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  contract = await _service(request).get_contract(contract_id, organization_id=actor.organization_id)
  item = await request.app.state.container.get_service('contracts.access.repository').upsert(contract_id=contract.id, organization_id=actor.organization_id, user_id=payload.user_id, access_level=payload.access_level, granted_by=actor.id, reason=payload.reason, expires_at=payload.expires_at)
  if item is None:
    raise NotFoundError('Contract or target user not found in this organization')
  await request.app.state.container.get_service('event_bus').publish(Event('contract.access_granted', 'contracts', {'contract_id': contract.id, 'user_id': payload.user_id, 'access_level': payload.access_level, 'reason': payload.reason}, {'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': actor.id, 'organization_id': actor.organization_id}))
  return ok(item, get_trace_id())


@router.delete('/{contract_id}/access/{grant_id}')
async def revoke_contract_access(contract_id: str, grant_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  await _service(request).get_contract(contract_id, organization_id=actor.organization_id)
  revoked = await request.app.state.container.get_service('contracts.access.repository').revoke(contract_id=contract_id, organization_id=actor.organization_id, grant_id=grant_id)
  if not revoked:
    raise NotFoundError('Active access grant not found')
  await request.app.state.container.get_service('event_bus').publish(Event('contract.access_revoked', 'contracts', {'contract_id': contract_id, 'grant_id': grant_id}, {'entity_type': 'contract', 'entity_id': contract_id, 'actor_id': actor.id, 'organization_id': actor.organization_id}))
  return ok({'contract_id': contract_id, 'grant_id': grant_id, 'revoked': True}, get_trace_id())


@router.post('/{contract_id}/renewal')
async def create_contract_renewal(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.create')
  renewal = await _service(request).create_renewal(contract_id, organization_id=actor.organization_id, owner_id=actor.id)
  return ok({'id': renewal.id, 'state': renewal.state, 'source_contract_id': contract_id, 'tags': renewal.tags}, get_trace_id())


@router.post('/{contract_id}/amendment')
async def create_contract_amendment(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.create')
  amendment = await _service(request).create_amendment(contract_id, organization_id=actor.organization_id, owner_id=actor.id)
  return ok({'id': amendment.id, 'reference_number': amendment.reference_number, 'state': amendment.state, 'parent_contract_id': contract_id, 'tags': amendment.tags}, get_trace_id())


@router.post('/{contract_id}/signature-package')
async def prepare_signature_package(contract_id: str, payload: SignaturePackageRequest, request: Request):
  """Prepare an auditable handoff to an e-signature provider."""
  actor = await require_permission(request, 'contract.update')
  if not any(item.recipient_type == 'SIGNER' for item in payload.signers):
    raise _coded(ValidationError, 'SIGNER_REQUIRED', 'At least one Signer is required to prepare a signature packet')
  service = _service(request)
  contract = await service.get_contract(contract_id, organization_id=actor.organization_id)
  package = await service.prepare_signature_package(contract_id, organization_id=actor.organization_id, actor_id=actor.id, signers=[item.model_dump() for item in sorted(payload.signers, key=lambda item: item.order)])
  package['document_exports'] = {'pdf': f'/api/v1/contracts/{contract.id}/export?format=pdf', 'docx': f'/api/v1/contracts/{contract.id}/export?format=docx'}
  return ok(package, get_trace_id())


@router.get('/{contract_id}/signature-package')
async def get_signature_package(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  service = _service(request)
  package = await service.get_signature_package(contract_id, organization_id=actor.organization_id)
  if package is None:
    raise NotFoundError('No signature package exists for this contract')
  package['document_exports'] = {'pdf': f'/api/v1/contracts/{contract_id}/export?format=pdf', 'docx': f'/api/v1/contracts/{contract_id}/export?format=docx'}
  return ok(package, get_trace_id())


@router.post('/{contract_id}/signature-package/send')
async def send_signature_package(contract_id: str, request: Request):
  """Create and distribute the prepared PDF through the configured signer."""
  actor = await require_permission(request, 'contract.update')
  settings = get_settings()
  if not settings.documenso_enabled:
    raise _coded(ConflictError, 'SIGNING_PROVIDER_DISABLED', 'Documenso signing is not enabled')
  service = _service(request)
  contract = await service.get_contract(contract_id, organization_id=actor.organization_id)
  package = await service.get_signature_package(contract_id, organization_id=actor.organization_id)
  if not package:
    raise _coded(ValidationError, 'SIGNATURE_PACKAGE_REQUIRED', 'Prepare the signature packet before sending it')
  versions = await service.list_versions(contract_id, organization_id=actor.organization_id)
  version = next((item for item in versions if item.get('is_active')), versions[-1] if versions else {})
  template_bytes = await _template_service(request).active_bytes(actor.organization_id)
  content = await asyncio.to_thread(build_pdf, title=contract.title, reference=contract.reference_number, counterparty=contract.counterparty, version=version, template_bytes=template_bytes)
  try:
    from pypdf import PdfReader
    page_count = len(PdfReader(BytesIO(content)).pages)
  except (OSError, TypeError, ValueError):
    page_count = 1
  try:
    result = await DocumensoClient(base_url=settings.documenso_base_url, api_token=settings.documenso_api_token).create_and_distribute(title=contract.title, pdf_bytes=content, recipients=package['signers'], page_count=page_count)
  except DocumensoNotConfigured:
    raise _coded(ExternalServiceError, 'SIGNING_PROVIDER_NOT_CONFIGURED', 'Signing provider is not configured')
  except DocumensoDeliveryError as exc:
    logger.warning('Signing provider delivery failed: type=%s', type(exc).__name__)
    raise _coded(ExternalServiceError, 'SIGNING_PROVIDER_UNAVAILABLE', 'Signing provider is temporarily unavailable')
  updated = await service.update_signature_callback(contract_id, organization_id=actor.organization_id, actor_id=actor.id, status='SENT', provider='documenso', provider_envelope_id=result['envelope_id'])
  return ok(updated, get_trace_id())


@router.patch('/{contract_id}/signature-package')
async def update_signature_package(contract_id: str, payload: SignatureStatusRequest, request: Request):
  actor = await require_permission(request, 'contract.update')
  package = await _service(request).update_signature_status(contract_id, organization_id=actor.organization_id, actor_id=actor.id, status=payload.status)
  return ok(package, get_trace_id())


@router.post('/{contract_id}/signature/wet-ink')
async def upload_wet_ink_signature(
  contract_id: str,
  request: Request,
  file: UploadFile = File(...),
  notes: str = Form(''),
):
  """Upload a wet-ink signed PDF and execute/activate an approved contract."""
  actor = await require_permission(request, 'contract.update')
  await require_permission(request, 'contract.transition')
  file_name = PurePath(str(file.filename or 'signed-contract.pdf').replace('\\', '/')).name
  file_name = file_name.replace('\x00', '').strip()[:255] or 'signed-contract.pdf'
  if not file_name.lower().endswith('.pdf'):
    from backend.core.exceptions import ValidationError
    raise ValidationError('Wet-ink signed file must be a .pdf document')
  max_bytes = get_settings().document_upload_max_bytes
  content = await file.read(max_bytes + 1)
  if not content or len(content) > max_bytes or not content.startswith(b'%PDF'):
    from backend.core.exceptions import ValidationError
    raise ValidationError('Uploaded file is empty, exceeds the upload limit, or is not a valid PDF')
  doc_service = request.app.state.container.get_service('documents.service')
  doc = await doc_service.upload(
    contract_id=contract_id,
    file_name=file_name,
    content=content,
    organization_id=actor.organization_id,
    created_by=actor.id,
    doc_type='signed_contract',
  )
  result = await _service(request).record_wet_ink_signature(
    contract_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    signed_document_id=doc['id'],
    file_name=file_name,
    notes=notes.strip() or None,
  )
  return ok(result, get_trace_id())


@router.post('/signature-package/callback')
async def signature_provider_callback(payload: SignatureCallbackRequest, request: Request):
  """Accept an authenticated provider callback and update the contract package."""
  settings = get_settings()
  body = await request.body()
  provided = request.headers.get('X-Documenso-Signature') or request.headers.get('X-ECLMS-Signature', '')
  if not settings.documenso_webhook_secret:
    raise ExternalServiceError('Signature webhook authentication is not configured')
  if not _valid_signature(body, provided, settings.documenso_webhook_secret):
    raise UnauthorizedError('Signature webhook authentication failed')
  service = _service(request)
  package = await service.update_external_signature_callback(payload.contract_id, actor_id='signature-provider:webhook', status=payload.status, provider=payload.provider, provider_envelope_id=payload.provider_envelope_id)
  return ok(package, get_trace_id())


@router.post('/review-assignments/{assignment_id}/claim')
async def claim_review_assignment(assignment_id: str, request: Request):
  actor = await require_permission(request, 'contract.review')
  await _review_service(request).assign(assignment_id, actor.id, actor.organization_id)
  return ok({'assignment_id': assignment_id, 'assignee_id': actor.id}, get_trace_id())


@router.post('/review-assignments/{assignment_id}/delegate')
async def delegate_review_assignment(assignment_id: str, payload: AssignmentRequest, request: Request):
  actor = await require_permission(request, 'contract.review')
  if not payload.assignee_id:
    raise ValidationError('An assignee is required')
  await _review_service(request).assign(assignment_id, payload.assignee_id, actor.organization_id)
  return ok({'assignment_id': assignment_id, 'assignee_id': payload.assignee_id}, get_trace_id())


@router.post('/{contract_id}/review-assignments')
async def send_for_review(contract_id: str, payload: SendForReviewRequest, request: Request):
  """Send the current official version for independent legal/finance review.

  Creates parallel assignments with SLA deadlines from the contract's
  template (or default SLAs) and moves the contract onto the review track.
  """
  actor = await require_permission(request, 'contract.update')
  items = await _review_service(request).send_for_review(
    contract_id=contract_id,
    organization_id=actor.organization_id,
    actor_id=actor.id,
    assignees=payload.assignees,
  )
  return ok({'items': items}, get_trace_id())


@router.get('/{contract_id}/feedback')
async def list_feedback(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  items = await _review_service(request).list_feedback(contract_id, actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.get('/guarantees/warnings')
async def guarantee_warnings(request: Request, days: int = 30):
  actor = await require_permission(request, 'contract.read')
  items = await _guarantee_service(request).warnings(actor.organization_id, max(1, min(days, 365)))
  return ok({'items': items}, get_trace_id())


@router.get('/{contract_id}/guarantees')
async def list_guarantees(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  items = await _guarantee_service(request).list(contract_id, actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.post('/{contract_id}/guarantees')
async def create_guarantee(contract_id: str, payload: GuaranteeRequest, request: Request):
  actor = await require_permission(request, 'contract.update')
  item = await _guarantee_service(request).create(contract_id=contract_id, organization_id=actor.organization_id, **payload.model_dump())
  return ok({'id': item.id, 'state': item.state}, get_trace_id())


@router.post('/{contract_id}/feedback')
async def add_feedback(contract_id: str, payload: FeedbackRequest, request: Request):
  actor = await require_permission(request, 'contract.review')
  item = await _review_service(request).add_feedback(
    contract_id=contract_id, reviewer_id=actor.id, organization_id=actor.organization_id,
    **payload.model_dump(),
  )
  return ok({'id': item.id, 'status': item.status}, get_trace_id())


@router.post('/feedback/{feedback_id}/decision')
async def decide_feedback(feedback_id: str, payload: FeedbackDecisionRequest, request: Request):
  actor = await require_permission(request, 'contract.update')
  await _review_service(request).decide(feedback_id, payload.status, actor.organization_id)
  return ok({'id': feedback_id, 'status': payload.status}, get_trace_id())


@router.post('/{contract_id}/feedback/{feedback_id}/merge')
async def merge_feedback(contract_id: str, feedback_id: str, payload: FeedbackMergeRequest, request: Request):
  actor = await require_permission(request, 'contract.update')
  contract = await _review_service(request).merge(
    contract_id=contract_id,
    feedback_id=feedback_id,
    new_content=payload.new_content,
    organization_id=actor.organization_id,
  )
  return ok({'id': contract.id, 'state': contract.state, 'version_id': contract.current_version_id}, get_trace_id())


@router.patch('/{contract_id}')
async def update_contract(contract_id: str, payload: UpdateContractRequest, request: Request):
  actor = await require_permission(request, 'contract.update')
  edit_policy = await request.app.state.container.get_service('contracts.edit-policy.repository').effective_policy(contract_id=contract_id, organization_id=actor.organization_id, user_id=actor.id)
  if not edit_policy.get('can_edit'):
    from backend.core.exceptions import ForbiddenError
    raise ForbiddenError('This role has no edit permission for this contract')
  service = _service(request)
  update = payload.model_dump(exclude_none=True)
  if payload.structure is not None:
    normalized = normalize_structure(payload.structure)
    _, _, _ = numbered_structure(normalized)
    update['structure'] = normalized
    update['content'] = render_structure(normalized)
    versions = await service.list_versions(contract_id, organization_id=actor.organization_id)
    active = next((item for item in versions if item.get('is_active')), versions[-1] if versions else {})
    policy_repository = request.app.state.container.get_service('contracts.edit-policy.repository')
    changed_ids = policy_repository.changed_node_ids(active.get('structure') or [], normalized)
    def node_ids(nodes):
      result = set()
      for index, node in enumerate(nodes or []):
        node_id = str(node.get('id') or f'root:{index}')
        result.add(node_id)
        result.update(node_ids(node.get('children') or []))
      return result
    removed_ids = node_ids(active.get('structure') or []) - node_ids(normalized)
    permitted_ids = {str(item) for item in (edit_policy.get('article_ids') or [])}
    if not edit_policy.get('can_publish') and (removed_ids - permitted_ids or not policy_repository.allows_structure(edit_policy, normalized, changed_ids, before=active.get('structure') or [])):
      from backend.core.exceptions import ForbiddenError
      raise ForbiddenError('This role may edit only explicitly classified and governed articles')
  contract = await service.update_contract(
    contract_id,
    **update,
    organization_id=actor.organization_id,
  )
  return ok({'id': contract.id, 'state': contract.state}, get_trace_id())


@router.get('/{contract_id}/versions')
async def list_versions(contract_id: str, request: Request):
  actor = await require_permission(request, 'contract.read')
  service = _service(request)
  versions = await service.list_versions(contract_id, organization_id=actor.organization_id)
  return ok({'items': versions}, get_trace_id())


@router.get('/{contract_id}/export')
async def export_contract(contract_id: str, request: Request, format: str = 'docx', preview: bool = False):
  actor = await require_permission(request, 'contract.read')
  service = _service(request)
  contract = await service.get_contract(contract_id, organization_id=actor.organization_id)
  versions = await service.list_versions(contract_id, organization_id=actor.organization_id)
  version = next((item for item in versions if item.get('is_active')), versions[-1] if versions else {})
  if format not in {'docx', 'pdf'}:
    raise _coded(ValidationError, 'INVALID_FORMAT', 'Export format must be docx or pdf')
  template_bytes = await _template_service(request).active_bytes(actor.organization_id)
  if template_bytes is None:
    from pathlib import Path
    fallback = Path('templates/organization-default.docx')
    if fallback.exists():
      template_bytes = await asyncio.to_thread(fallback.read_bytes)
  if format == 'docx':
    content = await asyncio.to_thread(
      build_docx,
      title=contract.title,
      reference=contract.reference_number,
      counterparty=contract.counterparty,
      version=version,
      template_bytes=template_bytes,
    )
    media_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    filename = f'{contract.reference_number}.docx'
  else:
    content = await asyncio.to_thread(
      build_pdf,
      title=contract.title,
      reference=contract.reference_number,
      counterparty=contract.counterparty,
      version=version,
      template_bytes=template_bytes,
    )
    media_type = 'application/pdf'
    filename = f'{contract.reference_number}.pdf'
  safe_filename = quote(
    str(filename).replace('\\', '_').replace('/', '_').replace('\r', '').replace('\n', ''),
    safe='.-_()',
  )
  disposition = 'inline' if preview and format == 'pdf' else 'attachment'
  return Response(
    content=content,
    media_type=media_type,
    headers={'Content-Disposition': f'{disposition}; filename="{safe_filename}"'},
  )


@router.post('/{contract_id}/transition')
async def transition(contract_id: str, payload: TransitionRequest, request: Request):
  actor = await require_permission(request, 'contract.transition')
  service = _service(request)
  contract = await service.transition(contract_id, payload.new_state, organization_id=actor.organization_id, actor_id=actor.id)
  return ok({'id': contract.id, 'state': contract.state}, get_trace_id())


@router.get('/{contract_id}/abac-demo')
async def read_contract_abac(contract_id: str, request: Request):
  """Demo route guarding access with an ABAC policy (require_abac).

  Unlike the ordinary ``GET /contracts/{id}`` (RBAC + org scope only), this
  route evaluates the ABAC engine against the loaded contract as the
  resource.  The registered demo policy allows the read action only for the
  contract's owner, so a collaborator holding ``contract.read`` is denied
  unless they own the contract.
  """
  actor = await require_permission(request, 'contract.read')
  if get_settings().environment in {'production', 'staging'}:
    raise NotFoundError('Route not available in this environment')
  service = _service(request)
  contract = await service.get_contract(contract_id, organization_id=actor.organization_id)
  await require_abac(request, resource=contract, action='contract:read')
  result = {
    'id': contract.id,
    'title': contract.title,
    'state': contract.state,
    'owner_id': contract.owner_id,
  }
  return ok({'contract': result, 'access': 'granted_by_abac'}, get_trace_id())
