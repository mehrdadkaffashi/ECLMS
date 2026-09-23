"""Tests for the tenant offboarding workflow.

Covers the domain lifecycle (initiate -> archive -> purge scheduled, legal
hold blocking purge), the scheduled purge sweep, and the API surface.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from backend.core.exceptions import ConflictError, NotFoundError
from backend.modules.identity.application.offboarding_service import OffboardingService
from backend.modules.identity.domain.organization import (
    OFFBOARDING_STATUS_ARCHIVED,
    OFFBOARDING_STATUS_PENDING_ARCHIVE,
    OFFBOARDING_STATUS_PURGED,
    Organization,
)


class FakeBus:
    def __init__(self):
        self.published = []

    async def publish(self, event):
        self.published.append(event)


class FakeRepo:
    """In-memory offboarding repository."""

    def __init__(self, orgs=None):
        self._orgs = {org.id: org for org in (orgs or [])}

    async def get_by_id(self, org_id: str) -> Organization | None:
        return self._orgs.get(org_id)

    async def save(self, org: Organization) -> Organization:
        self._orgs[org.id] = org
        return org

    async def list_organizations(self, *, limit=100, offset=0, status=None):
        items = list(self._orgs.values())
        if status:
            items = [o for o in items if o.status == status]
        return items[offset:offset + limit]

    async def find_organizations_due_for_purge(self):
        return [o for o in self._orgs.values() if o.is_purge_due]

    async def find_organizations_pending_archive(self):
        return [o for o in self._orgs.values() if o.offboarding_status == OFFBOARDING_STATUS_PENDING_ARCHIVE]


def _make_org(org_id='org-acme', name='Acme Corp'):
    return Organization(id=org_id, name=name)


def _initiated_org(org_id='org-acme', days_ago_purge=None):
    org = _make_org(org_id)
    org.offboard(actor_id='u-admin', reason='contract ended')
    org.complete_archive(export_path='s3://eclms-archive/org-acme')
    if days_ago_purge is not None:
        org.purge_scheduled_at = datetime.now(UTC) - timedelta(days=days_ago_purge)
    return org


@pytest.mark.asyncio
async def test_initiate_offboarding_transitions_state():
    repo = FakeRepo([_make_org()])
    bus = FakeBus()
    service = OffboardingService(repo, bus)

    org = await service.initiate_offboarding('org-acme', 'u-admin', reason='contract ended')

    assert org.offboarding_status == OFFBOARDING_STATUS_PENDING_ARCHIVE
    assert org.status == 'offboarding'
    assert org.offboarded_by == 'u-admin'
    assert org.offboarding_reason == 'contract ended'
    assert any(e.event_type == 'organization.offboarding_initiated' for e in bus.published)


@pytest.mark.asyncio
async def test_initiate_offboarding_conflict_when_already_offboarded():
    repo = FakeRepo([_initiated_org()])
    service = OffboardingService(repo)

    with pytest.raises(ConflictError):
        await service.initiate_offboarding('org-acme', 'u-admin')


@pytest.mark.asyncio
async def test_complete_archive_schedules_seven_year_purge():
    org = _make_org()
    org.offboard(actor_id='u-admin')
    repo = FakeRepo([org])
    bus = FakeBus()
    service = OffboardingService(repo, bus)

    result = await service.complete_archive('org-acme', 'u-admin', 's3://eclms-archive/org-acme')

    assert result.offboarding_status == OFFBOARDING_STATUS_ARCHIVED
    assert result.archive_export_path == 's3://eclms-archive/org-acme'
    assert result.archive_completed_at is not None
    # Purge scheduled ~7 years out (allow a small clock skew).
    assert result.purge_scheduled_at is not None
    delta = result.purge_scheduled_at - datetime.now(UTC)
    assert timedelta(days=365 * 7 - 1) <= delta <= timedelta(days=365 * 7 + 1)
    assert any(e.event_type == 'organization.archive_completed' for e in bus.published)


@pytest.mark.asyncio
async def test_legal_hold_blocks_purge():
    org = _initiated_org(days_ago_purge=1)
    repo = FakeRepo([org])
    bus = FakeBus()
    service = OffboardingService(repo, bus)

    # Set legal hold, then purge must be rejected.
    await service.set_legal_hold('org-acme', 'u-admin', True)
    assert org.legal_hold is True

    with pytest.raises(ConflictError, match='legal hold'):
        await service.execute_purge('org-acme')

    # The scheduled sweep must skip it too.
    count = await service.run_scheduled_purges()
    assert count == 0
    assert org.offboarding_status != OFFBOARDING_STATUS_PURGED


@pytest.mark.asyncio
async def test_execute_purge_transitions_state():
    org = _initiated_org(days_ago_purge=1)
    repo = FakeRepo([org])
    bus = FakeBus()
    service = OffboardingService(repo, bus)

    result = await service.execute_purge('org-acme')

    assert result.offboarding_status == OFFBOARDING_STATUS_PURGED
    assert result.status == 'purged'
    assert result.purge_executed_at is not None
    assert any(e.event_type == 'organization.purged' for e in bus.published)


@pytest.mark.asyncio
async def test_run_scheduled_purges_only_purges_due_orgs():
    # One org due, one still inside retention, one on legal hold with old schedule.
    due = _initiated_org('org-due', days_ago_purge=1)
    not_due = _initiated_org('org-not-due', days_ago_purge=None)
    held = _initiated_org('org-held', days_ago_purge=365)
    held.legal_hold = True

    repo = FakeRepo([due, not_due, held])
    bus = FakeBus()
    service = OffboardingService(repo, bus)

    count = await service.run_scheduled_purges()

    assert count == 1
    assert due.offboarding_status == OFFBOARDING_STATUS_PURGED
    assert not_due.offboarding_status == OFFBOARDING_STATUS_ARCHIVED
    assert held.offboarding_status == OFFBOARDING_STATUS_ARCHIVED
    assert sum(1 for e in bus.published if e.event_type == 'organization.purged') == 1


@pytest.mark.asyncio
async def test_not_found_for_missing_organization():
    service = OffboardingService(FakeRepo([]))
    with pytest.raises(NotFoundError):
        await service.initiate_offboarding('org-missing', 'u-admin')


@pytest.mark.asyncio
async def test_export_organization_csv_contains_org_metadata():
    repo = FakeRepo([_make_org()])
    service = OffboardingService(repo)

    csv_text = await service.export_organization_csv('org-acme')

    assert 'org-acme' in csv_text
    assert 'Acme Corp' in csv_text
    assert 'exported_at' in csv_text