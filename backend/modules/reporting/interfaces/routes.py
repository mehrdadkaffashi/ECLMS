"""Reporting API routes (Phase 4, read-only analytics).

    GET   /api/v1/reporting/overview            (reporting.read)
    GET   /api/v1/reporting/export.csv        (reporting.read)

All endpoints are read-only, org-scoped, and guarded by RBAC.
"""

from __future__ import annotations

import csv
import io

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_permission
from backend.modules.reporting.application.reporting_service import ReportingService

router = APIRouter(tags=['reporting'])


def _safe_csv_cell(value):
  """Prevent spreadsheet formula execution when exports are opened."""
  if isinstance(value, str) and value[:1] in {'=', '+', '-', '@'}:
    return "'" + value
  return value


def _service(request: Request) -> ReportingService:
  return request.app.state.container.get_service('reporting.service')


@router.get('/overview')
async def get_report_overview(request: Request):
  """Return aggregated analytics across contracts, workflows, obligations, finances."""
  actor = await require_permission(request, 'reporting.read')
  report = await _service(request).full_report(organization_id=actor.organization_id)
  return ok(report, get_trace_id())


@router.get('/trends')
async def get_report_trends(request: Request, months: int = Query(default=6, ge=3, le=24)):
  """Return org-scoped monthly portfolio and payment trend buckets."""
  actor = await require_permission(request, 'reporting.read')
  trends = await _service(request).portfolio_trends(
    organization_id=actor.organization_id,
    months=months,
  )
  return ok({'months': trends}, get_trace_id())


@router.get('/export.csv')
async def export_report(
  request: Request,
  limit: int = Query(default=1000, ge=1, le=5000),
  offset: int = Query(default=0, ge=0),
):
  """Download one bounded, org-scoped CSV snapshot page.

  Large tenant-wide exports must be produced by an asynchronous export job;
  this synchronous endpoint deliberately refuses unbounded result sets.
  """
  actor = await require_permission(request, 'reporting.read')
  container = request.app.state.container

  contracts = await container.get_service('contracts.service').list_contracts(
    organization_id=actor.organization_id, limit=limit, offset=offset
  )
  obligations = await container.get_service('obligations.service').list_all(
    organization_id=actor.organization_id, limit=limit, offset=offset
  )
  payments = await container.get_service('finances.service').list_all_payments(
    organization_id=actor.organization_id, limit=limit, offset=offset
  )

  buf = io.StringIO()
  writer = csv.writer(buf)

  writer.writerow(['# ECLMS contract portfolio export'])
  writer.writerow(['contract_id', 'title', 'reference_number', 'counterparty', 'state', 'created_at'])
  for c in contracts:
    writer.writerow([_safe_csv_cell(value) for value in (
      c.id,
      c.title,
      c.reference_number,
      c.counterparty,
      c.state,
      c.created_at.isoformat() if c.created_at else '',
    )])
  writer.writerow([])

  writer.writerow(['# Obligations'])
  writer.writerow(['obligation_id', 'contract_id', 'description', 'due_date', 'status'])
  for o in obligations:
    writer.writerow([_safe_csv_cell(value) for value in (
      o.id,
      o.contract_id,
      o.description,
      o.due_date.isoformat() if o.due_date else '',
      o.status,
    )])
  writer.writerow([])

  writer.writerow(['# Payment schedule'])
  writer.writerow(['payment_id', 'commitment_id', 'amount', 'due_date', 'status'])
  for p in payments:
    writer.writerow([_safe_csv_cell(value) for value in (
      p.id,
      p.commitment_id,
      p.amount,
      p.due_date.isoformat() if p.due_date else '',
      p.status,
    )])

  return Response(
    content=buf.getvalue(),
    media_type='text/csv',
    headers={
      'Content-Disposition': 'attachment; filename="eclms-report.csv"',
      'X-ECLMS-Export-Limit': str(limit),
      'X-ECLMS-Export-Offset': str(offset),
    },
  )
