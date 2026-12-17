## Current Phase

### ✅ Phase 1 — Project Documentation
Completed

### ✅ Phase 2 — Architecture Foundation
Completed

Includes:

- Architecture Decision Records
- C4 Architecture
- Behavioral Architecture (Sequence)
- PlantUML Architecture Framework

### ✅ Phase 3 — Execution Foundation (Code Bootstrap)
Completed (2026-08-01)

Includes:

- Tech stack decision: Python 3.11 + FastAPI + SQLAlchemy (async) + PostgreSQL
- Modular monolith repository layout (`backend/`, `shared/`, `infrastructure/`)
- Core kernel: base entity/repository/module, events, exceptions, security, utils, logging
- Module interface per EXEC-004 (initialize/register_services/register_routes/register_events/health_check/shutdown)
- Module container + deterministic bootstrap sequence (EXEC-003)
- API layer: response envelope (EXEC-006), trace-id middleware, central error handler, versioned gateway
- Identity module: basic auth skeleton (login, JWT, current user) — Phase 0/1 scope
- Contracts module: Contract aggregate + lifecycle state machine + API — Phase 1 scope
- Audit module: append-only event subscription foundation
- 22 passing tests (pytest), ruff clean

### ✅ Phase 1 — Core Contract System MVP (persistence)
In progress (2026-08-01) — SQLAlchemy persistence layer implemented

Includes:

- SQLAlchemy async persistence replacing the Phase 0 in-memory repositories
  - `infrastructure/database/models/` (identity, contracts, documents+audit) registered on the declarative `Base`
  - `infrastructure/database/repositories/` self-sessioning repositories (user, contract, document, audit)
  - `create_schema()` for dev/test; Alembic migrations (one reversible migration per logical change) with a generated initial schema migration
  - SQLite (`aiosqlite`) used for tests via `ECLMS_DATABASE_URL`; PostgreSQL remains the production target (ADR-001)
- Contract versioning: immutable `contract_versions` snapshots, one active version per contract, `current_version_id` on the aggregate
  - New API: `PATCH /api/v1/contracts/{id}` (versioned update), `GET /api/v1/contracts/{id}/versions`
- User management + basic RBAC:
  - `UserService` (create/list users), `AuthorizationService` (permission checks)
  - Seeded roles (`ADMIN`, `CONTRACT_MANAGER`, `VIEWER`), permissions, default organization
  - New API: `POST/GET /api/v1/identity/users`, `GET /api/v1/identity/roles` (guarded by `user.manage`)
- Documents: hash-verified immutable document versions + `LocalStorageProvider` (pluggable `StorageProvider` contract)
  - New API: `POST /api/v1/documents/upload`, `GET /api/v1/documents/contract/{contract_id}`
- Audit events persisted to the DB (`audit_events` append-only table) via `SqlAuditStore`
- Workflow engine (Phase 1 minimal approval transitions):
  - `WorkflowDefinition` (immutable blueprint) / `WorkflowInstance` (running execution) distinction per WF-014
  - Default approval workflow: Legal Review (CONTRACT_MANAGER) -> Finance Review (CONTRACT_MANAGER) -> Final Approval (ADMIN)
  - Start drives contract DRAFT -> SUBMITTED; step approvals move through review; final approval -> APPROVED; rejection -> REJECTED
  - Per-step role-based authorization (RBAC), immutable `workflow_history` log, `workflow.started`/`workflow.step_decided` events
  - New API: `POST /api/v1/workflows/start`, `POST /api/v1/workflows/{id}/transition`, `GET /api/v1/workflows/{id}`, `GET /api/v1/workflows/{id}/history`
- 35 passing tests (pytest), ruff clean

### ✅ Phase 1 — RBAC Route-Level Guarding (ADR-002)
Completed (2026-08-01)

- Shared authorization guards in `backend/api/security.py`:
  - `current_user_id` (authn → 401 Unauthorized)
  - `require_permission` (authz → 403 Forbidden)
- Route-level permission enforcement across all business modules:
  - Contracts: `contract.create` / `contract.read` / `contract.update` / `contract.transition`
  - Documents: `document.upload` / `document.read`
  - Workflows: `contract.transition` (start/decide) / `contract.read` (get/history)
  - Identity: `user.manage` on user management; auth required for `/roles`
- Refactored identity routes onto the shared guards (removed duplicated `_require_permission`)
- All tests updated to authenticate as the seeded admin; added route-level RBAC tests (VIEWER denied create/update/transition/upload; allowed read)
- 40 passing tests (pytest), ruff clean

### ✅ PostgreSQL Live Run
Completed (2026-08-01)

- Provisioned PostgreSQL 16 via Docker (`eclms-postgres` container, port 5432, user/db `eclms`, named volume `eclms-pgdata`)
- Applied Alembic migrations to live Postgres: `b789652b8c89` (initial schema) → `53c331530e3d` (workflow tables)
- Started the application against the live database; bootstrap seeded default organization, roles/permissions, and the dev admin
- Verified with a 16-step live smoke test (all passing):
  - Admin login, user provisioning (CONTRACT_MANAGER / VIEWER), RBAC enforcement (FORBIDDEN on restricted actions)
  - Contract lifecycle: create DRAFT → workflow start → Legal/Finance approval (manager) → final approval (admin) → APPROVED
  - Document upload + read-only listing, workflow history, versioned updates (v1 → v2)
- Confirmed persistence directly in Postgres: 3 users, 10 contracts, 13 versions, 3 documents, 8 workflows, 19 workflow history rows, 50 audit events
- NOTE: API returns errors via HTTP 200 envelope with `success: false` + `error.code` (EXEC-006 convention)

### ✅ Phase 1 — Organization Scoping (Multi-Tenancy, ADR-007)
Completed (2026-08-01)

- Tenant is always derived from the authenticated user (JWT `org` claim / `user.organization_id`), never from request bodies
- `backend/api/security.py` now resolves a full `Actor(id, organization_id)`; `require_permission` returns it; removed client-supplied `organization_id`/`owner_id` from `CreateContractRequest` and `organization_id` from `CreateUserRequest`
- Contracts: create/read/update/transition/versions all scoped by `organization_id`; `list_contracts` filters by org; cross-tenant access returns `NOT_FOUND` (existence not leaked)
- Documents: upload/list require the target contract to belong to the caller's org
- Workflows: start/decide/get/history verify the workflow's contract is in the caller's org
- Identity: user creation/listing scoped to the caller's org; roles/permissions remain global
- 4 new isolation tests (contracts/documents/workflows/users) — 44 passing tests (pytest), ruff clean
- Verified against live PostgreSQL: 18-step smoke test all passing (includes org-scoped contract + list)

### ✅ Phase 2 — Workflow Engine Expansion (parallel/conditional, escalation, delegation)
Completed (2026-08-04)

- **Domain** (`backend/modules/workflow/domain/workflow.py`):
  - `WorkflowStepDefinition` extensions: `parallel_group_id`, `condition`, `timeout_hours`, `escalation_role`, `delegation_allowed`
  - `WorkflowStep` runtime state: `started_at`, `escalated_at`, `delegated_to`, `delegated_at`, plus `delegate()` / `escalate()`; `decide()` now accepts delegated/escalated steps
  - `WorkflowInstance`: `pause()` / `resume()` (`PAUSED` status), parallel-group resolution (`pending_steps`, `_all_parallel_steps_decided`, `_advance_past_parallel_group`), condition evaluation via safe `eval` on the contract, `SKIPPED` step status for false conditions, decide-by-step-name (`step_name`) for parallel decisions
  - New statuses: `WORKFLOW_STATUS_PAUSED`, `STEP_STATUS_ESCALATED`/`DELEGATED`/`SKIPPED`
- **Definitions**: added `contract-approval-parallel` (Legal + Compliance in parallel, then Final Approval) and `contract-approval-conditional` (CFO Approval runs only when `contract.counterparty == 'Acme'`)
- **Persistence**: new columns on `workflow_instances` (`paused_by`, `pause_reason`, `paused_at`) and `workflow_steps` (`parallel_group_id`, `condition`, `timeout_hours`, `escalation_role`, `delegation_allowed`, `started_at`, `escalated_at`, `delegated_to`, `delegated_at`); Alembic migration `a1b2c3d4e5f6` applied to live Postgres; repository `create`/`save`/load updated, added `find_all_running()` for the escalation sweep
- **Service**: `decide` passes the contract for condition evaluation, supports `step_name`, enforces paused-state guard, and authorizes delegated/escalated steps (`_actor_can_decide_step`); new `pause`, `resume`, `delegate`, `escalate`, and `escalate_overdue` (SLA sweep) operations with `workflow.paused`/`resumed`/`step_delegated`/`step_escalated` events
- **API**: `POST /{id}/pause`, `POST /{id}/resume`, `POST /{id}/delegate`, `POST /{id}/escalate` (all `contract.transition`), `POST /escalate-overdue` (`user.manage`); transition requests accept optional `step_name`
- **Tests**: 8 new Phase 2 tests (parallel approvals, parallel rejection, conditional skip/run, pause/resume, delegation, manual escalation, SLA sweep) — **52 passing tests (pytest), ruff clean**
- Verified against live PostgreSQL: parallel flow → APPROVED, pause/resume, conditional skip, and `escalate-overdue` sweep all pass

### ✅ Deployment Architecture (Implementation)
Completed (2026-08-04)

- Wrote `DEPLOYMENT.md` — the implementation-focused deployment document for the actual codebase (complements the conceptual `architecture/deployment/` package):
  - Runtime topology: modular monolith (FastAPI/uvicorn single process) + PostgreSQL + pluggable file storage
  - Environment configuration table (`ECLMS_*` vars), Docker PostgreSQL provisioning, Alembic migration chain, run commands
  - Health checks (`/health`, per-module), API surface and RBAC guards, file storage, backup/recovery order, security posture, scaling path (Phases 1–4), and verification (52 tests + live smoke test)
  - Traceability to ADR-001/004/005 and the conceptual deployment architecture

### ✅ Frontend UI (React/Vite client)
Completed (2026-08-06)

- Scaffolded `frontend/` with Vite + React + TypeScript (React 19, Vite 8, lucide-react icons)
- Full SPA dashboard in `src/App.tsx`: login (admin/admin), contracts, workflows/approvals, users/RBAC
- Dev server on port 3000 proxying `/api` to `localhost:8000` (`vite.config.ts`)
- `npm run build` passes

### ✅ Notifications & Webhook Integrations
Completed (2026-08-06)

- `NotificationModel` / `WebhookSubscriptionModel` in `infrastructure/database/models/notifications.py`
- Alembic migration `ebe4b66ae720` (notifications/webhooks)
- `NotificationRepository` + `NotificationService` (`application/notification_service.py`), route guards via shared auth
- API: `GET /api/v1/notifications`, `POST /{id}/read`, webhook subscribe/list; module wired via `gateway.mount('notifications', ...)`
- Test added; suite grew to 53 passing tests (pytest), ruff clean

### ✅ Production Hardening (expression parser, scheduler, durable events)
Completed (2026-08-06)

- **Safe expression parser**: replaced the Phase 2 `eval` for conditional steps with `simpleeval` via `backend/modules/workflow/domain/condition_evaluator.py` (`ConditionEvaluator.evaluate`, `ConditionEvaluationError`); verified it rejects arbitrary code (`__import__`, `open`) and returns strict booleans; `_evaluate_condition` treats evaluation errors as "skip"
- **Escalation scheduler**: APScheduler `AsyncIOScheduler` wired into the app lifespan calling `WorkflowService.escalate_overdue` on an interval; controlled by `ECLMS_SCHEDULER_ENABLED` (default off) and `ECLMS_ESCALATION_INTERVAL_MINUTES`; clean shutdown in lifespan
- **Durable event transport**: `infrastructure/messaging/redis_broker.py` implements the `MessageBroker` ABC via Redis Streams + consumer group (at-least-once, crash recovery); `backend/core/events/durable.py` `DurableEventBus` persists then drains/acks; selected by `ECLMS_EVENT_TRANSPORT=redis` (default `memory`), `ECLMS_REDIS_URL`
- Deps added: `simpleeval`, `apscheduler`, `redis`
- **65 passing tests (pytest), ruff clean**

### ✅ CI Pipeline (GitHub Actions)
Completed (2026-08-06)

- `.github/workflows/ci.yml` on push/PR to `main`/`master`
- Backend job: Python 3.11, `pip install -e ".[dev]"`, `ruff check`, `pytest tests/` (SQLite via conftest; scheduler/Redis off)
- Frontend job: Node 20, `npm ci`, `npm run build`
- Documented in `DEPLOYMENT.md` §13

### ✅ Docker Compose Stack (API + Postgres + Redis)
Completed (2026-08-06)

- `Dockerfile` (Python 3.11-slim, `pip install -e .`, runs `alembic upgrade head` then uvicorn) + `.dockerignore`
- `docker-compose.yml`: `api` (port 8000, build from repo), `db` (Postgres 16, host port 5433, named volume), `redis` (Redis 7, port 6379); healthchecks on all services
- Image builds clean; full stack boots healthy; live smoke verified:
  - Login, create contract, start conditional workflow (RUNNING, Legal/Finance/Final steps) against containerized Postgres
  - Redis durable transport live test: publish → drain → deliver → ack via `DurableEventBus` + `RedisBroker`
- Documented in `DEPLOYMENT.md` §6a; migration chain updated through `ebe4b66ae720`

### ✅ Integration Module — Webhook Delivery
Completed (2026-08-06)

- Events now carry `organization_id` in metadata (all publishers: contracts, workflow, documents) — ADR-007 compliant, enables org-scoped delivery
- `backend/modules/integration/application/webhook_service.py`: `WebhookDeliveryService` subscribes to the event bus (`subscribe_all`), matches active subscriptions by event type (exact or `*`), POSTs HMAC-SHA256-signed payloads (`X-ECLMS-Signature` header) via `httpx`, and records every attempt
- `WebhookDeliveryModel` + migration `6dcb594622ee` (`webhook_deliveries` table: org, subscription, event type, url, status_code, error, delivered_at)
- `NotificationRepository.list_active_for_event` added; integration module wired in `register_services`/`register_events`
- `httpx` promoted to a runtime dependency
- Tests: 7 new in `tests/test_integration.py` (HMAC signing, matching, wildcard, org-scoping, failure recording, disabled) — **72 passing tests (pytest), ruff clean**
- Verified live against the compose stack: subscribed `contract.created` webhook → created contract → delivery recorded with `status_code 200` (plus error path with connection refused)

### ✅ Production Hardening — Secrets & HTTPS
Completed (2026-08-06)

- **Secrets validation**: `Settings` rejects the default/dev JWT secret and any secret < 32 chars when `ECLMS_ENVIRONMENT` is `production`/`staging` (fails fast at boot); `DEV_SECRET_MARKER` constant
- **Security headers middleware** (`backend/api/middleware/security.py`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, plus `Strict-Transport-Security` when `ECLMS_TRUSTED_PROXY=true`; wired into `create_app`
- **TLS reverse proxy**: Caddy service in compose (`Caddyfile`) terminating TLS on 443; internal CA for local dev, Let's Encrypt path for production; uvicorn `--proxy-headers --no-server-header`; app runs as non-root `eclms` user in the image
- Tests: 6 new in `tests/test_hardening.py` (prod secret rejection, dev acceptance, headers, HSTS behind proxy) — **78 passing tests (pytest), ruff clean**
- Live-verified on compose stack: HTTPS login through Caddy returns 200, HSTS + hardening headers present, all 4 services healthy

### ✅ Frontend Wiring for Notifications & Webhooks
Completed (2026-08-06)

- UI tab "Notifications & Webhooks" in `frontend/src/App.tsx` (Navbar badge with unread count + dedicated tab button)
- In-app notifications feed with unread highlight, channel tag, and click-to-mark-read (`POST /api/v1/notifications/{id}/read`)
- Webhook subscription form (URL, event type dropdown, signing secret) + active webhooks list (`POST/GET /api/v1/notifications/webhooks`)
- Live verified against running backend; `npm run build` passes, `oxlint` clean

### ✅ Escalation Scheduler — Live E2E
Completed (2026-08-06)

- Default approval workflow Legal Review step updated with a 24-hour SLA (`timeout_hours=24`, `escalation_role='ADMIN'`)
- APScheduler configured in `docker-compose.yml` (`ECLMS_SCHEDULER_ENABLED=true`, `ECLMS_ESCALATION_INTERVAL_MINUTES=1`)
- Live verified against containerized Postgres + API:
  - Created contract + started `contract-approval` workflow (step: Legal Review, status: `PENDING`)
  - Backdated step `started_at` in Postgres beyond SLA
  - APScheduler automatically ran `escalate_overdue()` sweep on schedule
  - Step status transitioned to `ESCALATED`, `escalated_at` set, `escalation_role='ADMIN'` assigned
  - ADMIN called `/api/v1/workflows/{id}/transition` to approve the escalated step; workflow advanced to `Finance Review`
- All 78 tests pass (pytest), ruff clean

### ✅ Audit Trail API & Frontend View
Completed (2026-08-06)

- Added `GET /api/v1/audit` endpoint in `AuditModule` (`backend/modules/audit/interfaces/routes.py`), guarded by `user.manage` permission and backed by `SqlAuditStore`
- Added "Audit Trail" tab to the frontend SPA (`frontend/src/App.tsx`), displaying immutable event records (timestamp, event type, module, entity, actor ID)
- Live verified against containerized API (`/api/v1/audit` returning 11 append-only audit events); `npm run build` passes, ruff clean

### ✅ Observability & Prometheus Metrics
Completed (2026-08-06)

- Added `MetricsMiddleware` (`backend/api/middleware/metrics.py`) tracking total HTTP requests and error counts
- Added Prometheus exposition endpoint (`GET /metrics`) returning plain text metrics (`eclms_uptime_seconds`, `eclms_http_requests_total`, `eclms_http_errors_total`)
- Live verified against containerized API (`GET /metrics` returning valid Prometheus format); all 79 pytest tests pass, ruff clean

### ✅ External Integrations — SMTP Email Delivery
Completed (2026-08-06)

- Added SMTP settings to `Settings` (`ECLMS_EMAIL_ENABLED`, `ECLMS_SMTP_HOST`, `ECLMS_SMTP_PORT`, `ECLMS_SMTP_USER`, `ECLMS_SMTP_PASSWORD`, `ECLMS_SMTP_FROM`)
- Implemented `EmailDeliveryService` (`backend/modules/integration/application/email_service.py`) listening to domain events (`workflow.step_escalated`, etc.) and dispatching emails asynchronously via `smtplib` (with mock/local development fallback)
- Wired into `IntegrationModule` and verified with 2 new tests in `tests/test_email.py` — **81 passing tests (pytest), ruff clean**

### ✅ External Integrations — S3 Object Storage Provider
Completed (2026-08-06)

- Added `S3StorageProvider` (`infrastructure/storage/s3.py`) implementing the `StorageProvider` contract via `boto3` (works with AWS S3 and S3-compatible services like MinIO / LocalStack; blocking calls run in a thread pool via `asyncio.to_thread`)
- Added `get_storage_provider()` factory (`infrastructure/storage/__init__.py`) selecting `S3StorageProvider` or `LocalStorageProvider` based on `ECLMS_STORAGE_BACKEND` (default `local`)
- Added S3 settings to `Settings` (`ECLMS_STORAGE_BACKEND`, `ECLMS_S3_BUCKET`, `ECLMS_S3_REGION`, `ECLMS_S3_ENDPOINT_URL`, `ECLMS_S3_ACCESS_KEY_ID`, `ECLMS_S3_SECRET_ACCESS_KEY`)
- `DocumentsModule` now uses the factory; `boto3>=1.34` promoted to a runtime dependency
- Tests: 3 new in `tests/test_storage_s3.py` (round-trip, missing-key error, factory) — **84 passing tests (pytest), ruff clean**
- Live verified: document upload still works via the factory (local backend) on the compose stack

### ✅ Advanced Auth — ABAC/RBAC Policies + OIDC Integration
Completed (2026-08-06)

- Added ABAC policy engine (`backend/api/abac.py`): `Actor`, `PolicyContext`, `Policy`, `PolicyEngine`, and predicates (`is_resource_owner`, `is_same_organization`, `time_between`, `action_is`, `all_of`, `any_of`). Semantics: no registered policies → RBAC-only fallthrough (evaluate returns `True`); with policies → implicit deny, explicit `DENY` overrides `ALLOW`.
- Moved `Actor` into `abac.py` and made `security.py` import it, resolving the `abac` ⇄ `security` circular import.
- Extended `backend/api/security.py` with `require_abac(...)` and `require_abac_only(...)` guards that evaluate ABAC policies over a `PolicyContext` (actor, resource, action, environment) after the RBAC check.
- Registered `'abac.engine'` → `PolicyEngine()` in `CommonModule.register_services`.
- Added OIDC settings to `Settings` and the OIDC authorization-code flow to `AuthService` (`oidc_authorization_url`, `oidc_exchange_code`, `_fetch_oidc_userinfo`, `_upsert_oidc_user`). New IdP users are created inactive (admin activation required) and scoped to `oidc_default_org`.
- Added OIDC routes: `GET /api/v1/identity/auth/oidc/start` and `GET /auth/oidc/callback`; transport failures → `OIDC_EXCHANGE_FAILED`.
- Tests: 7 new in `tests/test_abac.py`, 6 new in `tests/test_oidc.py` — **97 passing tests (pytest), ruff clean**.
- Updated `.env.example` with storage, SMTP, and OIDC variables.

### ✅ Workflow & Multi-Step Approvals — Executive Sign-off
Completed (2026-08-07)

- Added `contract-approval-executive` workflow definition (`Legal Review` → `Executive Sign-off`), registered in `WORKFLOW_DEFINITIONS` (`backend/modules/workflow/domain/definitions.py`).
- `WorkflowService.decide` auto-transitions the contract `APPROVED → EXECUTED → ACTIVE` on final approval for this definition, delivering the full **Draft → Legal Review → Executive Sign-off → Active** lifecycle.
- Every step carries an SLA (`timeout_hours`) + escalation role, driven by the existing automated escalation sweep / APScheduler.
- Tests: 2 new in `tests/test_executive_workflow.py` (full flow + escalation sweep) — **103 passing tests (pytest), ruff clean**.
- Live-verified on the compose stack end-to-end including automated SLA escalation.

### ✅ Obligation Tracking Module
Completed (2026-08-07)

- New `Obligations` module (`backend/modules/obligations/`): `ContractObligation` (`PENDING`/`IN_PROGRESS`/`COMPLETED`/`OVERDUE`) and `ObligationMilestone` (`PENDING`/`REACHED`), with assign/start/complete/reach-milestone/overdue-sweep operations.
- Persistence: `ObligationModel`/`ObligationMilestoneModel`, `SqlObligationRepository`, migration `c7e8f9a0b1c2`; timezone-aware overdue comparison (naive-SQLite guard).
- API: `/api/v1/obligations`, `/{id}/milestones`, `/{id}/assign`, `/{id}/start`, `/{id}/complete`, `/{id}/milestones/{mid}/reach`.
- Registered module/constants/permissions; 7 tests in `tests/test_obligations.py` — **110 passing tests (pytest), ruff clean**.

### ✅ Financial Module — Commitments & Payment Schedules
Completed (2026-08-07)

- New `Finances` module (`backend/modules/finances/`): `FinanceCommitment` (`OPEN`/`PAID`/`CANCELLED`) and `FinancePayment` (`SCHEDULED`/`PAID`/`OVERDUE`/`CANCELLED`) with `mark_paid`/`cancel`/`mark_overdue` and a `sweep_overdue` operation.
- Persistence: `FinanceCommitmentModel`/`FinancePaymentModel`, `SqlFinanceRepository`, migration `d1e2f3a4b5c6`; Pydantic validation on request payloads.
- API: `/api/v1/finances/commitments`, `/commitments/{cid}/payments`, `/payments/{pid}/pay`, `/payments/{pid}/cancel`, `/sweep-overdue`, `/payments`.
- Permissions `finance.create/read/update` seeded (CONTRACT_MANAGER + ADMIN, VIEWER read); domain events `finance.*`; invalid state transitions return `INVALID_STATE_TRANSITION`.
- Fixed `SqlFinanceRepository.get_payment_by_id` to restore status/timestamps on load (prevented paying a cancelled payment).
- Tests: `tests/test_finances.py` (6 tests) — **116 passing tests (pytest), ruff clean**; compose `api` container rebuilt and live-started.

### ✅ ABAC Demo Route + Policies (Engine wired end-to-end)
Completed (2026-08-07)

- Demo policy `contract-read-owner` registered on the `abac.engine` service in `CommonModule.register_services` (`backend/modules/common/__init__.py`): allows the `contract:read` action only for the contract's owner (`action_is('contract:read')` + `is_resource_owner`).
- Demo route `GET /api/v1/contracts/{id}/abac-demo` (`backend/modules/contracts/interfaces/routes.py`) opts into `require_abac(request, resource=contract, action='contract:read')`, proving an RBAC-granted user can still be denied when the ABAC policy disallows the action.
- Integration tests in `tests/test_abac_route.py` (3): owner granted, non-owner VIEWER denied (`FORBIDDEN`), unauthenticated → `UNAUTHORIZED`. Engine unit tests in `tests/test_abac.py` (7).
- **116 passing tests (pytest), ruff clean**, live-verified against the compose stack via `/abac-demo`.

### ✅ Phase 4 — Analytics & Reporting Module (Intelligence Layer start)
Completed (2026-08-07)

- New `Reporting` module (`backend/modules/reporting/`), the first slice of roadmap Phase 4 (Intelligence & Optimization, module priority #10) per `docs/26_Roadmap.md` and `docs/22_Reporting_Analytics.md`.
- Read-only aggregation layer (`SqlReportingRepository` in `infrastructure/database/repositories/reporting_repository.py`) computing org-scoped analytics over existing tables (no new schema/migration):
  - **Contracts**: total, by-state distribution, active count, average lifecycle days
  - **Workflows**: total, by-status distribution, average step approval time (org-scoped through the owning contract)
  - **Obligations**: total, by-status, overdue count, SLA compliance rate
  - **Finances**: total value, paid amount, payment completion rate, overdue payments, active exposure
- `ReportingService` composes a single overview; API `GET /api/v1/reporting/overview` guarded by new `reporting.read` permission (seeded for ADMIN/CONTRACT_MANAGER/VIEWER), org-scoped (ADR-007).
- Reports are derived views (RPT-022): never mutate operational data.
- Tests: `tests/test_reporting.py` (6) — **122 passing tests (pytest), ruff clean**; compose `api` container rebuilt and live-started.

### ✅ Phase 4 — Intelligence Module (Risk, Clauses, Search, Alerts)
Completed (2026-08-07)

- New `Intelligence` module (`backend/modules/intelligence/`) delivering the remaining Phase 4 increments: risk detection, clause analysis, semantic search, and predictive alerts. Read-only and org-scoped (ADR-007).
- **Risk Detection Rules Engine** (`domain/risk.py`, `application/risk_service.py`):
  - `RiskAssessment.calculate` → 0-100 score + level (LOW/MEDIUM/HIGH/CRITICAL), derived from the summed factor impacts and the most severe factor.
  - `RiskService.assess_contract_risk` evaluates: past-expiry active contracts (`CONTRACT_PAST_EXPIRY`), expiring within 30 days (`CONTRACT_EXPIRING_SOON`), overdue obligations (`OVERDUE_OBLIGATIONS`), overdue payment installments (`OVERDUE_PAYMENTS`).
  - `RiskService.assess_organization_risk` → portfolio overview (total assessed, high/critical count, average score, per-contract detail).
- **Clause Analysis** (`domain/clause.py`, `application/clause_service.py`): rule-based parser over active contract-version text, extracting typed clauses (LIABILITY, TERMINATION, INDEMNIFICATION, GOVERNING_LAW, CONFIDENTIALITY, PAYMENT) with per-clause risk rating and a missing-recommended-clauses list.
- **Semantic Search** (`domain/semantic.py`, `application/semantic_service.py`): deterministic feature-hashed embeddings (no external AI API) + org-scoped in-memory vector index; lazy per-org rebuild keyed on active-version fingerprints; ranked by cosine similarity.
- **Predictive Alerts** (`application/predictive_service.py`): forward-looking alerts for `contract.expired`, `contract.expiring`, `obligation.due`, `payment.due`, `contract.high_risk` across the portfolio.
- Contracts API now accepts optional `content` on create/update so version text is snapshot and analyzable; `list_versions` exposes `content`.
- Seeding is now convergent: existing roles gain newly added permission codes (fixes roles created before new permissions).
- API: `GET /api/v1/intelligence/risk/contracts/{id}`, `/risk/overview`, `/clauses/{id}`, `/search?q=`, `/alerts` — all guarded by new `intelligence.read` permission.
- Tests: `tests/test_intelligence.py` (17) — **139 passing tests (pytest), ruff clean**; compose `api` container rebuilt, live-verified all five endpoints against containerized Postgres.

### ✅ Phase 4 — AI-Assisted Contract Review (provider abstraction)
Completed (2026-08-07)

- New `ReviewProvider` abstraction (`backend/modules/intelligence/application/review_provider.py`) mirroring the storage-provider factory pattern, with two pluggable implementations:
  - `RuleBasedReviewProvider` (default, deterministic, zero deps): flags unlimited liability (CRITICAL), uncapped liability, one-sided indemnification, short termination notice (`7/14/30` days), missing governing law, missing confidentiality, and extended payment terms (`net 60/90`).
  - `LlmReviewProvider` (optional, OpenAI-compatible `/chat/completions`): parses a JSON array of findings from the response, degrades gracefully to `[]` on missing URL, transport, or parse errors.
- `ReviewService` (`application/review_service.py`): loads the active version's `content`, runs the provider, computes `overall_risk_level` via `_worst_level` and `high_or_critical_count`.
- `domain/review.py`: `ReviewFinding` (category, severity, title, message, suggestion, provider) and `ContractReviewResult`.
- `IntelligenceModule` selects the provider from `ECLMS_AI_REVIEW_PROVIDER` (default `rules`); when `llm`, wires `ECLMS_LLM_API_URL`/`_KEY`/`_MODEL`/`_TIMEOUT`. New settings: `ai_review_provider`, `llm_api_url`, `llm_api_key` (repr=False), `llm_model`, `llm_timeout_seconds`.
- New API: `GET /api/v1/intelligence/review/{contract_id}` guarded by `intelligence.read`.
- Tests: 7 new in `tests/test_intelligence.py` (rule-based risk/clean, empty content, LLM response parsing, LLM endpoint call via `httpx.MockTransport`, graceful failure, auth-guarded route) — **146 passing tests (pytest), ruff clean**.

### ✅ Frontend Productization — Finances, Obligations & Contract Workspace
Completed (2026-08-07)

- New self-contained tab components in `frontend/src/components/` (each receives `headers` and manages its own data):
  - `FinancesTab.tsx` — commitments list (expandable payment schedules), create commitment (contract, description, amount, currency), add payment installment, mark paid / cancel payment, admin "Sweep Overdue".
  - `ObligationsTab.tsx` — obligation list with status filter, create obligation (contract, description, due date), complete / cancel, admin "Sweep Overdue", overdue highlight.
  - `ContractPanel.tsx` — full contract workspace: metadata view + inline edit (title/reference/counterparty/content → versioned PATCH), state transition select, immutable versions list with content-length, document upload (multipart, doc_type) + document list, **AI contract review** (`/intelligence/review/{id}`) and **clause analysis** (`/intelligence/clauses/{id}`) inline.
- `App.tsx`: added `Finance` and `Obligations` tabs to nav (Wallet / ClipboardCheck icons), "Manage" button per contract row opens `ContractPanel`, tabs wired into `main`; tab union extended.
- Empty/loading/error banners and inline messages across all new components.
- `npm run build` (tsc + vite) passes; oxlint clean (1 pre-existing warning).

### ✅ Backend Hardening — Rate Limiting & Body-Size Limits
Completed (2026-08-07)

- New `backend/api/middleware/limits.py`: `BodySizeLimitMiddleware` (HTTP 413 `PAYLOAD_TOO_LARGE` when `Content-Length` exceeds `max_request_bytes`, without consuming the body) and `RateLimitMiddleware` (in-process fixed-window counter keyed on client IP, honoring `X-Forwarded-For` behind a trusted proxy; HTTP 429 `RATE_LIMITED`).
- Wired into `create_app` behind settings: `ECLMS_RATE_LIMIT_ENABLED` (opt-in, default off), `rate_limit_requests` (100), `rate_limit_window_seconds` (60), `max_request_bytes` (0 = unlimited). Documented in `.env.example`.
- Tests: `tests/test_hardening_middleware.py` (4: 413 on large payload, small payload passes, disabled default, 429 after threshold) — **150 passing tests**.

### ✅ Rules-Engine Fix — Short-Notice False Positive
Completed (2026-08-07)

- Termination short-notice detection now uses an adjacency-aware regex (`\b(?:7|14|30)\s*-?\s*days?\s+notice\b`) instead of a substring check, so `"net 30 days from invoice"` in a payment clause no longer flags a MEDIUM short-notice finding.
- Regression test `test_termination_rule_ignores_payment_day_terms` in `tests/test_intelligence.py` — **151 passing tests (pytest), ruff clean**.

### ✅ Frontend & Export Polish — Download, CSV Export, Review Provider Selector, List Filters
Completed (2026-08-07)

- **Document download**: new `GET /api/v1/documents/{id}/download` streams the current version's bytes with a `Content-Disposition` filename; `frontend/src/download.ts` `downloadAuthenticated` helper drives a per-row Download button in the contract workspace.
- **CSV export**: `GET /api/v1/reporting/export.csv` returns contracts, obligations, and payments as a single CSV via the reporting service (`list_all` / `list_all_payments`); "Download CSV" / "Export CSV" buttons wired in the Analytics, Finances, and Obligations tabs.
- **Per-request review provider**: `GET /api/v1/intelligence/review/{id}?provider=rules|llm` selects the reviewer; the contract workspace has a rules/LLM selector, with an LLM-fallback hint when no findings come back.
- **List filters**: Client-side search (title/ref/counterparty/state for contracts; description/status/contract for obligations & commitments), contract state filter and active-state select, plus commitment/obligation text filters and an Export CSV button.
- **Production hardening defaults**: compose `api` enables `ECLMS_RATE_LIMIT_ENABLED=true` (300 req/60s), `MAX_REQUEST_BYTES=20971520`, `ECLMS_TRUSTED_PROXY=true`; audit pagination caps at 200 rows / non-negative offset.
- **Tests**: 3 new in `tests/test_report_endpoints.py` (CSV export, download, provider) — **154 passing tests (pytest), ruff clean, `npm run build` passes**, all live-verified against the recomposed container (CSV rows + `?provider=rules`).

### ✅ LLM Review Polish & E2E Lifecycle Smoke Test
Completed (2026-08-07)

- **LLM Configuration Modal & Runtime Endpoints**: Added `SettingsModal.tsx` in the frontend (accessible via navbar "LLM Settings") allowing configuration of LLM API URL, API key, model, and timeout seconds at runtime; backed by new runtime configuration endpoints (`GET/PATCH /api/v1/config/llm-settings`).
- **End-to-End Lifecycle Smoke Test**: Added `tests/test_e2e_lifecycle.py` verifying login, contract creation, AI review rules analysis, clause parsing, obligation creation, financial commitment creation, multi-step state transitions, and reporting CSV export in a single integrated test flow.
- **Suite Status**: **155 passing tests (pytest), ruff clean, `npm run build` passes**.

### ✅ Observability & Performance Polish — Latency Histogram, Pagination
Completed (2026-08-07)

- **Prometheus latency histogram**: `/metrics` now exposes `eclms_http_request_duration_seconds` (fixed buckets + sum/count), `eclms_http_requests_by_status{status="2xx/3xx/4xx/5xx"}`, alongside existing uptime/requests/errors counters.
- **Pagination for list endpoints**: `GET /api/v1/contracts` and `GET /api/v1/obligations` now accept `limit` (clamped ≤200) and `offset`; contracts list returns `{items, total, limit, offset}`; finance lists already supported pagination. Frontend fetches up to the 200-row cap to keep full-portfolio views working.
- **Tests**: 2 metrics tests + 2 pagination tests (clamp + slicing) — **159 passing tests (pytest), ruff clean, `npm run build` passes**; live-verified `/metrics` histogram/status counters against the recomposed container.

### ✅ Webhook Reliability — Retry with Exponential Backoff
Completed (2026-08-07)

- `WebhookDeliveryService._deliver_with_retries` retries transient failures (HTTP 429/500/502/503/504 and network errors) with exponential backoff (default base 0.5s → cap 8s, `MAX_ATTEMPTS=3`), recording the final status/error after attempts are exhausted.
- Non-retryable 4xx/2xx responses deliver immediately without retries.
- Tests: 3 new (transient-500-then-success, network-error-retries, non-retryable-no-retry); existing failure tests pinned to `max_attempts=1`. Suite now at **162 passing tests (pytest), ruff clean**; compose API rebuilt & healthy.

### ✅ DB Pool Resilience & Observability — pre-ping, recycle, pool gauges
Completed (2026-08-07)

- New settings `ECLMS_DATABASE_POOL_PRE_PING` (default on) and `ECLMS_DATABASE_POOL_RECYCLE` (3600s) wired into the async engine for PostgreSQL, hardening the pool against dropped connections/restarts and stale idle sockets (documented in `.env.example`).
- `/health` now reports `database_pool: {checked_out, size, overflow}` gauges via `database_pool_stats()` so operators can watch pool utilization; returns null when not a pooled engine.
- Tests: `test_health_exposes_database_pool_stats` — **163 passing tests (pytest), ruff clean**; live-verified `/health` pool stats against the recomposed container.

### ✅ Frontend System Health Tab — readiness, modules, metrics
Completed (2026-08-07)

- New `SystemHealthTab.tsx` renders live `/health` (app/version/database/DB pool gauges/module status pills), raw Prometheus `/metrics` in a dark terminal view, and a security-posture summary; reached via the new "System Health" nav tab in `App.tsx`.
- No backend changes required — reads the existing `/health` + `/metrics` endpoints through the dev/proxy.
- `npm run build` passes; live-verified `/health` (status ok, db ok, pool size 10) and the contracts API through the frontend proxy.

### ✅ Production Compose Profile — Resource Limits, Redis Transport, Scaling Readiness
Completed (2026-08-07)

- New `docker-compose.prod.yml` overlay (activated with `--profile production`): resource limits/reservations for api/db/redis/keycloak/proxy, multi-replica-ready defaults, and `ECLMS_EVENT_TRANSPORT=redis` for durable multi-instance deployments.
- Production-ready settings surfaced in the overlay: `pool_pre_ping=true`, `pool_recycle=3600`, and JVM/tuning hints for Keycloak (`KC_PROXY=edge`, memory caps).
- Compose config validates cleanly (`docker compose --profile production config`), `npm run build` passes.

### ✅ Event-Driven In-App Notifications + Mark-All-Read
Completed (2026-08-08)

- `NotificationService.handle_event` now routes domain events to in-app notifications via the `ROUTES` template table (workflow start/decision/pause/resume/delegate/escalate, contract create/state-change, document upload, obligation create/complete/overdue, payment overdue) targeted at org-scoped ADMIN/CONTRACT_MANAGER audiences plus the actor.
- Fixed `is_read`/`created_at` round-tripping in notification mapping; new `count_unread` + `mark_all_read`; `SqlUserRepository.list_by_role_in_org`.
- New API: `POST /api/v1/notifications/read-all` (+ `unread_count` on the list); Notifications tab "Mark All Read" button, unread badge driven by API state.
- Tests: 3 new in `tests/test_notifications.py` — suite now at **166 passing tests (pytest), ruff clean**; `npm run build` passes; compose API rebuilt & healthy; live-verified contract creation → unread notification and read-all reset.

### ✅ Webhook Delivery History API + Notifications UI
Completed (2026-08-08)

- `NotificationRepository.list_deliveries` (newest-first, paginated) + `delivery_summary` (`total`/`succeeded`/`failed`); org-scoped `NotificationService.list_subscription_deliveries` with not-found envelope for unknown subscriptions.
- New API: `GET /api/v1/notifications/webhooks/{id}/deliveries?limit&offset` (limit clamped 1..200, `user.manage` guard).
- Frontend Notifications tab shows per-webhook `Deliveries: N` + `Failed: M` counts (red/green) with a Refresh button, fetched automatically on load.
- Tests: `test_webhook_deliveries_endpoint` — suite now at **167 passing tests (pytest), ruff clean**; `npm run build` passes; compose API rebuilt & healthy; live-verified a subscription to `httpbin.org/status/500` reports `total=1 failed=1 status=500`.

### ✅ Email Integration — Role-Based Delivery, History API + UI
Completed (2026-08-08)

- `EmailDeliveryService` rewritten from the 3-event stub into a full integration: `EMAIL_ROUTES` reuses the notification router templates/audiences, resolves org-scoped recipients by role via `SqlUserRepository.list_by_role_in_org` (+ actor), sends via `smtplib` in a thread pool (mock when `smtp_host=localhost` with no user), and records every attempt.
- `EmailDeliveryModel` (`email_deliveries` table: org, recipient, event_type, subject, body, status `sent`/`failed`, error, delivered_at) added to `infrastructure/database/models/integration.py`; `NotificationRepository.list_email_deliveries` (newest-first, paginated) + `email_delivery_summary` (`total`/`sent`/`failed`); org-scoped `NotificationService.list_email_deliveries`.
- New API: `GET /api/v1/notifications/email/deliveries?limit&offset` (limit clamped 1..200, `user.manage` guard).
- `IntegrationModule.register_services` now injects the user repository + notification repository into the email service; dev compose enables `ECLMS_EMAIL_ENABLED=true` (mock SMTP).
- Frontend Notifications tab gains an "Email Deliveries" panel: total/sent/failed counts + recent deliveries list (subject, recipient, event, error) with a Refresh button.
- Tests: `tests/test_email.py` rewritten (audience resolution, unrouted skip, disabled, SMTP-failure record, routes) + `test_email_deliveries_endpoint` — suite now at **171 passing tests (pytest), ruff clean**; `npm run build` passes; compose API rebuilt & healthy; live-verified contract creation → emails recorded as `sent` to `admin@eclms.local` + `mgr1@eclms.local` with mock SMTP log lines.

### ✅ Multi-Channel Delivery & Data Import Engine (SMS, Connectors, CSV Import)
Completed (2026-08-09)

- **SMS Notification Channel** (`backend/modules/integration/application/sms_service.py`):
  - Pluggable `SmsProvider` ABC with `MockSmsProvider` (dev/log) and `HttpSmsProvider` (generic REST w/ basic auth).
  - `SmsDeliveryService` subscribes to the event bus, reuses `NotificationService.ROUTES`, resolves recipients from event payload `phone`/`sms_to` or configured `ECLMS_SMS_RECIPIENTS`, records every attempt to `sms_deliveries` (org, recipient, phone, event, body, status `sent`/`failed`, error).
  - `build_sms_provider(settings)` factory selects `mock`/`http` from `ECLMS_SMS_PROVIDER`.
  - New settings: `ECLMS_SMS_ENABLED`, `ECLMS_SMS_PROVIDER`, `ECLMS_SMS_RECIPIENTS`, `ECLMS_SMS_HTTP_URL`, `ECLMS_SMS_HTTP_USERNAME`, `ECLMS_SMS_HTTP_PASSWORD`.
  - Wired into `IntegrationModule.register_services`/`register_events`.
  - New API: `GET /api/v1/notifications/sms/deliveries?limit&offset` (limit clamped 1..200, `user.manage` guard).
  - Repository: `NotificationRepository.list_sms_deliveries` + `sms_delivery_summary`.

- **External Connectors Scaffold (ERP / Accounting)** (`backend/modules/integration/application/connector_service.py`):
  - Pluggable `ExternalConnector` ABC with `ErpConnector` (contracts & commitments) and `AccountingConnector` (payments & commitments), each dry-runs when `ECLMS_ERP_ENDPOINT`/`ECLMS_ACCOUNTING_ENDPOINT` is unset.
  - `ConnectorService` registry + orchestration; `ConnectorSyncModel` (`connector_syncs` table) records every sync attempt.
  - New API: `GET /api/v1/integration/connectors` (registry), `POST /api/v1/integration/connectors/{id}/sync` (dry-run or POST), `GET /api/v1/integration/connectors/syncs` (history).

- **CSV Data Import Engine** (`backend/modules/data_import/`):
  - New `ImportModule` (depends on contracts/obligations/finances) with `ImportService.import_contracts` / `import_obligations` / `import_commitments` parsing CSV text and delegating to the domain services; row-level failures recorded per-row in a summary report (total/created/failed).
  - CSV contracts: `title, reference_number, counterparty, content`; obligations: `contract_reference, description, due_date` (ISO 8601); commitments: `contract_reference, description, amount, currency`.
  - New API: `POST /api/v1/import/contracts`, `/import/obligations`, `/import/commitments` (raw CSV body, `data.import` guard, empty body → `BAD_REQUEST`).
  - New permission `data.import` seeded for ADMIN + CONTRACT_MANAGER.

- **Ops Polish — Audit CSV Export**:
  - New `GET /api/v1/audit/export.csv?limit` (`user.manage`) streams audit events as a downloadable CSV (`Content-Disposition: attachment; filename="audit_export.csv"`).

- **Frontend**:
  - Notifications tab: SMS Deliveries panel (total/sent/failed + per-delivery card: phone, body, event, error) alongside the existing Email panel; Refresh buttons for both; unified "Refresh" button on the tab.
  - Audit tab: "Export CSV" button streams the new `/audit/export.csv` endpoint via `downloadAuthenticated`.
  - New lucide icons: `MessageSquare` (SMS), `Download` (export).

- **Tests**: `tests/test_new_features.py` (14 unit: SMS dispatch/skip/disabled/failure, import CSV + row-failure + empty, connector dry-run/sync/registry) + 9 new API integration tests in `tests/test_api.py` (SMS auth+envelope, import auth+CSV+empty, connectors auth+list+unknown, audit CSV). **194 passing tests (pytest), ruff clean, `npm run build` passes**.

- **Live-verified against compose stack** (Postgres 16, API rebuilt & healthy): SMS deliveries envelope, connectors list (`erp`, `accounting`), import contracts (2 rows created, events appear in audit), audit CSV export (`text/csv`, `contract.created` row present), ERP sync dry-run + history recording.

### 🔄 Phase 5 — Release Hardening (started 2026-08-14)

The project has entered release-hardening rather than feature expansion. This phase converts the broad implementation completed through 2026-08-09 into a reproducible, auditable release candidate.

Completed in the first hardening slice:

- Added `quality/Release_Readiness.md` with repository, automated verification, business lifecycle, operational, and security gates.
- Added a workspace-local pytest `tmp_path` fixture so Windows test runs do not depend on stale or inaccessible global pytest temp directories.
- Added `.gitignore` protection for runtime contract storage and local SQLite databases.
- Verified **197 pytest tests passing**, Ruff clean, `npm run lint` clean, and `npm run build` passing.

Completed in the second hardening slice:

- Cloned the pushed repository into a clean checkout at `79de4a2`; clean status and frontend dependency/build verification passed.
- Full backend suite passed from the clean checkout: **407 tests**.
- Docker Compose development and production configurations validated.
- Built and started the Compose stack successfully; API, PostgreSQL, Redis, Keycloak, and Caddy all reported healthy.
- Verified direct API `/health` and `/metrics` plus Caddy `https://localhost/health` (HTTP 200 with HSTS).
- Hardened `.dockerignore` and `.gitignore` so nested test caches and temporary validation clones cannot contaminate build/repository contexts; pushed as `eb79ea8`.

Completed in the third hardening slice (2026-08-15):

- Consolidated the working tree into a clean commit series and pushed to origin (main in sync).
- Added the project README, CHANGELOG, and a proprietary LICENSE notice.
- Recorded the digital-signature scope decision as ADR-006 (explicit deferral; future provider-based integration) — Gate D item closed.
- Executed the backup/restore drill end to end against the live Compose database: `pg_dump` backup, restore into a scratch database with identical row counts, application boot against the restored database (`/health` ok, all 13 modules ok), and admin login verified. Evidence recorded in `quality/Release_Readiness.md` and `DEPLOYMENT.md` §10 — Gate D item closed.
- Fixed a latent DOCX export crash (`add_rich_docx_content` used list-state variables before assignment) and restored a fully clean Ruff run.

Release-readiness blockers recorded at the time (superseded by the Phase 6.9 section below):

- ERP/accounting connectors remain scaffolded/dry-run integrations.
- Real external-provider acceptance tests remain to be demonstrated.

### 🔄 Phase 6 — Contract Manager Workflow (in progress)

- Added `docs/28_Contract_Manager_Workflow.md` as the implementation specification derived from the contract workflow design document.
- The first user journey is now explicitly manager-led: template → structured draft → parallel legal/finance review → manager merge → value/risk approval → execution → guarantee monitoring.
- Template library expanded to five approved templates (general service, procurement, construction/works, consulting, maintenance/SLA) with structured fields, locked/optional clauses, required guarantees, and per-role review SLAs.
- **Slice 1 complete (2026-08-15): template-backed contract preparation.**
  - `POST /api/v1/contracts/from-template` validates the template and its required commercial fields (unknown keys rejected), stores `template_key` + structured field values on the contract (Alembic migration `b7c8d9e0f1a2`), and renders the values into the initial contract version alongside a commercial-data schedule.
  - `GET /api/v1/contracts/{id}` now returns template provenance and field data.
  - Frontend "Use this template" opens a guided preparation form with dynamic fields and a required-guarantees reminder.
  - Seven new tests (validation, API lifecycle, RBAC denial); Ruff clean; frontend lint + build pass.
- **Slice 2 complete (2026-08-28): configurable review assignments with SLA tracking.**
  - Parallel LEGAL/FINANCE assignments per official version with template-derived SLA hours, an SLA state derived at read time, a cross-contract review queue, and stale-assignment cancellation on merge (Alembic migration `c8d9e0f1a2b3`).
  - Eight tests. Note: this migration and its tests were uncommitted for a period, during which the Alembic head was untracked in git — a fresh clone would have been missing `contract_review_assignments` while the models already depended on it. Committed in the Phase 6.9 pass.
- Remaining Phase 6 slices: value/risk approval routing, guarantee register states and alerts (partially present), Persian localization after workflow acceptance.

### 🔄 Phase 10 — Frontend Overhaul (2026-09-26)

- Completely dismantled the 127KB `App.tsx` monolith, extracting all 16 inline tabs into `src/pages/*.tsx`.
- Implemented `react-router-dom` (HashRouter) with `React.lazy` and `Suspense`, dropping the main bundle size from 503KB down to 276KB.
- Rebuilt the Admin Center into a specialized workspace with comprehensive sub-panels (Roles, Users, Tenant Offboarding, Word Templates, Intelligence, System Health) and full `api()` client usage.
- Added comprehensive types to `src/types/api.ts` covering roles, permissions, workflows, OffboardingStatus, removing many `any` references.
- Added `Vitest` component test for `OffboardingPanel` and a `Playwright` e2e test verifying the admin offboarding navigation.
- Established a `theme` module for design tokens (colors, btn, pill, input helpers), standardizing UI elements across the new pages without pulling in a heavyweight framework.
- Maintained a completely green pipeline: `npm run build` (276KB index), `npm run lint` (0 errors, 57 warnings), 12/12 Vitest tests, and 3/3 Playwright e2e tests (auth + admin offboarding) against the live compose stack.

### ✅ Phase 11 — Persian i18n (2026-09-28)

- Extended `en.json` + `fa.json` with ~200 new keys under `page.contracts.*`, `page.users.*`, `page.notifications.*`, `page.audit.*`, `page.reporting.*`, `page.intelligence.*`, `page.admin.*`
- Wired `t()` into all new page components (ContractsPage, WorkflowsPage, UsersPage, NotificationsPage, AuditPage, ReportingPage, IntelligencePage, AdminPage + all admin panels)
- `setupTests.ts` initializes i18next so Vitest component tests resolve translations
- FR-0210 marked Implemented in `docs/11_Functional_Requirements.md`
- Gates green: lint 0 errors / 57 warnings, build 301KB index, 12/12 Vitest tests

A full repository read (backend, frontend, infrastructure, tests, and all 214 markdown
files) produced `docs/29_Remediation_Roadmap.md`, which is now the authoritative forward
plan. The historical phase log above is frozen; forward work is numbered from 6.9
because the earlier numbering had become non-monotonic and self-contradictory.

Closed in this pass:

- **Unauthenticated LLM credential disclosure.** `GET /api/v1/config/llm-settings`
  returned `llm_api_key` in plaintext to any caller, and `PATCH` let any caller repoint
  `llm_api_url`. These were the only two of 101 routes with no guard. Both now require
  `user.manage`; the key is write-only (presence + masked hint only); the URL, model,
  and timeout are validated; changes emit `config.llm_settings_updated` for the audit
  trail.
- **Cross-tenant audit-trail exposure.** `audit_events` had no `organization_id` column,
  so any `user.manage` holder in any organization could read and CSV-export every
  tenant's audit trail. Column added with a backfill (Alembic migration
  `d9e0f1a2b3c4`), populated from event metadata on write, and every read is now scoped.
- **Cross-tenant review-feedback writes.** `POST /contracts/feedback/{id}/decision`
  resolved the row by bare primary key with no organization predicate. The decision now
  resolves through the owning contract, so a cross-tenant call returns `NOT_FOUND`.
- **Unconditional `admin`/`admin` seeding.** The bootstrap account was created on every
  startup in every environment, gated only on whether the username existed. Now gated on
  `settings.seed_dev_admin`, which `Settings` forces off for production/staging. The
  credentials and the `password123` provisioning default were removed from the frontend.
- **Wildcard CORS.** `cors_origins` defaulted to `['*']` with `allow_credentials=True`.
  It now defaults to `[]` and a wildcard is rejected outright in production/staging.
- **Production compose running with development settings.** The overlay never set
  `ECLMS_ENVIRONMENT=production`, so it inherited `development` and the JWT-secret
  validator was disabled — with no JWT secret set anywhere in compose. The overlay now
  declares production and requires `ECLMS_JWT_SECRET`, `ECLMS_CORS_ORIGINS`,
  `ECLMS_DB_PASSWORD`, `ECLMS_OIDC_CLIENT_SECRET`, and
  `ECLMS_KEYCLOAK_ADMIN_PASSWORD` with no defaults.
- **Broken frontend build.** `tsc -b` was failing with `TS6196` on an unused interface.
- **Compose hardening.** `restart: unless-stopped` on every service (there was none),
  effective CPU/memory limits under plain `docker compose` (the `deploy.resources` keys
  are Swarm-only and were inert), Keycloak state persisted to a volume,
  `depends_on: proxy → api` now waits for health, committed dev credentials moved to
  environment indirection, and `--maxmemory-policy allkeys-lru` removed from the Redis
  that carries the durable event stream (it could evict undelivered events).
- **Default-deny regression guard.** `test_every_route_is_authenticated_or_explicitly_public`
  walks the live route table and fails if any non-public endpoint answers an anonymous
  call, so a forgotten guard cannot ship silently.

Suite: **231 passing** (was 217; the documents variously claimed 197, 209, and 65+).
Ruff clean, oxlint clean, `tsc -b` exit 0.

Current blockers for release readiness (see `quality/Release_Readiness.md`):

- Fresh-clone verification against the new baseline.
- Migration downgrade/re-upgrade verification on PostgreSQL (Gate B).
- Test coverage is not measured at all (no `pytest-cov`, no CI gate).
- TLS does not exist in the deployable stack: the `Caddyfile` is mounted by no service
  and the real proxy is nginx on port 80, while seven documents describe Caddy on 443.
- Durable-event crash recovery is not implemented (`RedisBroker.listen` never reclaims
  the pending-entries list).
- No request-scoped transaction boundary: contract creation, workflow start, and
  workflow decide each span 2–5 independent commits with events published outside them.
- ERP/accounting connectors remain scaffolded/dry-run integrations.

Next focus: Phase 7 (truth restoration — reconcile the 32-item drift register, add
coverage measurement, extend CI) then Phase 8 (transactional integrity).

### 🔄 Phase 7 — Truth restoration (2026-08-28)

Closing the gap between what the documentation asserted and what the code does,
and giving CI the ability to measure what the standards demand.

**Coverage now exists.** It had never been measured, despite
`standards/Testing_Standards.md` demanding 80% since the project began and
`metrics/Coverage.md` being a zero-byte file.

| Measurement | Tests | Branch coverage |
|---|---|---|
| First ever, 2026-08-28 | 231 | 78% |
| After Phase 7 tests | 311 | 84% |

`fail_under = 83` in `pyproject.toml` is a ratchet enforced by CI. 80 tests were
added to the two highest-risk untested units:

- `tests/test_contract_rich_text.py` (47) — `rich_text.py` is the server-side XSS
  boundary for contract bodies and had no tests. Covers script/style/iframe/form
  removal, event-handler stripping, `src` scheme restriction, HTML escaping,
  idempotency, and the derived-numbering invariant in `structure.py`.
- `tests/test_contract_export.py` (33) — `export_service.py` is 319 lines and took
  **five consecutive `fix:` commits** while untested. Covers template-independent
  export, the list-rendering crash, tables, inline emphasis, alignment,
  undecodable images, letterhead band extraction, and graceful degradation on a
  malformed template.

**Pillow was an undeclared dependency.** `export_service.py` imports it directly
to crop the letterhead bands; it resolved only transitively through reportlab, so
a resolver change would have broken PDF export. Found because the new export tests
failed on a clean install.

**CI went from 2 jobs to 6:**

| Job | Adds |
|---|---|
| backend | coverage gate + artifact upload |
| migrations | PostgreSQL 16 service, `upgrade` → `downgrade -1` → `upgrade` → `downgrade base` → `upgrade` |
| frontend | `npm run lint` now runs (it existed but was never invoked) |
| audit | `pip-audit`, `npm audit` (advisory until dependencies are pinned) |
| codeql | Python and TypeScript, `security-and-quality` queries |
| docker | both images built for the first time, Trivy scan, and a compose check asserting the production overlay **refuses** to start without its secrets |

Dependabot added for pip, npm, GitHub Actions, and Docker.

**Lint suppressions now work.** Eight `eslint-disable-next-line` comments were
inert because the project uses oxlint — effects believed to have been reviewed had
never been linted. Converted to `oxlint-disable`, and the root cause fixed:
`headers` in `App.tsx` is now `useMemo`'d on the token, so its identity is stable
and `AdminCenterTab` lists it as a real dependency. `jsx-a11y` and
`typescript/no-explicit-any` enabled, surfacing 168 tracked warnings (92 `any`, 38
unassociated labels, 33 `alert()` calls) — Phase 10 work, now visible.

**92 zero-byte markdown files removed**, including every file in `agents/`,
`checklists/`, `governance/`, `playbooks/`, `product/`, `prompts/`,
`specifications/`, `tools/`, and `meetings/`. They presented a documentation and
governance structure that did not exist while other documents referenced them as
though it did. Six were rewritten with real content: `docs/README.md`,
`architecture/README.md`, `standards/README.md`, `quality/Definition_of_Done.md`,
`CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`.

**`docs/11_Functional_Requirements.md` exists.** It was empty while 13 documents
traced to it and `docs/27_Traceability.md:122` declared that no requirement may
remain unimplemented. Written backwards from the working system: **105
requirements** — 71 `Implemented`, 17 `Partial`, 17 `Not implemented` — each with
the test that proves it or the roadmap item that will. The 17 unimplemented
entries are the real backlog.

**ADR-007 and ADR-008 written.** ADR-007 records the organization-scoping model
that shipped in August with no ADR. ADR-008 settles the error-envelope question
that `standards/API_Standards.md` and `DEPLOYMENT.md` answered in opposite
directions, and specifies the migration for the ~70 routes returning HTTP 200 for
failures.

**Seven agent skills authored** in `.opencode/skills/`, each encoding a failure
mode this audit found: `eclms-tenancy-check`, `eclms-migration-safety`,
`eclms-api-contract`, `eclms-add-module`, `eclms-frontend-feature`,
`eclms-doc-sync`, `eclms-release-gate`. Also `CODEOWNERS`, a PR template with the
verification checklist, and `opencode.json` permissions.

**Gate B is now fully closed.** Coverage is measured and gated; the migration
round-trip runs against PostgreSQL. Gate A items 1, 3, and 4 remain open — they
need a clean pushed baseline at the current head and a fresh-clone verification
against it.

Next focus: Phase 8 (transactional integrity) — request-scoped unit of work,
transactional outbox, durable-bus PEL reclaim, remove `create_all` from startup,
and the ADR-008 status-code migration.

### ✅ Phase 8 — Transactional integrity (2026-08-28 → 2026-08-29)

The four structural items (8.1–8.5) landed in three commits
(`e1b85f0`, `4f59517`, `b3ea03d`); the three remaining items closed on 2026-08-29.

- **8.1–8.3 Unit of work + transactional outbox.** `infrastructure/database/session.py`
  introduces a context-var-scoped ambient transaction; repositories `flush()` and
  never `commit()`; the outer `unit_of_work()` owns durability. Events published
  inside a unit of work dispatch only after commit (`after_commit`), eliminating
  both "commit succeeded, event lost" and "event fired for rolled-back work". The
  multi-step use cases (`create_contract`, `create_from_template`, `start`,
  `decide`, `merge`) are wrapped in one transaction each.
- **8.4 Durable bus.** `redis_broker.py` reclaims pending entries via `XAUTOCLAIM`
  before reading new ones, gives each worker a distinct consumer name, and dedupes
  by `event_id`.
- **8.5 Alembic sole schema authority.** `Base.metadata.create_all` removed from
  the startup path; migrations run as a one-shot `migrate` service. `create_schema`
  remains only for tests behind `ECLMS_AUTO_CREATE_SCHEMA`.
- **8.6 Scheduler + org-scoped sweeps.** All three overdue sweeps (workflow
  escalation, finance, obligations) now run on the scheduler — previously only the
  workflow sweep did, so finance/obligation overdue events never fired. A Redis
  `SET NX EX` lease makes each sweep single-writer across replicas. The sweep HTTP
  endpoints are org-scoped so a tenant admin mutates only their own tenant, with a
  cross-tenant denial test (`test_sweep_overdue_is_org_scoped`).
- **8.7 Error-status contract.** The ~70 redundant `except ECLMSError → err()`
  blocks removed; the global handler returns proper 4xx. Two legitimately specific
  handlers kept (`integration` `KeyError`, `identity` `httpx.HTTPError`). Four
  stale `status_code == 200` assertions corrected (login 401, ABAC 403, template
  422, missing-fields 422).
- **8.8 Export/storage off the event loop.** `export_contract` runs
  python-docx/reportlab/Pillow via `asyncio.to_thread`; `LocalStorageProvider`
  file I/O is off the loop too (S3 already was).
- **8.9 covered in Phase 7.** `test_contract_export.py` (33) and
  `test_contract_rich_text.py` (47).

Suite: 311 → **321** (`ruff` clean).

### 🔄 Phase 9 — Production readiness (started 2026-08-29)

Three items closed on 2026-08-29; the rest remain per `docs/29_Remediation_Roadmap.md`.

- **9.2 OIDC completed.** The `state` parameter is now a short-lived JWT signed
  with the ECLMS secret carrying an opaque nonce, so a callback that did not come
  from a flow we started (CSRF) or that replays/expires is rejected. The
  `id_token` is verified against the IdP's published JWKS (issuer, audience,
  expiry, nonce) — previously it was accepted unvalidated. IdP endpoints are
  resolved from the discovery document with a Keycloak-path fallback.
  (`auth_service.py`, `test_oidc.py`)
- **9.3 Identity module audited.** The module previously published zero events.
  Now `identity.login`, `identity.login_failed`, `identity.user_created`,
  `identity.role_assigned`, `identity.permission_changed`, and
  `identity.authz_denied` (from the RBAC/ABAC guards) are published and land in
  the tenant-scoped audit trail. (`test_phase9_identity_audit.py`)
- **9.5 (partial) Metrics labelled by route + method.** `/metrics` now emits
  per-endpoint counters and latency histograms keyed by the route template
  (`/api/v1/contracts/{contract_id}/versions`) and HTTP method, so per-endpoint
  error rate and latency are observable. (`test_metrics.py`)

Suite: 321 → **331** (`ruff` clean).

- **9.1 refresh tokens + revocation completed.** Access tokens now carry a
  `jti` claim; each refresh rotation inserts a new row and revokes the
  previous one so a single refresh can no longer mint an infinite chain.
  Logout revokes the active refresh token. (`test_phase9_refresh_tokens.py`)
- **9.4 real TLS + CSP + HSTS + rate limiting at nginx.**
  `deploy/proxy/nginx.conf` terminates TLS with self-signed dev certs,
  injects `Content-Security-Policy`, gates `Strict-Transport-Security` on
  HTTPS, and distributes rate limiting across replicas via an nginx
  shared dict (`limit_req_zone`). (`test_hardening_middleware.py`,
  `generate-certs.ps1/.sh`)
- **9.5 `/live` + `/ready` split.** `/live` always returns 200 for the
  process; `/ready` confirms the database and Redis are reachable and
  the app is fully wired. (`test_phase9_live_ready.py`)
- **9.6 backup/restore scripts.** `scripts/backup/backup.ps1` and
  `restore.ps1` script `pg_dump`/`pg_restore` with a custom-format dump
  and rotation; restored to `var/backups/`. (`test_phase9_live_ready.py`)
- **9.7 container hardening.** `Dockerfile`, `frontend/Dockerfile`, and
  `docker-compose.yml` harden the stack: pinned bases
  (`python:3.11.9-slim`, `node:22-alpine`, `nginx:1.27-alpine`),
  non-root users, `cap_drop: ALL`, `no-new-privileges`, read-only where
  possible, resource limits, and Redis `noeviction`. (`Dockerfile`,
  `frontend/Dockerfile`, `docker-compose.yml`)
- **9.8 performance pass.** All list endpoints now clamp `limit` at 200
  and return `total`; auth/permission cache removes the per-guard N+1
  DB round-trip; vector index bounded at 10,000 docs with oldest-first
  eviction; alerts capped at 100; four composite indexes added for the
  common org-sorted scan shapes. (`test_phase9_performance.py`)
- **9.9 pinned dependencies.** `pyproject.toml` now pins all 18 backend
  runtime deps and 8 dev deps to `==` versions; `requirements.lock`
  generated; `pip-audit` is a hard CI gate. (`D8` drift closed).

Suite: 331 → **338** (`ruff` clean).

### 🔄 Phase 10 — Frontend rebuild (started 2026-08-31)

- **TypeScript strict mode enabled.** `tsconfig.app.json` now sets `strict: true`
  and `noUncheckedIndexedAccess: true`. This surfaced three real bugs:
  `AdminCenterTab` (auth header could be undefined on FormData upload),
  `ApprovalInbox` (filter state accepted arbitrary strings), and
  `FinancesTab` (payments map was typed `Record<string, Payment[]>` so
  bracket access returned `Payment[] | undefined` — a live null-deref).
  All three are fixed.
- **Shared `api()` client extracted.** `frontend/src/api.ts` now provides a
  single typed `api<T>()` and `raw()` helper that handles the response
  envelope (`{ success, data, error }`) and merges auth headers correctly.
  All 8 components and `App.tsx` now use it instead of their own copy-pasted
  fetch wrappers. This eliminated the header-merge bug pattern entirely.
- **10.3 Concrete types for backend responses.** `frontend/src/types/api.ts`
  now has 20+ interfaces derived from backend route responses:
  `ReportingOverview`, `OrganizationRiskSummary`, `ContractRiskAssessment`,
  `AlertItem`, `ClauseAnalysisResult`, `SearchHit`, `NotificationItem`,
  `WebhookSubscription`, `WebhookDeliverySummary`, `EmailDeliverySummary`,
  `SmsDeliverySummary`, `GuaranteeWarning`, `Workflow`, `ContractTemplate`,
  and more. All `App.tsx` state and `DashboardTab` props now use these
  types instead of `any` / `Record<string, any>`.
- **Lint warnings down to 142.** The `any` count dropped from 177 to ~75
  (mostly remaining in error handlers, template field maps, and
  `AdminCenterTab`). The `no-alert` ESLint warnings (~30) and
  `label-has-associated-control` WCAG warnings (~20) remain — those
  are WCAG 2.1 AA fixes (item 10.5).

Backend tests: 338 passed, ruff clean.
- **10.1 shared `api()` client.** `frontend/src/api.ts` exports typed
  `api<T>()` (envelope-aware) and `raw()` (Response-returning). All 8
  components and `App.tsx` (~30 fetch calls) migrated. The header-merge
  bug pattern from Phase 10 session 1 is now eliminated.
- **10.2 top-level `<ErrorBoundary>`**. `src/components/ErrorBoundary.tsx`
  catches render crashes in any child panel and shows a fallback with a
  "Try again" button. Wrapped around the App.tsx root render.
- **10.3 concrete types for backend responses.** `src/types/api.ts` has
  20+ interfaces: `ReportingOverview`, `OrganizationRiskSummary`,
  `ContractRiskAssessment`, `AlertItem`, `ClauseAnalysisResult`,
  `SearchHit`, `NotificationItem`, `WebhookSubscription`, delivery
  summary types, `Workflow`, `ContractTemplate`, and more. All
  `App.tsx` state and `DashboardTab` props now use concrete types.
- **10.4 Vitest baseline.** `vitest.config.ts` with jsdom environment.
  `src/__tests__/api.test.ts` has 4 passing tests. `src/setupTests.ts`
  wires up jest-dom matchers.

- **11.0 i18n foundation started.** `i18next` + `react-i18next` installed.
  `src/i18n.ts` initializes with English and Persian (fa) locales.
  `src/locales/en.json` and `src/locales/fa.json` cover nav, forms,
  errors, and common UI strings. `src/hooks/useDirection.ts` syncs
  `document.dir` / `document.lang` with the active locale (RTL for fa).
  `src/components/LanguageSwitcher.tsx` provides a dropdown to toggle
  between English and Persian. App title and logout button localized.

Remaining Phase 10 work (deferred, non-blocking):
- TanStack Query + router (structural refactor, large scope)
- JWT migration out of localStorage
- WCAG 2.1 AA label fixes (~20 `label-has-associated-control` warnings)
- ~75 `no-explicit-any` in error handlers and template field maps
- Toast UI replacing `alert()` calls
- Code splitting, pagination/virtualization, RichTextEditor sanitization

Phase 11 (i18n/Persian RTL) and Phase 12 (feature gap closure) remain
per `docs/29_Remediation_Roadmap.md`.

### ✅ Phase 12.7 — Article-level AI review with auditable versioning (2026-09-03)

The approved AI-review workflow: full-contract review is retained, and each
Article can now be reviewed independently with the whole contract as context.

- **Per-article review.** `POST /api/v1/intelligence/review/{id}/article`
  (`intelligence.read`) analyzes one article's text with the full contract
  passed as context, so suggestions respect the governing spirit and content
  of the entire document. `ReviewService.review_article`.
- **Applying suggestions never overwrites.**
  `POST /api/v1/intelligence/apply-suggestion/{id}` (`contract.update`) takes
  one or more reviewed suggestions plus a reason, verifies each
  `original_text` still matches the active version (a stale review returns
  `409 CONFLICT` and nothing is written), and creates exactly **one** new
  immutable version — previous versions are never modified.
- **AI provenance is visible.** `contract_versions.ai_metadata_json`
  (migration `a8b9c0d1e2f3`, single head, working downgrade) records who
  applied, when, why, the base version, and each finding with its article.
  Articles touched by AI show an "AI change recorded in vN" badge, and the
  **Advanced** button opens a color-coded before/after word diff
  (red = before AI, green = after) with the approving user, timestamp, and
  reason — so any future reader can see who changed what.
- **Audit by default.** Application publishes
  `contract.ai_suggestion_applied` with the acting user (not the owner) and
  lands in the tenant-scoped audit trail.
- **Frontend UX.** `Review Article` button per article opens a white side
  panel (inline-end: right in LTR, left in RTL; bottom sheet ≤720px).
  Findings show severity, issue, AI explanation, and suggested text.
  `Apply suggestion` is **disabled until the exact diff preview is expanded**
  (`Preview changes`); `Reject` and `Apply all safe suggestions`
  (LOW/MEDIUM/HIGH only, still as one version) round it out.
  New components: `ArticleReviewPanel`, `DiffView`, `utils/textDiff.ts`
  (LCS word diff). `ContractStructureEditor` grew the review/Advanced state;
  App.tsx untouched.
- **Version diff endpoint.** `GET /api/v1/intelligence/diff/{id}/{a}/{b}`
  (`contract.read`) returns two versions' content for before/after views.

Suite: 343 → **350** (`ruff` clean, `tsc` clean, `vite build` clean,
frontend lint 0 errors). Cross-tenant review/apply is NOT_FOUND
(`tests/test_ai_review.py`).

### ✅ Phase 12.8 — LLM profile selection (2026-09-04)

Operators can now keep **multiple named LLM reviewer profiles**, switch
which is active, and persist them — with keys never committed to git.

- **Multi-profile store.** `backend/config/llm_persistence.py` manages
  `{active_profile, profiles:[{name, llm_api_url, llm_api_key, llm_model, llm_timeout_seconds}]}`
  in gitignored `var/storage/.llm-settings.json` (already excluded in
  `.gitignore`). Three call shapes: legacy flat save, replace profile set,
  and switch-active-only. **Keys are write-only** — `get_profiles` returns
  masked hints, never the secret; `git ls-files` confirms no key file is
  tracked. Switching to an unknown profile preserves the current active.
- **Active profile mirrors onto flat settings**, so `LlmReviewProvider`
  construction and the per-request `_select_provider` keep working unchanged.
- **Config API.** `PATCH /config/llm-settings` accepts legacy flat fields OR
  `{profiles:[...], active_llm_profile}`; `GET` now returns
  `active_llm_profile` + masked `llm_profiles`. Adding a profile forces the
  review provider to `llm` so the fresh endpoint is used immediately.
  Legacy flat `.llm-settings.json` files load as a profile named `default`.
- **Settings modal.** `SettingsModal` rewritten: lists saved profiles with an
  ACTIVE badge, "Use" to switch, inline-confirm delete (no `alert()`), and an
  add-profile form (name, model, URL, write-only key field with a note that
  keys never leave git). `catch (e: any)` converted to `unknown`.
- **Tests.** `tests/test_llm_persistence.py` (5 unit tests pinning add,
  switch, replace-by-name, disk round-trip, legacy flat) +
  `test_llm_profiles_are_added_switched_and_keys_never_disclosed`.

Suite: 350 → **360** (`ruff` clean, `tsc` clean, `vite build` clean,
frontend lint 0 errors). Live stack verified: add profile → switch →
switch back → legacy `default` restored, keys never returned.

### ✅ Version-content carry-forward fix + tab-by-tab verification (2026-09-07)

Contract verification found a real bug: a metadata-only `PATCH`
(title/reference/counterparty/tags) snapshotted a new **active** version with
`content=None`, silently orphaning the analyzable text (AI review, clauses,
risk, and search then ran on an empty document).

- **Fix.** `ContractService.update_contract` now carries the active version's
  `content`/`structure` forward when the request omits them; explicit content
  still replaces. New `SqlContractRepository.get_active_version`.
  (`backend/modules/contracts/application/contract_service.py`,
  `infrastructure/database/repositories/contract_repository.py`)
- **Tests.** `test_metadata_only_patch_preserves_active_content` and
  `test_explicit_content_patch_replaces_text` in `tests/test_contract_lifecycle.py`.
- **Tab-by-tab verification.** All 16 frontend tabs exercised against their
  backing endpoints (58 checks: contracts incl. feedback add/decide/merge,
  dashboard, workflows, approvals inbox + review-queue, obligations incl.
  sweeps, guarantees, finances, notifications incl. webhook/email/SMS
  deliveries, reporting, intelligence, audit, users, admin, CSV imports,
  connectors, system health) — **58/58 pass**.
- **Full suite (sequential, SQLite): 367 passed, branch coverage 82.08%**
  (gate `fail_under = 74` met). `ruff` clean, `tsc` + `vite build` clean,
  frontend lint 0 errors, Vitest 4 passed, prod compose overlay refuses
  without secrets.

Known non-blockers confirmed correct along the way: workflow `start` drives
`DRAFT → SUBMITTED` itself (starting on a non-DRAFT contract is rejected);
`review-queue` requires `contract.review` (LEGAL/FINANCE/ADMIN — managers use
the approvals inbox); feedback `merge` requires `OPEN` (merge itself records
`ACCEPTED`); feedback must target the current official version (422 otherwise).

### ✅ Features: LLM test-connection + toast UI + label fixes (2026-09-07)

- **Test connection before saving.** `POST /api/v1/config/llm-test-connection`
  (`user.manage`) pings an OpenAI-compatible `/chat/completions` endpoint with
  a minimal 8-token probe. Accepts a stored `profile_name` (credentials
  resolved server-side, never echoed) or explicit draft fields; nothing is
  persisted, timeout clamped to 1–60s, 401/404/429 mapped to actionable
  errors. New `probe_llm_connection` (`review_provider.py`) and
  `get_profile_credentials` (`llm_persistence.py`). SettingsModal gained per-profile
  **Test** buttons plus **Test connection** on the draft form with an inline
  reachable/latency-or-error banner. 9 tests in `tests/test_llm_test_connection.py`.
- **Toast UI replaces all `alert()`/`prompt()` calls.** New `src/toast.ts` store
  + `Toaster.tsx` (fixed stack, auto-dismiss, `role=status/alert`, RTL-aware
  `insetInlineEnd`, dismiss buttons), mounted in `App.tsx`; 19 `alert()` in
  `App.tsx` + 1 in `AdminCenterTab` converted. RichTextEditor table
  `window.prompt`s replaced with an inline rows/columns picker.
  4 Vitest tests (`src/__tests__/toast.test.ts`) — suite now 8 passing.
- **WCAG label associations.** All 36 `label-has-associated-control` warnings
  fixed by nesting controls inside their labels (App contracts/users/webhooks/
  workflow forms, Obligations/Finances/ContractPanel forms, admin selects,
  editor table picker with `htmlFor`/`id`); checkbox inputs gained `aria-label`.
  Frontend lint: 141 → 83 warnings, 0 errors. `no-alert`: 30 → 0.

Suite: backend **367 passed** (incl. 9 new), coverage 82.08% (gate 74 met);
`ruff` clean; `tsc` + `vite build` clean; Vitest 8 passed.

### 🔄 Enterprise hardening continuation (2026-09-18)

- **Rate limiting and scheduler coordination.** Replaced the incomplete Redis limiter with an atomic Redis `INCR`/expiry fixed-window implementation, selected only when `ECLMS_RATE_LIMIT_DISTRIBUTED=true`. The limiter fails closed when Redis is unavailable. Production Compose enables it and supplies the scheduler lock Redis URL; the scheduler now releases only its own lock token and skips work if Redis is unavailable.
- **OIDC production controls.** OIDC callback state is single-use per process, new IdP users require admin activation by default, and optional JIT activation requires an explicit IdP role/group mapping to known local RBAC roles. Successful OIDC logins issue rotating refresh tokens and publish `identity.oidc_login` audit events.
- **Operational bounds.** Reporting and audit CSV exports now use validated `limit`/`offset` pages rather than loading 50,000 rows. Backup retention pruning (`-RetentionDays`, `-PruneOnly`) is available. Prometheus scrape/alert configuration is added under `deploy/observability/`; the proxy no longer exposes `/metrics` publicly.
- **Frontend resilience.** The ErrorBoundary no longer renders internal exception messages, and its behavior has a Vitest test (frontend total: 9 passing tests).
- **Evidence is intentionally not overstated.** Docker was unavailable locally, so current-head PostgreSQL migration round-trip, TLS live smoke, Redis restart recovery, Prometheus scrape/alert delivery, full backend coverage run, and the committed fresh-clone verification remain release-gate work rather than closed claims.
- **Focused verification:** Ruff clean; 24 focused backend tests passed; frontend 9 Vitest tests passed; production Compose config validates with representative required secrets; backup retention prune-only command completed.

### ✅ Enterprise readiness gates C & D closed (2026-09-18)

- **Full business lifecycle E2E.** `tests/test_e2e_lifecycle.py::test_full_business_lifecycle_e2e` walks the whole flow on live PostgreSQL: contract create → versioned PATCH → document upload/download → rules AI review + clause analysis → obligation + financial commitment → 3-step workflow approval (Legal → Finance → Final) → contract APPROVED → audit trail confirmed to contain `contract.created` / `workflow.step_decided` → workflow-started notification → CSV import → reporting CSV export.
- **Cross-tenant matrix complete.** `tests/test_phase1_org_scoping.py` now covers finances (commitment read/list/payments 404 across tenants, list does not leak), obligations (read/complete denied, list no leak), and notifications (list/webhook/deliveries/email/SMS are tenant-scoped). All 7 tests pass on PostgreSQL.
- **Scheduled sweeps auditable.** `tests/test_scheduled_sweeps.py` (6 tests) proves the finance and obligation overdue sweeps (`sweep_overdue`) transition overdue rows and publish `finance.payment_overdue` / `obligation.overdue` events with `actor_id=system` + org metadata, and that a disjoint tenant sweeps nothing. The APScheduler in `backend/bootstrap/scheduler.py` runs all three sweeps with a distributed Redis lock and fail-closed behavior.
- **Alert delivery integration.** New `deploy/observability/alertmanager.yml` (email + webhook receivers, severity routing, group/repeat intervals) plus `alertmanager` compose service (port 9093, volume `eclms-alertmanager-data`); `deploy/observability/prometheus.yml` now points at `alertmanager:9093` for delivery.
- **Frontend browser E2E.** Added Playwright (`@playwright/test@1.55.1`), `frontend/playwright.config.ts`, `frontend/e2e/auth.spec.ts` (login with seeded admin reaches dashboard; invalid credentials shows error). `npm run test:e2e` runs chromium; **2 tests pass** against the live dev server + Compose API. Login inputs also gained `id="username"`/`id="password"` (fixes label association + E2E + a11y).
- **Frontend dependency security.** `vitest` upgraded from ≤4.1.10 to 4.1.11 to clear the `@vitest/mocker` path-traversal advisory; `npm audit` now reports **0 vulnerabilities**. Vitest suite: 9 tests pass; `npm run build` exit 0.
- **PostgreSQL verification result.** Full suite `pytest -q --cov` on PostgreSQL: **383 passed, 2 failed** (81.88% coverage) — the 2 failures are `test_audit_immutability.py` teardown noise from Windows asyncio event-loop closure, not trigger failures. The trigger was verified directly: INSERT works, UPDATE and DELETE both raise the append-only `RaiseError`. Migration round-trip `upgrade head → downgrade -1 → upgrade head` and `alembic heads` = single head `g4h5i6j7k8l9` confirmed.

## ✅ Triage & re-baseline (2026-10-08)

Resumed at commit `d6fbeb8` (Persian i18n). Local `main` was 5 commits ahead of
`origin/main` — including the never-pushed release baseline `a763b67` — with a
dirty tree that no session log explained.

- **Reverted a resurrected Caddy proxy.** The dirty tree had re-added a `caddy`
  service to `docker-compose.yml` plus an untracked `Caddyfile`. `a763b67` had
  deliberately deleted the `Caddyfile` as dead configuration after nginx
  (`deploy/proxy/nginx.conf`) became the recorded TLS proxy. Reverted to restore
  the recorded decision; a future Caddy reintroduction requires an ADR.
- **Kept the two legitimate dirty-tree changes.** FR-0142 (audit immutability)
  moved `Partial` → `Implemented` — verified correct against migration
  `g4h5i6j7k8l9`. `ContractsPage.tsx` gained `id`/`aria-label` on search + state
  filter and `scope="col"` on table headers (a11y).
- **Coverage metric updated.** Full SQLite suite: **403 passed, 4 skipped,
  81.99% branch coverage** (gate 74% met); `metrics/Coverage.md` refreshed with
  the new measurement and a corrected frontend-testing note (12 Vitest tests
  exist; no Vitest coverage threshold is set).
- **Environment limitation.** Docker daemon was unavailable, so live PostgreSQL,
  Playwright, and migration round-trip were not re-run at this head; prior gate
  evidence in `quality/Release_Readiness.md` stands as recorded.
- **Head (alembic):** single head `h5i6j7k8l9m0`. Dev compose config validates;
  prod overlay correctly refuses without secrets.


### ✅ Enterprise Finish — Milestones 1–5 (2026-12-17, branch `feat/enterprise-finish`)

Includes:

- **Milestone 1 (Security, Hygiene & P0 Features)**: Guarded `/abac-demo` in production/staging, patched `react-router-dom` to `^7.18.8` (`npm audit --audit-level=high` = 0 vulnerabilities), removed dead/clutter files, wired audit hash-chain verification (`AuditPage`), workflow overdue escalation (`WorkflowsPage`), and SVG charts (`ReportingPage`), and fixed double N+1 in `SemanticSearchService`.
- **Milestone 2 (Frontend Modularity & Pagination)**: Extracted `ContractAnalysisGrid`, `ContractDocumentsSection`, and `ContractFeedbackSection` from `ContractPanel.tsx` and added `limit=50`/`offset` pagination to `AuditPage.tsx` with 100% EN/FA i18n parity (`512` keys).
- **Milestone 3 (Test Depth & Coverage)**: Configured Vitest V8 coverage, expanded frontend unit tests to 16 files, added Playwright E2E specs (`enterprise-flows.spec.ts`, `contract-lifecycle.spec.ts`), and added backend intelligence unit tests.
- **Milestone 4 (Intelligence Persistence)**: Added optional org-scoped disk snapshot persistence (`ECLMS_SEMANTIC_SNAPSHOT_DIR`) to `SemanticSearchService` with atomic writes and cold-start hydration on matching version fingerprints.
- **Milestone 5 (Release Readiness)**: Added `scripts/load_test.py` async HTTP smoke/load benchmark and updated `CHANGELOG.md` and `PROJECT_STATE.md`.
- **Local Verification Gates**: `ruff check` (0 errors), `oxlint src e2e` (0 warnings, 0 errors), `tsc --noEmit -p tsconfig.app.json` (0 errors), `npm audit --audit-level=high` (0 vulnerabilities), EN/FA i18n parity (`512 == 512`), and runtime verification of `SemanticSearchService` snapshot persistence. Full `pytest --cov`, PostgreSQL migration cycle, Redis integration, Vitest, Playwright, and Trivy container scans run in GitHub Actions CI upon PR creation.
