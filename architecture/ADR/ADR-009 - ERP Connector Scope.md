# ADR-009 — ERP/Accounting Connector Scope: Explicit Deferral with Provider-Based Future Integration

**Project:** Enterprise Contract Lifecycle Management System (ECLMS)

**Document ID:** ADR-009

**Title:** ERP/Accounting Connector — Explicit Deferral for the Initial Release

**Status:** Accepted

**Date:** 2026-09-18

---

# Context

ECLMS includes an Integration module with scaffolded ERP and Accounting connectors
(`backend/modules/integration/application/connector_service.py`). These connectors
currently run in dry-run mode: when `ECLMS_ERP_ENDPOINT`/`ECLMS_ACCOUNTING_ENDPOINT`
are unset, the sync endpoint returns a preview payload without making any outbound
HTTP call.

The release-readiness gate (`quality/Release_Readiness.md`, Gate D) requires that
at least one real ERP/accounting connector is integrated with authentication,
idempotency, retry, and reconciliation behavior — or that the gap is explicitly
deferred by a recorded decision.

Target organizations operate heterogeneous ERP landscapes:
- SAP, Oracle E-Business Suite, Microsoft Dynamics 365, Infor, Epicor, Unit4
- Local/regional ERP vendors (especially in public sector and healthcare)
- Cloud accounting platforms: QuickBooks, Xero, Sage, NetSuite, Exact
- Some organizations already operate an integration platform (MuleSoft, Dell Boomi,
  Azure Logic Apps, n8n) that ECLMS would integrate with rather than replace.

ERP integration is a commercial and technical surface that varies by customer:
authentication (OAuth2, API keys, mutual TLS, client certificates), data contracts
(REST, SOAP, OData, batch file drops), idempotency keys, reconciliation windows,
and error-handling SLAs are all organization-specific.

# Problem

Committing to a specific ERP integration now would mean choosing a vendor,
protocol, and data contract before any customer requirement fixes them. That choice
cannot be made correctly in the abstract: it depends on the customer's ERP
landscape, existing integration platform, and procurement constraints.

The current dry-run scaffold satisfies the API contract and event emission but
provides zero production value — no data leaves ECLMS, no idempotency is enforced,
and no reconciliation occurs.

Deferring silently leaves a release-blocking question open (Gate D) and risks
implicit assumptions leaking into the financial/obligation models.

# Decision

ERP/Accounting connector integration is **explicitly deferred** for the initial
release. It is out of scope for Phase 5 and Phase 6.

For the initial release:

1. The Integration module retains the `ExternalConnector` abstraction,
   `ConnectorService` registry, `ErpConnector`/`AccountingConnector` scaffold
   implementations, and the `connector_syncs` audit table — all of which are
   already implemented and tested.

2. The sync endpoints (`POST /api/v1/integration/connectors/{id}/sync`,
   `GET /api/v1/integration/connectors/syncs`) return dry-run previews when
   endpoints are unset, enabling API contract verification and client development
   without external dependencies.

3. The API and data model must not take any design step that assumes a specific
   ERP vendor, protocol, or data contract.

When ERP/accounting integration is scheduled (a later phase), it will be
implemented as an **external provider integration** behind the Integration
module's provider contract (the same pattern as email/SMS/storage/LLM-review
providers): pluggable, configurable per deployment, and invisible to core
financial/obligation logic.

Triggers for scheduling the integration:

- A customer or prospect requires bi-directional ERP sync for contract
  commitments, payment schedules, or vendor master data.
- A target market mandates a specific ERP platform (SAP, Oracle, Dynamics)
  as a procurement prerequisite.
- An organization mandates its central integration platform (iPaaS) for all
  outbound ERP traffic.

# Rationale

- Keeps the release gate decision auditable instead of implicit (Gate D item
  recorded as "deferred by ADR-009" rather than "not implemented").
- Avoids premature vendor/protocol commitment with no requirement to anchor it.
- The provider-contract pattern (already proven for storage, email, SMS, and
  LLM review) makes later integration additive rather than structural.
- Existing CSV import/export, webhook delivery, and audit trail already cover
  the data-extraction needs of the initial release.
- Dry-run scaffold enables frontend/backend contract testing without external
  dependencies.

# Consequences

## Positive

- Release gate unblocked by a recorded, reviewable decision.
- No vendor/protocol lock-in; integration cost deferred until requirements are real.
- Later integration follows an established architectural pattern.
- The dry-run scaffold provides API contract stability for client development.

## Negative

- Financial/obligation data does not flow to external ERP/accounting systems in
  the initial release; organizations requiring real-time sync must run manual
  CSV import/export or custom ETL until the integration lands.
- Marketing to ERP-dependent buyers is weaker until then.

# Alternatives Considered

## Integrate a Major ERP Vendor Now (e.g., SAP OData / REST)

Rejected: picks a vendor and protocol without a customer requirement; adds an
external dependency to an on-premises-first product (ADR-005); SAP/OData alone
covers <20% of the target ERP landscape.

## Build Generic REST/GraphQL Connector with Configuration

Rejected: "generic" ERP connectors fail in practice — authentication,
pagination, error codes, date formats, and field mappings are never truly
generic. The configuration surface becomes a programming language, which is
outside scope.

## Silent Deferral (No Decision Recorded)

Rejected: leaves the release gate open and invites inconsistent assumptions in
the financial/obligation models.

# Related ADRs

- ADR-004 — Modular Monolith First (provider contracts live in modules)
- ADR-005 — On-Premises First with Cloud Compatibility (external SaaS
  dependency concerns)
- ADR-006 — Digital Signature Scope (same deferral pattern)

# Review

Revisit this decision when any trigger listed under *Decision* occurs, or at
the latest when the first production deployment to an ERP-dependent
organization is planned.

# Status

Accepted — 2026-09-18