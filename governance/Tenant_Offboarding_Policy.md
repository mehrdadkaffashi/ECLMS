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

## Current implementation boundary

The application has tenant-scoped reads and inactive-user enforcement. A production offboarding workflow that atomically disables an organization, deactivates all users, snapshots export evidence, marks legal holds, and schedules final purge is not yet implemented. Until that workflow is delivered, offboarding must be performed by a controlled operations procedure and verified against PostgreSQL/object storage.

## Security requirements

- Archive locations retain the same tenant access restrictions as live data.
- Backups containing offboarded tenants follow the backup retention schedule and are encrypted by the deployment platform.
- The seven-year timer starts only after the export is made available and access disablement is confirmed.
- A legal hold blocks purge and must be auditable.
