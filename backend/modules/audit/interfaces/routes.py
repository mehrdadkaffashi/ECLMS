"""Audit module API routes (Constitution Article VIII)."""

from __future__ import annotations

import csv
from io import StringIO

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from backend.api.security import require_permission

router = APIRouter(tags=['Audit'])

CSV_COLUMNS = ('id', 'event_type', 'source_module', 'actor_id', 'entity_type', 'entity_id', 'created_at')


def _safe_csv_cell(value):
  if isinstance(value, str) and value[:1] in {'=', '+', '-', '@'}:
    return "'" + value
  return value


@router.get('')
async def list_audit_events(
  request: Request,
  limit: int = 50,
  offset: int = 0,
):
  actor = await require_permission(request, 'user.manage')
  store = request.app.state.container.get_service('audit.store')
  events = await store.list_all(actor.organization_id, limit=max(1, min(limit, 200)), offset=max(0, offset))
  return {
    'success': True,
    'data': {
      'items': events,
      'limit': max(1, min(limit, 200)),
      'offset': max(0, offset),
    },
    'error': None,
  }


@router.get('/export.csv')
async def export_audit_csv(
  request: Request,
  limit: int = Query(default=500, ge=1, le=5000),
  offset: int = Query(default=0, ge=0),
):
  """Return one bounded page of the caller's own audit events as a CSV."""
  actor = await require_permission(request, 'user.manage')
  store = request.app.state.container.get_service('audit.store')
  events = await store.list_all(actor.organization_id, limit=limit, offset=offset)
  buffer = StringIO()
  writer = csv.DictWriter(buffer, fieldnames=CSV_COLUMNS, extrasaction='ignore')
  writer.writeheader()
  for event in events:
    writer.writerow({column: _safe_csv_cell(event.get(column, '')) for column in CSV_COLUMNS})
  return Response(
    content=buffer.getvalue(),
    media_type='text/csv',
    headers={
      'Content-Disposition': 'attachment; filename="audit_export.csv"',
      'X-ECLMS-Export-Limit': str(limit),
      'X-ECLMS-Export-Offset': str(offset),
    },
  )


@router.get('/integrity')
async def verify_audit_integrity(request: Request):
  """Verify tenant audit hashes without returning sensitive event payloads."""
  actor = await require_permission(request, 'user.manage')
  store = request.app.state.container.get_service('audit.store')
  return {'success': True, 'data': await store.verify_hashes(actor.organization_id), 'error': None}
