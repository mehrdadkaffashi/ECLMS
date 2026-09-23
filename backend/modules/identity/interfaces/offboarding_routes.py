"""Offboarding API routes.

POST /api/v1/identity/organizations/{id}/offboard          (user.manage)
GET  /api/v1/identity/organizations/{id}/offboarding-status (user.manage)
POST /api/v1/identity/organizations/{id}/archive-complete    (user.manage)
POST /api/v1/identity/organizations/{id}/legal-hold          (user.manage)
POST /api/v1/identity/organizations/{id}/purge               (user.manage)
GET  /api/v1/identity/organizations/{id}/export              (user.manage)
"""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from backend.api.middleware.context import get_trace_id
from backend.api.responses import err, ok
from backend.api.security import require_permission
from backend.modules.identity.application.offboarding_service import OffboardingService

router = APIRouter(tags=['identity-offboarding'])


class OffboardRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class ArchiveCompleteRequest(BaseModel):
    export_path: str = Field(min_length=1)


class LegalHoldRequest(BaseModel):
    hold: bool


def _offboarding(request: Request) -> OffboardingService:
    return request.app.state.container.get_service('identity.offboarding')


@router.post('/organizations/{org_id}/offboard')
async def offboard_organization(org_id: str, payload: OffboardRequest, request: Request):
    """Initiate offboarding for an organization."""
    actor = await require_permission(request, 'user.manage')
    result = await _offboarding(request).initiate_offboarding(
        org_id=org_id,
        actor_id=actor.id,
        reason=payload.reason,
    )
    return ok(result, get_trace_id())


@router.get('/organizations/{org_id}/offboarding-status')
async def get_offboarding_status(org_id: str, request: Request):
    """Get the offboarding status of an organization."""
    await require_permission(request, 'user.manage')
    service = _offboarding(request)
    org = await service._repository.get_by_id(org_id)
    if org is None:
        return err('NOT_FOUND', 'Organization not found', get_trace_id())
    return ok(
        {
            'organization_id': org.id,
            'offboarding_status': org.offboarding_status,
            'offboarded_at': org.offboarded_at.isoformat() if org.offboarded_at else None,
            'offboarded_by': org.offboarded_by,
            'offboarding_reason': org.offboarding_reason,
            'archive_export_path': org.archive_export_path,
            'archive_completed_at': org.archive_completed_at.isoformat() if org.archive_completed_at else None,
            'purge_scheduled_at': org.purge_scheduled_at.isoformat() if org.purge_scheduled_at else None,
            'purge_executed_at': org.purge_executed_at.isoformat() if org.purge_executed_at else None,
            'legal_hold': org.legal_hold,
        },
        get_trace_id(),
    )


@router.post('/organizations/{org_id}/archive-complete')
async def complete_archive(org_id: str, payload: ArchiveCompleteRequest, request: Request):
    """Mark the archive as complete and schedule purge in 7 years."""
    actor = await require_permission(request, 'user.manage')
    service = _offboarding(request)
    result = await service.complete_archive(org_id, actor.id, payload.export_path)
    return ok(result, get_trace_id())


@router.post('/organizations/{org_id}/legal-hold')
async def set_legal_hold(org_id: str, payload: LegalHoldRequest, request: Request):
    """Set or remove legal hold on an organization."""
    actor = await require_permission(request, 'user.manage')
    service = _offboarding(request)
    result = await service.set_legal_hold(org_id, actor.id, payload.hold)
    return ok(result, get_trace_id())


@router.post('/organizations/{org_id}/purge')
async def purge_organization(org_id: str, request: Request):
    """Execute purge of an organization (bypasses legal hold check only if authorized)."""
    await require_permission(request, 'user.manage')
    service = _offboarding(request)
    result = await service.execute_purge(org_id)
    return ok(result, get_trace_id())


@router.get('/organizations/{org_id}/export')
async def export_organization(org_id: str, request: Request):
    """Export organization data as CSV."""
    await require_permission(request, 'user.manage')
    service = _offboarding(request)
    csv_data = await service.export_organization_csv(org_id)
    from fastapi.responses import Response
    return Response(
        content=csv_data,
        media_type='text/csv',
        headers={'Content-Disposition': f'attachment; filename="organization_{org_id}_export.csv"'},
    )