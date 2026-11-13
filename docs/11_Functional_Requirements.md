# Functional Requirements

**Project:** Enterprise Contract Lifecycle Management System (ECLMS)

**Document ID:** FR

**Status:** Baseline

**Date:** 2026-08-28

---

## 1. Purpose and status of this document

This document was empty until 2026-08-28 while **13 other documents traced to
it** and `docs/27_Traceability.md:122` declared that "No requirement is allowed
to remain unimplemented". The requirements layer of the project did not exist.

It is therefore written **backwards from the working system**: every requirement
below describes behaviour that is implemented and tested, or is explicitly marked
as not implemented. That is the honest starting point. Requirements added from
here on should be written before the code, per Constitution Article II.

### Identifier format

`FR-NNNN`, per `meta/Identification_Standard.md`. Numbers are permanent: a
withdrawn requirement is marked `Withdrawn`, never reused.

### Status values

| Status | Meaning |
|---|---|
| `Implemented` | Behaviour exists and has automated test coverage |
| `Partial` | Behaviour exists with a stated gap |
| `Not implemented` | Specified, no code; carries a roadmap reference |

### Traceability

Each requirement names the module that owns it and the primary test that proves
it. Where a requirement has no test, that is stated rather than hidden.

---

## 2. Identity and Access (`identity`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0001 | A user shall authenticate with a username and password and receive a bearer token. | Implemented | `identity/interfaces/routes.py:66`; `test_api.py` |
| FR-0002 | Passwords shall be stored only as a salted one-way hash. | Implemented | bcrypt, `auth_service.py:23`; `test_security.py` |
| FR-0003 | An authenticated user shall retrieve their own profile, organization, and roles. | Implemented | `GET /identity/auth/me`; `test_api.py` |
| FR-0004 | An invalid credential shall not reveal whether the username exists. | Implemented | `test_api.py` (bad-credential path) |
| FR-0005 | An administrator shall provision a user with a role and an organization. | Implemented | `POST /identity/users` guarded by `user.manage`; `test_phase1_rbac.py` |
| FR-0006 | A duplicate username shall be rejected. | Implemented | `test_phase1_rbac.py` |
| FR-0007 | The system shall support authentication against an external OIDC provider. | Implemented | `auth_service.py` - state signed, nonce validated, id_token verified via JWKS; `test_oidc.py` |
| FR-0008 | Access tokens shall expire. | Implemented | 60-minute default, `settings.py` |
| FR-0009 | A token shall be revocable before expiry. | Implemented | Access tokens carry a `jti`; persisted refresh tokens are rotated and revocable; logout revokes the presented refresh token — roadmap item 9.1 |
| FR-0010 | A deactivated user shall be unable to authenticate. | Partial | `is_active` is enforced at login; an already-issued access token remains valid until its short expiry window; refresh-token revocation prevents renewal |

## 3. Authorization (`identity`, `api`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0020 | Every endpoint except a defined public set shall require authentication. | Implemented | `test_phase69_hardening.py::test_every_route_is_authenticated_or_explicitly_public` |
| FR-0021 | Capabilities shall be expressed as named permissions and granted through roles. | Implemented | 16 permissions, 3 roles, `infrastructure/database/seed.py` |
| FR-0022 | A request lacking the required permission shall be refused. | Implemented | `require_permission`; 8 FORBIDDEN assertions across the suite |
| FR-0023 | An administrator shall adjust the permissions attached to a role. | Implemented | `PUT /identity/roles/{role}/permissions`; `frontend/src/pages/admin/RolesPanel.tsx` (all 6 roles). UI verified by `e2e/admin.spec.ts`. |
| FR-0024 | An administrator shall grant or deny a permission to an individual user, overriding their role. | Partial | `user_permission_overrides` + `PUT /identity/users/{id}/permissions`. Backend implemented; **the individual-override editor is not yet wired into the Admin workspace UI** (see FR-0026). |
| FR-0027 | An administrator shall manage the full user lifecycle: provision, edit details, reset password, toggle status, assign roles. | Implemented | `frontend/src/pages/admin/UsersPanel.tsx`; `e2e/admin.spec.ts`. |
| FR-0028 | An administrator shall initiate tenant offboarding, complete the archive, toggle legal hold, trigger purge, view status, and export data as CSV. | Implemented | `frontend/src/pages/admin/OffboardingPanel.tsx`; `e2e/admin.spec.ts`. |
| FR-0025 | Attribute-based policies shall be evaluable in addition to role checks. | Partial | `api/abac.py` engine exists; one policy is registered and one route consults it. Effectively a demonstration. |
| FR-0026 | The role model shall cover the organization's business roles. | Not implemented | `docs/07_Roles.md` defines 12 business roles; 3 are seeded. `LEGAL`/`FINANCE` exist as reviewer roles but not as RBAC roles — roadmap item 12.4 |

## 4. Tenancy (cross-cutting, ADR-007)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0030 | Every record shall belong to exactly one organization. | Implemented | `organization_id` on all tenant-owned tables |
| FR-0031 | The acting organization shall be derived from the authenticated principal and never from request input. | Implemented | `api/security.py:40`; ADR-007 |
| FR-0032 | A read or write addressed to another organization's record shall be indistinguishable from a read of a non-existent record. | Implemented | `NotFoundError`, not `ForbiddenError`; `test_phase1_org_scoping.py` |
| FR-0033 | A list operation shall return only the calling organization's records. | Implemented | `test_phase1_org_scoping.py`, `test_reporting.py` |
| FR-0034 | The audit trail shall be scoped by organization. | Implemented | Migration `d9e0f1a2b3c4`; `test_phase69_hardening.py`. **Was a cross-tenant disclosure before 2026-08-28.** |
| FR-0035 | System-wide sweeps shall not mutate another organization's records on behalf of an HTTP caller. | Implemented | HTTP sweep routes pass the authenticated organization; scheduler-only global sweeps use a distributed lock and have no HTTP caller context — roadmap item 8.6 |

## 5. Contract Lifecycle (`contracts`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0040 | A user shall create a contract with a title, reference number, and counterparty. | Implemented | `POST /contracts`; `test_api.py` |
| FR-0041 | A contract shall hold a state from a defined set and change state only along permitted transitions. | Implemented | 10 states, `domain/contract.py:64`; `test_contract_lifecycle.py` |
| FR-0042 | An impermissible state transition shall be refused and the contract left unchanged. | Implemented | `test_contract_lifecycle.py` |
| FR-0043 | Editing a contract's content shall create a new version rather than overwrite the previous one. | Implemented | `contract_versions`; `test_phase1_persistence.py` |
| FR-0044 | Exactly one version of a contract shall be the active version. | Implemented | `contract_repository.py:115-154` |
| FR-0045 | A contract shall be composable from articles, sub-articles, and notes. | Implemented | `domain/structure.py`; `test_contract_rich_text.py` |
| FR-0046 | Article numbering shall derive from position, so inserting an article renumbers those following it. | Implemented | `test_contract_rich_text.py::test_inserting_an_article_renumbers_following_siblings` |
| FR-0047 | Contract text shall accept basic rich formatting, and stored markup shall not be capable of executing script. | Implemented | `domain/rich_text.py`; 21 sanitizer tests. The client-side editor still transmits unsanitized markup — roadmap item 10.13 |
| FR-0048 | A contract shall be creatable from an approved template with the template's required commercial fields enforced. | Implemented | `POST /contracts/from-template`; `test_phase6_from_template.py` |
| FR-0049 | A contract shall record which template it came from and the values supplied. | Implemented | `template_key`, `template_fields`; migration `b7c8d9e0f1a2` |
| FR-0050 | A contract shall be taggable for retrieval. | Implemented | Migration `a6b7c8d9e0f1` |
| FR-0051 | A contract shall be exportable as DOCX and as PDF. | Implemented | `export_service.py`; `test_contract_export.py` |
| FR-0052 | An export shall apply the organization's letterhead when one is configured, and succeed when none is. | Implemented | `test_contract_export.py::test_docx_export_is_template_independent` |
| FR-0053 | An administrator shall upload an organization Word template. | Implemented | `POST /contracts/templates/upload` |
| FR-0054 | A contract shall support amendment, renewal, and archival as distinct operations. | Not implemented | The states exist and the sequence diagrams exist; there is no code — roadmap item 12.1 |

## 6. Review and Approval (`contracts`, `workflow`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0060 | A contract shall be sent for independent review by more than one role at once. | Implemented | Parallel LEGAL/FINANCE assignments; `test_phase6_review_assignments.py` |
| FR-0061 | Each review assignment shall carry a deadline derived from the contract's template. | Implemented | `DEFAULT_REVIEW_SLA_HOURS`, per-template overrides |
| FR-0062 | An assignment shall report whether it is within, approaching, or past its deadline. | Implemented | `sla_state`; `test_phase6_review_assignments.py` |
| FR-0063 | A reviewer shall submit a comment, suggested text, or a rejection reason, and shall not edit the official version. | Implemented | `POST /contracts/{id}/feedback` |
| FR-0064 | Feedback shall target the current official version and be refused against a superseded one. | Implemented | `review_service.py:98` |
| FR-0065 | Only the contract manager shall merge accepted feedback, producing a new official version. | Implemented | `POST /contracts/{id}/feedback/{fid}/merge`; `test_phase6_merge.py` |
| FR-0066 | Merging shall cancel open assignments that target the superseded version. | Implemented | `cancel_stale_open_assignments`; `test_phase6_review_assignments.py` |
| FR-0067 | Accepting or rejecting feedback shall be possible only within the owning organization. | Implemented | `test_phase69_hardening.py::test_feedback_decision_is_org_scoped`. **Was a cross-tenant write before 2026-08-28.** |
| FR-0068 | A reviewer shall see a queue of assignments awaiting them across all contracts. | Implemented | `GET /contracts/review-queue` |
| FR-0069 | An approval workflow shall execute steps in sequence, each assigned to a role. | Implemented | `test_phase1_workflow.py` |
| FR-0070 | A workflow shall support steps that run concurrently, all of which must decide before the workflow advances. | Implemented | `test_phase2_workflow.py` |
| FR-0071 | A workflow step shall be skippable when a stated condition evaluates false. | Implemented | `condition_evaluator.py`; `test_condition_evaluator.py` |
| FR-0072 | Condition expressions shall not be able to execute arbitrary code. | Implemented | `simpleeval` with an allow-list; 9 tests including arbitrary-code rejection |
| FR-0073 | A workflow shall be pausable and resumable. | Implemented | `test_phase2_workflow.py` |
| FR-0074 | A step shall be delegable to another user. | Implemented | `test_phase2_workflow.py` |
| FR-0075 | A step past its deadline shall escalate to a defined role. | Implemented | `test_phase2_workflow.py`, `test_executive_workflow.py` |
| FR-0076 | Only a user holding the step's assigned role shall decide that step. | Implemented | `test_phase1_workflow.py` (FORBIDDEN) |
| FR-0077 | A contract shall not have two concurrent workflows. | Implemented | CONFLICT; `test_phase1_workflow.py` |
| FR-0078 | A decision on a completed workflow shall be refused. | Implemented | `test_phase1_workflow.py` |
| FR-0079 | Approval routing shall vary by contract value and risk. | Not implemented | Remaining Phase 6 slice — roadmap item 12 |

## 7. Documents (`documents`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0090 | A user shall attach a file to a contract. | Implemented | `POST /documents/upload`; `test_phase1_persistence.py` |
| FR-0091 | An attachment shall be versioned and each version content-hashed. | Implemented | `document_versions.content_hash` |
| FR-0092 | A stored document shall be retrievable by an authorized user of the owning organization. | Implemented | `test_phase1_org_scoping.py` |
| FR-0093 | Storage shall be either a local filesystem or an S3-compatible object store, selected by configuration. | Implemented | `test_storage_s3.py` |
| FR-0094 | An upload shall be validated for type and size before being stored. | Implemented | Document and template routes enforce configured type/size limits; organization limits cannot exceed the deployment ceiling |

## 8. Obligations and Finances (`obligations`, `finances`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0100 | An obligation shall be recordable against a contract with a due date and an owner. | Implemented | `test_obligations.py` |
| FR-0101 | An obligation shall be completable or cancellable, and a cancelled obligation shall not be completable. | Implemented | `test_obligations.py` |
| FR-0102 | An obligation past its due date shall be marked overdue. | Implemented | `sweep_overdue`; `test_obligations.py` |
| FR-0103 | A financial commitment shall be recordable against a contract with an amount and currency. | Implemented | `test_finances.py` |
| FR-0104 | A commitment shall carry a schedule of payments. | Implemented | `test_finances.py` |
| FR-0105 | A payment shall be markable paid or cancellable. | Implemented | `test_finances.py` |
| FR-0106 | A payment past its due date shall be marked overdue. | Implemented | `sweep_overdue`; `test_finances.py` |
| FR-0107 | Overdue detection shall run automatically without operator action. | Not implemented | Only the workflow escalation sweep is scheduled; the finance and obligation sweeps are manual endpoints, so their events never fire on their own — roadmap item 8.6 |
| FR-0108 | A guarantee (bid bond, performance bond, advance payment, warranty) shall be recordable against a contract. | Implemented | `contract_guarantees`; `test_phase6_guarantees.py` |
| FR-0109 | A guarantee approaching expiry or overdue for release shall be reported as a warning. | Implemented | `GET /contracts/guarantees/warnings`; `test_phase6_guarantees.py` |

## 9. Notifications and Delivery (`notifications`, `integration`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0120 | A significant domain event shall raise an in-application notification for the relevant audience. | Implemented | `NotificationService.ROUTES`; `test_notifications.py` |
| FR-0121 | A user shall mark a notification read, individually or all at once. | Implemented | `test_notifications.py` |
| FR-0122 | An administrator shall register a webhook for an event type or for all events. | Implemented | `test_notifications.py` |
| FR-0123 | A webhook request shall be signed so the receiver can verify authenticity. | Partial | HMAC-SHA256, `X-ECLMS-Signature`; `test_integration.py`. No timestamp in the signed payload, so signatures are replayable. |
| FR-0124 | A failed webhook delivery shall be retried with increasing delay, and the outcome recorded. | Implemented | 3 attempts, 0.5→8s; `test_integration.py` |
| FR-0125 | Delivery history shall be inspectable per webhook. | Implemented | `GET /notifications/webhooks/{id}/deliveries` |
| FR-0126 | Notifications shall be deliverable by email to a role audience. | Implemented | `test_email.py` |
| FR-0127 | Notifications shall be deliverable by SMS. | Implemented | `test_new_features.py` |
| FR-0128 | A failed email or SMS shall be retried. | Not implemented | One attempt only; outcome recorded |

## 10. Audit (`audit`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0140 | Every domain event shall be recorded as an audit entry. | Implemented | `bus.subscribe_all`; `test_phase1_persistence.py` |
| FR-0141 | An audit entry shall record what happened, to which entity, by whom, and when. | Implemented | `audit_events` |
| FR-0142 | Audit entries shall not be modifiable or deletable. | Implemented | Migration `g4h5i6j7k8l9` creates `enforce_audit_immutability()` trigger function + `audit_events_immutability` BEFORE UPDATE OR DELETE trigger on PostgreSQL; verified live (`SELECT tgname FROM pg_trigger`). **Was convention-only before 2026-08-28.** |
| FR-0143 | The audit trail shall be exportable. | Implemented | `GET /audit/export.csv` |
| FR-0144 | Authentication and authorization events shall be audited. | Implemented | `identity.login`, `login_failed`, `user_created`, `role_assigned`, `permission_changed`, and `authz_denied` events are published and recorded; `test_phase9_identity_audit.py` |
| FR-0145 | A configuration change affecting security shall be audited. | Partial | LLM settings emit `config.llm_settings_updated` as of 2026-08-28; other configuration is process-level and not audited |

## 11. Reporting and Intelligence (`reporting`, `intelligence`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0160 | The system shall report portfolio state, financial exposure, and obligation status for the calling organization. | Implemented | `GET /reporting/overview`; `test_reporting.py` |
| FR-0161 | The system shall report trends over a fixed set of months. | Implemented | `GET /reporting/trends`; `test_reporting.py` |
| FR-0162 | Report data shall be exportable as CSV. | Implemented | `GET /reporting/export.csv` |
| FR-0163 | A contract shall receive a risk assessment derived from its state, financial position, and obligations. | Implemented | `test_intelligence.py` |
| FR-0164 | Clauses shall be identifiable within contract text. | Implemented | `test_intelligence.py` |
| FR-0165 | Contracts shall be searchable by meaning, not only by exact term. | Implemented | `test_intelligence.py`. The index is per-process, bounded at 10,000 documents, and evicts the oldest entry when full. |
| FR-0166 | The system shall raise forward-looking alerts from contract, financial, and obligation data. | Implemented | `GET /intelligence/alerts`. Capped at `MAX_ALERTS=100`; horizon bounded to 365 days. |
| FR-0167 | A contract shall be reviewable for risk without any external service call. | Implemented | Rule-based provider is the default; `test_intelligence.py` |
| FR-0168 | An external language model shall be usable for review when configured. | Partial | `LlmReviewProvider`. A provider failure currently yields zero findings and a `LOW` overall rating, which is indistinguishable from a clean contract — roadmap item 12.6 |
| FR-0169 | The language-model credential shall not be readable through the API. | Implemented | Write-only with a masked hint; `test_phase69_hardening.py`. **Was readable without authentication before 2026-08-28.** |

## 12. Data Import (`data_import`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0180 | Contracts, obligations, and commitments shall be importable in bulk from CSV. | Implemented | `test_new_features.py`, `test_api.py` |
| FR-0181 | A row that fails validation shall be reported without aborting the remaining rows. | Implemented | `test_new_features.py` |
| FR-0182 | An import shall require a dedicated permission. | Implemented | `data.import` |

## 13. External Systems (`integration`)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0190 | The system shall present a registry of external connectors and their configuration state. | Implemented | `GET /integration/connectors` |
| FR-0191 | A connector run shall be recorded whether or not data was transmitted. | Implemented | `connector_syncs`; `test_new_features.py` |
| FR-0192 | At least one production ERP or accounting integration shall exist with authentication, idempotency, retry, and reconciliation. | Partial | Connector transport now uses typed payloads, bounded retries, redirect blocking, and deterministic snapshot idempotency keys; production authentication, a deployed connector, and reconciliation remain open — roadmap item 12.2 |
| FR-0193 | Contracts shall be executable with a legally binding electronic signature. | Not implemented | Explicitly deferred by ADR-006 |

## 14. Platform and Operations (cross-cutting)

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| FR-0200 | Every response shall use one envelope carrying success, data, error, and a correlation identifier. | Implemented | `shared/contracts` |
| FR-0201 | A failure response shall carry an HTTP status matching the failure class. | Implemented | Redundant try/except handlers removed in Phase 8.7; global error handler returns proper 4xx/5xx status codes; `test_api.py`, `test_phase6_from_template.py` |
| FR-0202 | A request shall be traceable from its response to the log entries it produced. | Implemented | `X-Trace-Id`; `test_api.py` |
| FR-0203 | The system shall expose readiness and operational metrics. | Implemented | `/health` and `/metrics` exist; metrics carry route and method labels, so per-endpoint behaviour is observable; `test_metrics.py` |
| FR-0204 | A list endpoint shall bound the number of records returned. | Implemented | All public list routes clamp at 200 and return `total`; internal callers (export, connectors) use 50,000 ceilings. |
| FR-0205 | The database schema shall be versioned and migratable forward and backward. | Implemented | 16 migrations, single head, round-trip verified in CI |
| FR-0206 | Configuration shall come from the environment, and a misconfigured production deployment shall refuse to start. | Implemented | `test_hardening.py`, `test_phase69_hardening.py` |
| FR-0207 | A known-credential account shall not exist outside development. | Implemented | `test_phase69_hardening.py`. **Was created in every environment before 2026-08-28.** |
| FR-0208 | Data shall be recoverable from backup. | Partial | Backup and restore scripts exist and are documented; a recurring production restore drill and evidence retention remain operational requirements |
| FR-0209 | Traffic shall be encrypted in transit. | Implemented for the deployable proxy path | nginx terminates TLS on 443, redirects port 80, validates mounted certificate/key material, and emits HSTS from the HTTPS server; replace development certificates before exposure |
| FR-0210 | The interface shall be available in Persian with right-to-left layout. | Implemented | `react-i18next` + `i18next-browser-languagedetector`; `en.json` + `fa.json` locales; `useDirection()` hook sets `document.dir`/`document.lang`; `LanguageSwitcher` component in header; all new pages (Contracts, Workflows, Users, Notifications, Audit, Reporting, Intelligence, Admin workspace) wired with `t()` calls. |
| FR-0211 | The interface shall meet WCAG 2.1 AA. | Not implemented | 4 ARIA labels, no `htmlFor` associations outside the settings dialog, no keyboard navigation — roadmap item 10.10 |
| FR-0212 | Each contract article shall be independently reviewable by the AI reviewer with the full contract as context. | Implemented | `POST /intelligence/review/{id}/article`; `test_ai_review.py` |
| FR-0213 | Applying an AI suggestion shall create a new immutable version and never modify the previous one. | Implemented | `POST /intelligence/apply-suggestion/{id}`; immutability asserted in `test_apply_suggestion_creates_new_version_with_metadata_and_audit` |
| FR-0214 | Each applied AI suggestion shall record the approving user, timestamp, reason, and finding in the audit trail and in version metadata. | Implemented | `contract.ai_suggestion_applied` audit event + `contract_versions.ai_metadata_json` (migration `a8b9c0d1e2f3`); `test_apply_suggestion_creates_new_version_with_metadata_and_audit` |
| FR-0215 | An AI suggestion shall be applied only after the user reviews an exact before/after diff, and a stale review shall be rejected. | Implemented | Apply button disabled until the diff preview is expanded (`ArticleReviewPanel`); stale-text apply returns 409 — `test_stale_suggestion_is_rejected_not_applied` |
| FR-0216 | Any version of a contract shall be comparable, word by word and colour-coded, with any other version. | Partial | `GET /intelligence/diff/{id}/{a}/{b}` and the per-article Advanced diff (red = before AI, green = after) exist; a full version-picker UI across all versions is pending — roadmap item 12.7 |
| FR-0217 | An operator shall be able to configure and select among one or more named LLM reviewer profiles without committing secrets. | Implemented | `PATCH /config/llm-settings` accepts named `profiles` + `active_llm_profile`; keys write-only (masked hints); persisted in gitignored `var/storage/.llm-settings.json`; `test_llm_persistence.py` + `test_llm_profiles_are_added_switched_and_keys_never_disclosed`. LLM keys are never returned by the API or stored in the repository. — roadmap item 12.8 |

---

## 15. Summary

| Status | Count |
|---|---|
| Implemented | 77 |
| Partial | 18 |
| Not implemented | 17 |
| **Total** | **112** |

The seventeen `Not implemented` entries are the real backlog. Nine of them are
already release gates in `quality/Release_Readiness.md`; the rest carry a
roadmap reference in `docs/29_Remediation_Roadmap.md`.

## 16. Related documents

- `docs/12_Non_Functional_Requirements.md` — quality attributes
- `docs/13_Business_Rules.md` — invariants the requirements must respect
- `docs/29_Remediation_Roadmap.md` — the phased plan closing the gaps above
- `architecture/ADR/` — ADR-006 (signatures deferred), ADR-007 (tenancy),
  ADR-008 (error envelope)
- `quality/Release_Readiness.md` — the gate these requirements feed
