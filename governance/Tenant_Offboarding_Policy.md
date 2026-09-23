# Tenant Offboarding and Retention Policy

## Decision

ECLMS archives offboarded tenant records for **seven years** from the offboarding effective date. The retention period applies to contract records, versions, workflow history, documents, financial/obligation records, integration delivery history, and audit records.

## Offboarding controls

1. An authorized tenant administrator requests offboarding through the support/change-management process.
2. ECLMS provides a tenant-scoped export before disabling access.
3. The organization is disabled and all member accounts are deactivated; new authentication and new writes are rejected.
4. Production data remains retained in the protected archive for seven years, subject to legal hold.
5. Access to archived data requires an approved restoration request and is audited.
6. After seven years, records and document objects are permanently purged unless a legal hold extends retention.

## Implemented application workflow (2026-09-23)

The offboarding lifecycle is implemented in code as of the enterprise-readiness baseline plus the offboarding feature:

- **Initiate**: `POST /api/v1/identity/organizations/{id}/offboard` (guarded by `user.manage`) transitions the organization to `pending_archive`, records `offboarded_by` / `offboarding_reason`, and publishes `organization.offboarding_initiated` for the audit trail.
- **Archive**: `POST /api/v1/identity/organizations/{id}/archive-complete` records the export path, marks the organization `archived`, and schedules the purge **exactly 7 years out** (`purge_scheduled_at = archive_completed_at + 7 years`). Publishes `organization.archive_completed`.
- **Legal hold**: `POST /api/v1/identity/organizations/{id}/legal-hold` toggles `legal_hold`; a held organization can never be purged until the hold is removed. Publishes `organization.legal_hold_changed`.
- **Purge**: `POST /api/v1/identity/organizations/{id}/purge` (manual, administration) transitions a held-clear organization to `purged`. The automatic **scheduled purge sweep** (`identity.offboarding.run_scheduled_purges`, wired into the same APScheduler + Redis distributed-lock mechanism as the overdue sweeps) discovers organizations past `purge_scheduled_at` that are not on legal hold and not already purged, marks them `purged`, and publishes `organization.purged` with `actor_id=system`.
- **Status/export**: `GET /api/v1/identity/organizations/{id}/offboarding-status` and `GET .../export` expose the lifecycle state and a CSV export.

Schema: migration `h5i6j7k8l9m0` adds `offboarded_at`, `offboarded_by`, `offboarding_reason`, `offboarding_status`, `archive_export_path`, `archive_completed_at`, `purge_scheduled_at`, `purge_executed_at`, `legal_hold` to `organizations`.

Tests: `tests/test_offboarding.py` (domain/service lifecycle, legal-hold blocking, sweeps) and `tests/test_offboarding_api.py` (route guards + end-to-end lifecycle).

## Operational notes

- The purge sweep is a **cross-tenant** scheduled job and uses the scheduler's Redis lock so only one replica runs it (fail-closed when Redis is unavailable). There is intentionally no HTTP endpoint that purges arbitrary tenants on demand without going through the service checks.
- Legal hold and purge actions should be restricted in production to a dedicated operator role beyond `user.manage` if policy demands separation of duties; the current implementation gates them with `user.manage` for consistency with the rest of the admin surface.

## Security requirements

- Archive locations retain the same tenant access restrictions as live data.
- Backups containing offboarded tenants follow the backup retention schedule and are encrypted by the deployment platform.
- The seven-year timer starts only after the export is made available and access disablement is confirmed (`archive_completed_at`).
- A legal hold blocks purge and must be auditable (`organization.legal_hold_changed` and `organization.purged` events land in the append-only audit trail).
