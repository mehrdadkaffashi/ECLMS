"""Data Import API routes.

    POST /api/v1/import/contracts   (data.import) — CSV: title, reference_number, counterparty, content
    POST /api/v1/import/obligations (data.import) — CSV: contract_reference, description, due_date
    POST /api/v1/import/commitments (data.import) — CSV: contract_reference, description, amount, currency

Each endpoint accepts raw CSV text as the request body and returns a
summary report (total / created / failed + per-row details).
"""

from __future__ import annotations

from fastapi import APIRouter, Request

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_permission
from backend.config import get_settings
from backend.core.exceptions import ValidationError


def _bad_request(code: str, message: str, status: int = 400) -> ValidationError:
  exc = ValidationError(message)
  exc.code = code
  exc.http_status = status
  return exc

router = APIRouter(tags=['import'])


def _service(request: Request):
  return request.app.state.container.get_service('import.service')


async def _import_csv(request: Request, kind: str) -> dict:
  actor = await require_permission(request, 'data.import')
  maximum = get_settings().import_max_bytes
  content_length = request.headers.get('content-length')
  if content_length is not None:
    try:
      declared_length = int(content_length)
      if declared_length < 0:
        raise _bad_request('BAD_REQUEST', 'Invalid Content-Length header')
      if declared_length > maximum:
        raise _bad_request('PAYLOAD_TOO_LARGE', 'CSV payload exceeds the configured import limit', 413)
    except ValueError:
      raise _bad_request('BAD_REQUEST', 'Invalid Content-Length header') from None
  body = await request.body()
  if len(body) > maximum:
    raise _bad_request('PAYLOAD_TOO_LARGE', 'CSV payload exceeds the configured import limit', 413)
  csv_text = body.decode('utf-8', errors='replace')
  if not csv_text.strip():
    raise _bad_request('BAD_REQUEST', 'Empty CSV body')
  service = _service(request)
  if kind == 'contract':
    return ok(
      await service.import_contracts(
        csv_text=csv_text,
        organization_id=actor.organization_id,
        actor_id=actor.id,
        max_rows=get_settings().import_max_rows,
      ),
      get_trace_id(),
    )
  if kind == 'obligation':
    return ok(
      await service.import_obligations(
        csv_text=csv_text,
        organization_id=actor.organization_id,
        actor_id=actor.id,
        max_rows=get_settings().import_max_rows,
      ),
      get_trace_id(),
    )
  if kind == 'commitment':
    return ok(
      await service.import_commitments(
        csv_text=csv_text,
        organization_id=actor.organization_id,
        actor_id=actor.id,
        max_rows=get_settings().import_max_rows,
      ),
      get_trace_id(),
    )
  raise _bad_request('BAD_REQUEST', f'Unknown import kind: {kind}')


@router.post('/contracts')
async def import_contracts(request: Request):
  return await _import_csv(request, 'contract')


@router.post('/obligations')
async def import_obligations(request: Request):
  return await _import_csv(request, 'obligation')


@router.post('/commitments')
async def import_commitments(request: Request):
  return await _import_csv(request, 'commitment')
