"""Offboarding domain: Organization aggregate with offboarding lifecycle."""

from __future__ import annotations

from datetime import datetime, timedelta

from backend.core.base.entity import Entity
from backend.core.utils import utc_now

OFFBOARDING_STATUS_PENDING_ARCHIVE = 'pending_archive'
OFFBOARDING_STATUS_ARCHIVED = 'archived'
OFFBOARDING_STATUS_PURGE_SCHEDULED = 'purge_scheduled'
OFFBOARDING_STATUS_PURGED = 'purged'
OFFBOARDING_STATUS_LEGAL_HOLD = 'legal_hold'

RETENTION_DAYS = 7 * 365  # 7 years


class Organization(Entity):
    """An organization with offboarding lifecycle management."""

    def __init__(
        self,
        id: str,
        name: str,
        org_type: str = 'default',
        status: str = 'active',
        parent_organization_id: str | None = None,
        *,
        organization_id: str | None = None,
        created_at: datetime | None = None,
        updated_at: datetime | None = None,
        offboarded_at: datetime | None = None,
        offboarded_by: str | None = None,
        offboarding_reason: str | None = None,
        offboarding_status: str | None = None,
        archive_export_path: str | None = None,
        archive_completed_at: datetime | None = None,
        purge_scheduled_at: datetime | None = None,
        purge_executed_at: datetime | None = None,
        legal_hold: bool = False,
    ) -> None:
        super().__init__(organization_id or id)
        self.id = id
        self.name = name
        self.org_type = org_type
        self.status = status
        self.parent_organization_id = parent_organization_id
        if created_at is not None:
            self.created_at = created_at
        if updated_at is not None:
            self.updated_at = updated_at
        self.offboarded_at = offboarded_at
        self.offboarded_by = offboarded_by
        self.offboarding_reason = offboarding_reason
        self.offboarding_status = offboarding_status
        self.archive_export_path = archive_export_path
        self.archive_completed_at = archive_completed_at
        self.purge_scheduled_at = purge_scheduled_at
        self.purge_executed_at = purge_executed_at
        self.legal_hold = legal_hold

    def offboard(self, actor_id: str, reason: str | None = None) -> None:
        """Initiate offboarding: mark organization for archival."""
        if self.offboarding_status is not None:
            raise ValueError(f"Organization already offboarded: {self.offboarding_status}")
        self.offboarded_at = utc_now()
        self.offboarded_by = actor_id
        self.offboarding_reason = reason
        self.offboarding_status = OFFBOARDING_STATUS_PENDING_ARCHIVE
        self.status = 'offboarding'
        self.updated_at = utc_now()

    def complete_archive(self, export_path: str) -> None:
        """Mark the archive as completed and schedule purge in 7 years."""
        if self.offboarding_status != OFFBOARDING_STATUS_PENDING_ARCHIVE:
            raise ValueError(f"Cannot complete archive: status is {self.offboarding_status}")
        self.archive_export_path = export_path
        self.archive_completed_at = utc_now()
        self.offboarding_status = OFFBOARDING_STATUS_ARCHIVED
        self.purge_scheduled_at = utc_now() + timedelta(days=RETENTION_DAYS)
        self.updated_at = utc_now()

    def set_legal_hold(self, hold: bool, actor_id: str) -> None:
        """Set or remove legal hold on the organization."""
        self.legal_hold = hold
        self.updated_at = utc_now()

    def set_purge_scheduled(self, scheduled_at: datetime | None) -> None:
        """Override or clear the purge schedule."""
        self.purge_scheduled_at = scheduled_at
        self.updated_at = utc_now()

    def execute_purge(self) -> None:
        """Mark the organization as purged."""
        if self.purge_executed_at is not None:
            raise ValueError("Organization already purged")
        if self.legal_hold:
            raise ValueError("Cannot purge: legal hold is active")
        self.purge_executed_at = utc_now()
        self.offboarding_status = OFFBOARDING_STATUS_PURGED
        self.status = 'purged'
        self.updated_at = utc_now()

    def cancel_purge(self) -> None:
        """Cancel a scheduled purge (e.g., due to legal hold)."""
        self.purge_scheduled_at = None
        self.updated_at = utc_now()

    @property
    def is_purge_due(self) -> bool:
        """Check if the organization is due for purge."""
        if self.purge_executed_at is not None:
            return False
        if self.legal_hold:
            return False
        if self.purge_scheduled_at is None:
            return False
        return utc_now() >= self.purge_scheduled_at