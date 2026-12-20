"""Offboarding API routes.

POST /api/v1/identity/organizations/{id}/offboard          (user.manage)
GET  /api/v1/identity/organizations/{id}/offboarding-status (user.manage)
POST /api/v1/identity/organizations/{id}/archive-complete    (user.manage)
POST /api/v1/identity/organizations/{id}/legal-hold          (user.manage)
POST /api/v1/identity/organizations/{id}/purge               (user.manage)
GET  /api/v1/identity/organizations/{id}/export              (user.manage)
"""

from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, field_validator

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_permission
from backend.core.exceptions import ForbiddenError
from backend.modules.identity.application.offboarding_service import OffboardingService

router = APIRouter(tags=['identity-offboarding'])


class OffboardRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class ArchiveCompleteRequest(BaseModel):
    export_path: str = Field(min_length=1, max_length=500)

    @field_validator('export_path')
    @classmethod
    def validate_export_path(cls, value: str) -> str:
        value = value.strip()
        if any(char in value for char in '\r\n\x00'):
            raise ValueError('Export path contains prohibited control characters')
        parsed = urlsplit(value)
        if parsed.scheme and parsed.scheme not in {'s3', 'https'}:
            raise ValueError('Export path must use s3 or https when a URI scheme is supplied')
        if parsed.scheme and not parsed.netloc:
            raise ValueError('Export URI must include a host or bucket')
        if '..' in parsed.path.split('/'):
            raise ValueError('Export path must not contain parent-directory segments')
        return value


class LegalHoldRequest(BaseModel):
    hold: bool


def _offboarding(request: Request) -> OffboardingService:
    return request.app.state.container.get_service('identity.offboarding')


def _require_same_organization(org_id: str, actor_organization_id: str) -> None:
    if org_id != actor_organization_id:
        raise ForbiddenError('Organization access is restricted to the authenticated tenant')


@router.post('/organizations/{org_id}/offboard')
async def offboard_organization(org_id: str, payload: OffboardRequest, request: Request):
    """Initiate offboarding for an organization."""
    actor = await require_permission(request, 'user.manage')
    _require_same_organization(org_id, actor.organization_id)
    result = await _offboarding(request).initiate_offboarding(
        org_id=org_id,
        actor_id=actor.id,
        actor_organization_id=actor.organization_id,
        reason=payload.reason,
    )
    return ok(result, get_trace_id())


@router.get('/organizations/{org_id}/offboarding-status')
async def get_offboarding_status(org_id: str, request: Request):
    """Get the offboarding status of an organization."""
    actor = await require_permission(request, 'user.manage')
    _require_same_organization(org_id, actor.organization_id)
    service = _offboarding(request)
    org = await service._repository.get_by_id(org_id)
    if org is None:
        from backend.core.exceptions import NotFoundError
        raise NotFoundError('Organization not found')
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
    _require_same_organization(org_id, actor.organization_id)
    service = _offboarding(request)
    result = await service.complete_archive(org_id, actor.id, payload.export_path, actor_organization_id=actor.organization_id)
    return ok(result, get_trace_id())


@router.post('/organizations/{org_id}/legal-hold')
async def set_legal_hold(org_id: str, payload: LegalHoldRequest, request: Request):
    """Set or remove legal hold on an organization."""
    actor = await require_permission(request, 'user.manage')
    _require_same_organization(org_id, actor.organization_id)
    service = _offboarding(request)
    result = await service.set_legal_hold(org_id, actor.id, payload.hold, actor_organization_id=actor.organization_id)
    return ok(result, get_trace_id())


@router.post('/organizations/{org_id}/purge')
async def purge_organization(org_id: str, request: Request):
    """Execute purge of an organization (bypasses legal hold check only if authorized)."""
    actor = await require_permission(request, 'user.manage')
    _require_same_organization(org_id, actor.organization_id)
    service = _offboarding(request)
    result = await service.execute_purge(org_id, actor_organization_id=actor.organization_id)
    return ok(result, get_trace_id())


@router.get('/organizations/{org_id}/export')
async def export_organization(org_id: str, request: Request):
    """Export organization data as CSV."""
    actor = await require_permission(request, 'user.manage')
    _require_same_organization(org_id, actor.organization_id)
    service = _offboarding(request)
    csv_data = await service.export_organization_csv(org_id, actor_organization_id=actor.organization_id)
    from fastapi.responses import Response
    return Response(
        content=csv_data,
        media_type='text/csv',
        headers={'Content-Disposition': 'attachment; filename="organization-export.csv"'},
    )
