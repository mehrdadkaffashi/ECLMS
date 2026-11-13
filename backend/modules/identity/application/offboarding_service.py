"""Offboarding application service.

Coordinates tenant offboarding, archival, and purge workflow.
"""

from __future__ import annotations

import csv
import logging
from io import StringIO
from typing import TYPE_CHECKING

from backend.core.events import Event
from backend.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from backend.core.utils import utc_now
from backend.modules.identity.domain.organization import Organization

logger = logging.getLogger(__name__)


def _require_actor_organization(org_id: str, actor_organization_id: str | None) -> None:
    if actor_organization_id is not None and org_id != actor_organization_id:
        raise ForbiddenError('Organization access is restricted to the authenticated tenant')


def _safe_csv_value(value: object) -> object:
    """Prevent spreadsheet applications from treating exported text as a formula."""
    if isinstance(value, str) and value.startswith(('=', '+', '-', '@')):
        return f"'{value}"
    return value

if TYPE_CHECKING:
    from backend.core.events import EventBus
    from backend.modules.contracts.application.contract_service import ContractService
    from backend.modules.documents.application.document_service import DocumentService
    from backend.modules.finances.application.finance_service import FinanceService
    from backend.modules.obligations.application.obligation_service import ObligationService
    from backend.modules.workflow.application.workflow_service import WorkflowService
    from infrastructure.database.repositories.offboarding_repository import SqlOffboardingRepository


class OffboardingService:
    """Orchestrates the tenant offboarding lifecycle."""

    def __init__(
        self,
        repository: SqlOffboardingRepository,
        event_bus: EventBus | None = None,
        contracts: ContractService | None = None,
        documents: DocumentService | None = None,
        finances: FinanceService | None = None,
        obligations: ObligationService | None = None,
        workflows: WorkflowService | None = None,
    ) -> None:
        self._repository = repository
        self._event_bus = event_bus
        self._contracts = contracts
        self._documents = documents
        self._finances = finances
        self._obligations = obligations
        self._workflows = workflows

    async def initiate_offboarding(
        self,
        org_id: str,
        actor_id: str,
        actor_organization_id: str | None = None,
        reason: str | None = None,
    ) -> Organization:
        """Initiate offboarding for an organization."""
        _require_actor_organization(org_id, actor_organization_id)
        org = await self._repository.get_by_id(org_id)
        if org is None:
            raise NotFoundError(f"Organization not found: {org_id}")
        if org.offboarding_status is not None:
            raise ConflictError(f"Organization already offboarded: {org.offboarding_status}")
        org.offboard(actor_id, reason)
        await self._repository.save(org)
        await self._publish(
            Event(
                event_type='organization.offboarding_initiated',
                source_module='identity',
                payload={
                    'organization_id': org.id,
                    'reason': reason,
                },
                metadata={
                    'entity_type': 'organization',
                    'entity_id': org.id,
                    'actor_id': actor_id,
                    'organization_id': org.id,
                },
            )
        )
        return org

    async def complete_archive(self, org_id: str, actor_id: str, export_path: str, *, actor_organization_id: str | None = None) -> Organization:
        """Complete the archive export and schedule purge in 7 years."""
        _require_actor_organization(org_id, actor_organization_id)
        org = await self._repository.get_by_id(org_id)
        if org is None:
            raise NotFoundError(f"Organization not found: {org_id}")
        if org.offboarding_status != 'pending_archive':
            raise ConflictError(f"Organization not in pending_archive state: {org.offboarding_status}")
        org.complete_archive(export_path)
        await self._repository.save(org)
        await self._publish(
            Event(
                event_type='organization.archive_completed',
                source_module='identity',
                payload={
                    'organization_id': org.id,
                    'export_path': export_path,
                    'purge_scheduled_at': org.purge_scheduled_at.isoformat() if org.purge_scheduled_at else None,
                },
                metadata={
                    'entity_type': 'organization',
                    'entity_id': org.id,
                    'actor_id': actor_id,
                    'organization_id': org.id,
                },
            )
        )
        return org

    async def set_legal_hold(self, org_id: str, actor_id: str, hold: bool, *, actor_organization_id: str | None = None) -> Organization:
        """Set or remove legal hold on an organization."""
        _require_actor_organization(org_id, actor_organization_id)
        org = await self._repository.get_by_id(org_id)
        if org is None:
            raise NotFoundError(f"Organization not found: {org_id}")
        org.set_legal_hold(hold, actor_id)
        await self._repository.save(org)
        await self._publish(
            Event(
                event_type='organization.legal_hold_changed',
                source_module='identity',
                payload={'organization_id': org.id, 'legal_hold': org.legal_hold},
                metadata={
                    'entity_type': 'organization',
                    'entity_id': org.id,
                    'actor_id': actor_id,
                    'organization_id': org.id,
                },
            )
        )
        return org

    async def execute_purge(self, org_id: str, *, actor_organization_id: str | None = None) -> Organization:
        """Execute the purge of an organization's data."""
        _require_actor_organization(org_id, actor_organization_id)
        org = await self._repository.get_by_id(org_id)
        if org is None:
            raise NotFoundError(f"Organization not found: {org_id}")
        if org.purge_executed_at is not None:
            raise ConflictError("Organization already purged")
        if org.legal_hold:
            raise ConflictError("Cannot purge: legal hold is active")
        org.execute_purge()
        await self._repository.save(org)
        await self._publish(
            Event(
                event_type='organization.purged',
                source_module='identity',
                payload={'organization_id': org.id},
                metadata={
                    'entity_type': 'organization',
                    'entity_id': org.id,
                    'actor_id': 'system',
                    'organization_id': org.id,
                },
            )
        )
        return org

    async def run_scheduled_purges(self) -> int:
        """Run scheduled purges for all organizations due for purge. Returns count of purged orgs."""
        orgs = await self._repository.find_organizations_due_for_purge()
        count = 0
        for org in orgs:
            try:
                org.execute_purge()
                await self._repository.save(org)
                await self._publish(
                    Event(
                        event_type='organization.purged',
                        source_module='identity',
                        payload={'organization_id': org.id},
                        metadata={
                            'entity_type': 'organization',
                            'entity_id': org.id,
                            'actor_id': 'system',
                            'organization_id': org.id,
                        },
                    )
                )
                count += 1
            except Exception:
                # Keep the scheduled batch moving while retaining diagnostics in
                # the application logger instead of writing directly to stdout.
                logger.exception('Failed to purge organization %s', org.id)
        return count

    async def export_organization_data(self, org_id: str, *, actor_organization_id: str | None = None) -> dict:
        """Export all tenant data as a structured JSON object."""
        _require_actor_organization(org_id, actor_organization_id)
        org = await self._repository.get_by_id(org_id)
        if org is None:
            raise NotFoundError(f"Organization not found: {org_id}")

        # This is a simplified export - in production would query all tenant tables
        export = {
            'organization': {
                'id': org.id,
                'name': org.name,
                'org_type': org.org_type,
                'status': org.status,
                'created_at': org.created_at.isoformat() if org.created_at else None,
            },
            'exported_at': utc_now().isoformat(),
        }
        return export

    async def export_organization_csv(self, org_id: str, *, actor_organization_id: str | None = None) -> str:
        """Export organization data as CSV."""
        data = await self.export_organization_data(org_id, actor_organization_id=actor_organization_id)
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow(['field', 'value'])
        for key, value in data['organization'].items():
            writer.writerow([key, _safe_csv_value(value)])
        writer.writerow([])
        writer.writerow(['exported_at', _safe_csv_value(data['exported_at'])])
        return output.getvalue()

    async def _publish(self, event: Event) -> None:
        if self._event_bus is not None:
            await self._event_bus.publish(event)
