"""SQLAlchemy-backed offboarding repository.

Provides data access for the tenant offboarding workflow.
"""

from __future__ import annotations

from sqlalchemy import select

from backend.core.utils import utc_now
from backend.modules.identity.domain.organization import Organization
from infrastructure.database.models.identity import OrganizationModel
from infrastructure.database.session import unit_of_work


def _to_domain(model: OrganizationModel) -> Organization:
    org = Organization(
        id=model.id,
        name=model.name,
        org_type=model.org_type,
        status=model.status,
        parent_organization_id=model.parent_organization_id,
        created_at=model.created_at,
        updated_at=model.updated_at,
        offboarded_at=model.offboarded_at,
        offboarded_by=model.offboarded_by,
        offboarding_reason=model.offboarding_reason,
        offboarding_status=model.offboarding_status,
        archive_export_path=model.archive_export_path,
        archive_completed_at=model.archive_completed_at,
        purge_scheduled_at=model.purge_scheduled_at,
        purge_executed_at=model.purge_executed_at,
        legal_hold=model.legal_hold,
    )
    return org


class SqlOffboardingRepository:
    """Data access for the offboarding workflow."""

    async def get_by_id(self, org_id: str) -> Organization | None:
        async with unit_of_work() as session:
            model = await session.get(OrganizationModel, org_id)
            return _to_domain(model) if model else None

    async def list_organizations(
        self, *, limit: int = 100, offset: int = 0, status: str | None = None
    ) -> list[Organization]:
        async with unit_of_work() as session:
            stmt = select(OrganizationModel)
            if status:
                stmt = stmt.where(OrganizationModel.status == status)
            stmt = stmt.order_by(OrganizationModel.created_at).limit(limit).offset(offset)
            models = (await session.execute(stmt)).scalars().all()
            return [_to_domain(m) for m in models]

    async def save(self, org: Organization) -> Organization:
        async with unit_of_work() as session:
            model = await session.get(OrganizationModel, org.id)
            if model is None:
                raise ValueError(f"Organization not found: {org.id}")
            model.status = org.status
            model.offboarded_at = org.offboarded_at
            model.offboarded_by = org.offboarded_by
            model.offboarding_reason = org.offboarding_reason
            model.offboarding_status = org.offboarding_status
            model.archive_export_path = org.archive_export_path
            model.archive_completed_at = org.archive_completed_at
            model.purge_scheduled_at = org.purge_scheduled_at
            model.purge_executed_at = org.purge_executed_at
            model.legal_hold = org.legal_hold
            model.updated_at = utc_now()
            await session.flush()
        return org

    async def find_organizations_due_for_purge(self) -> list[Organization]:
        """Find organizations whose purge is due (past scheduled time, not on legal hold)."""
        from backend.core.utils import utc_now
        async with unit_of_work() as session:
            now = utc_now()
            stmt = select(OrganizationModel).where(
                OrganizationModel.purge_scheduled_at.is_not(None),
                OrganizationModel.purge_scheduled_at <= now,
                OrganizationModel.legal_hold.is_(False),
                OrganizationModel.purge_executed_at.is_(None),
            )
            models = (await session.execute(stmt)).scalars().all()
            return [_to_domain(m) for m in models]

    async def find_organizations_pending_archive(self) -> list[Organization]:
        """Find organizations pending archive (offboarded but not archived)."""
        async with unit_of_work() as session:
            stmt = select(OrganizationModel).where(
                OrganizationModel.offboarding_status == 'pending_archive'
            )
            models = (await session.execute(stmt)).scalars().all()
            return [_to_domain(m) for m in models]