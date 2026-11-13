"""Document API routes.

    POST   /api/v1/documents/upload                    (document.upload)
    GET    /api/v1/documents/contract/{contract_id}    (document.read)

Controllers only validate and delegate to the application layer.
Authorization is enforced by the shared RBAC guards.
"""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_permission
from backend.config.settings import get_settings
from backend.core.exceptions import ValidationError
from backend.modules.documents.application.document_service import DocumentService

router = APIRouter(tags=['documents'])

class UploadPolicyRequest(BaseModel):
  max_mb: int = Field(ge=1, le=100)


def _service(request: Request) -> DocumentService:
  return request.app.state.container.get_service('documents.service')


def _policy_path() -> Path:
  return Path(get_settings().storage_root) / '.upload-policies.json'


def _read_policies() -> dict[str, int]:
  try:
    return json.loads(_policy_path().read_text(encoding='utf-8'))
  except (FileNotFoundError, json.JSONDecodeError, OSError):
    return {}


def _write_policies(policies: dict[str, int]) -> None:
  path = _policy_path()
  path.parent.mkdir(parents=True, exist_ok=True)
  temporary = path.with_suffix('.tmp')
  temporary.write_text(json.dumps(policies, sort_keys=True), encoding='utf-8')
  temporary.replace(path)


def _effective_max_mb(organization_id: str, settings) -> int:
  """Resolve an org limit without exceeding the deployment-wide ceiling."""
  global_max = max(1, settings.document_upload_max_bytes // (1024 * 1024))
  configured = _read_policies().get(organization_id, global_max)
  return max(1, min(int(configured), global_max))


def _content_matches_type(content_type: str, content: bytes) -> bool:
  """Reject obvious MIME spoofing before binary content reaches storage."""
  signatures = {
    'application/pdf': (b'%PDF-',),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b'PK\x03\x04',),
    'image/png': (b'\x89PNG\r\n\x1a\n',),
    'image/jpeg': (b'\xff\xd8\xff',),
  }
  expected = signatures.get(content_type)
  return expected is None or any(content.startswith(signature) for signature in expected)

@router.get('/upload-policy')
async def upload_policy(request: Request):
  actor = await require_permission(request, 'document.upload')
  settings = get_settings()
  maximum = _effective_max_mb(actor.organization_id, settings)
  return ok({'max_mb': maximum, 'allowed_types': settings.document_upload_allowed_types.split(',')}, get_trace_id())

@router.patch('/upload-policy')
async def update_upload_policy(payload: UploadPolicyRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  settings = get_settings()
  global_max = max(1, settings.document_upload_max_bytes // (1024 * 1024))
  if payload.max_mb > global_max:
    raise ValidationError(f'Upload policy cannot exceed the deployment limit of {global_max} MB')
  policies = _read_policies()
  policies[actor.organization_id] = payload.max_mb
  _write_policies(policies)
  return ok({'max_mb': payload.max_mb, 'allowed_types': settings.document_upload_allowed_types.split(',')}, get_trace_id())


@router.post('/upload')
async def upload_document(
  request: Request,
  contract_id: str = Form(...),
  file: UploadFile = File(...),
  doc_type: str = Form('attachment'),
):
  actor = await require_permission(request, 'document.upload')
  settings = get_settings()
  allowed_types = {item.strip().lower() for item in settings.document_upload_allowed_types.split(',') if item.strip()}
  content_type = (file.content_type or 'application/octet-stream').lower()
  if content_type not in allowed_types:
    raise ValidationError(f'Unsupported document type: {content_type}')
  max_bytes = _effective_max_mb(actor.organization_id, settings) * 1024 * 1024
  chunks: list[bytes] = []
  total = 0
  while True:
    chunk = await file.read(min(1024 * 1024, max_bytes - total + 1))
    if not chunk:
      break
    total += len(chunk)
    if total > max_bytes:
      raise ValidationError(f'Document exceeds the {max_bytes // (1024 * 1024)} MB upload limit')
    chunks.append(chunk)
  content = b''.join(chunks)
  if not _content_matches_type(content_type, content):
    raise ValidationError(f'Document content does not match declared type: {content_type}')
  result = await _service(request).upload(
    contract_id=contract_id,
    file_name=file.filename or 'unnamed',
    content=content,
    doc_type=doc_type,
    organization_id=actor.organization_id,
    created_by=actor.id,
  )
  return ok(result, get_trace_id())


@router.get('/contract/{contract_id}')
async def list_documents(contract_id: str, request: Request):
  actor = await require_permission(request, 'document.read')
  items = await _service(request).list_for_contract(contract_id, organization_id=actor.organization_id)
  return ok({'items': items}, get_trace_id())


@router.get('/{document_id}/download')
async def download_document(document_id: str, request: Request):
  actor = await require_permission(request, 'document.read')
  content, file_name = await _service(request).get_content(
    document_id, organization_id=actor.organization_id
  )
  disposition = f'attachment; filename="{quote(file_name)}"'
  return Response(
    content=content,
    media_type='application/octet-stream',
    headers={'Content-Disposition': disposition},
  )
