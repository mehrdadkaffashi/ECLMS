# ECLMS Deployment Architecture (Implementation)

**Document ID:** DEP-001
**Status:** Implemented (matching the current codebase)
**Related:** `architecture/deployment/` (conceptual package), ADR-001 (PostgreSQL), ADR-004 (Modular Monolith), ADR-005 (On-premises first, cloud-compatible)

---

## 1. Purpose

This document describes how the **implemented** ECLMS system is deployed and
operated.  The `architecture/deployment/` package defines the conceptual,
technology-independent deployment architecture; this document records the
concrete, verified implementation and the operational procedures that
accompany it.

The system is a **modular monolith** (ADR-004): a single FastAPI application
process hosts all modules (identity, contracts, documents, workflow, audit,
notifications, integration), backed by PostgreSQL (ADR-001) and a pluggable
file storage provider.

---

## 2. Runtime Topology

```
Clients (browser / API consumers)
        │  HTTPS
        ▼
Reverse Proxy / Load Balancer (optional in dev)
        │
        ▼
┌──────────────────────────────┐
│  Application Server           │
│  uvicorn  backend.main:app    │
│  (Modular Monolith)           │
│   - REST API  /api/v1         │
│   - Business logic / workflow │
│   - RBAC authorization        │
│   - Event bus (in-process)    │
└──────────────┬───────────────┘
               │
       ┌───────┴───────┐
       ▼               ▼
 PostgreSQL         File Storage
 (transactions,      (documents,
  workflow state,     contract files)
  audit, history)
```

Deployment responsibilities:

| Component | Role |
|---|---|
| Application server | One deployable process; hosts all modules, the workflow engine, RBAC, validation, audit. Stateless except for in-process event bus (no sticky sessions required). |
| PostgreSQL | System of record: contracts, versions, users, roles/permissions, workflows, history, audit events, documents metadata. |
| File storage | Immutable document blobs behind the `StorageProvider` contract (`LocalStorageProvider` today). |

There is no separate background-worker process yet; the workflow SLA-escalation
sweep (`POST /api/v1/workflows/escalate-overdue`) is a scheduler entry point
intended to run on a timer.

---

## 3. Environment Configuration

All configuration is environment-driven via the `ECLMS_` prefix (Pydantic
`BaseSettings`, `backend/config/settings.py`).  A `.env` file may supply
values; the committed `.env.example` documents the keys.

| Variable | Default | Purpose |
|---|---|---|
| `ECLMS_ENVIRONMENT` | `development` | Runtime environment label |
| `ECLMS_LOG_LEVEL` | `INFO` | Log verbosity |
| `ECLMS_JSON_LOGS` | `true` | Structured JSON log output |
| `ECLMS_OTEL_ENABLED` | `false` | Enable OpenTelemetry HTTP tracing; disabled unless explicitly configured |
| `ECLMS_OTEL_SERVICE_NAME` | `eclms-api` | Service name attached to spans |
| `ECLMS_OTEL_EXPORTER_ENDPOINT` | empty | OTLP HTTP trace endpoint, for example `http://collector:4318/v1/traces`; empty uses the local console exporter |
| `ECLMS_OTEL_SAMPLE_RATE` | `1.0` | Trace sampling ratio from `0.0` to `1.0` |
| `ECLMS_JWT_SECRET` | dev-only value (must rotate) | Token signing secret |
| `ECLMS_ACCESS_TOKEN_EXPIRE_MINUTES` | `15` | Access-token lifetime |
| `ECLMS_REFRESH_TOKEN_EXPIRE_DAYS` | `14` | Refresh-token lifetime |
| `ECLMS_DATABASE_URL` | `postgresql+asyncpg://eclms:eclms@localhost:5432/eclms` | Async SQLAlchemy DSN |
| `ECLMS_DATABASE_ECHO` | `false` | SQL echo |
| `ECLMS_DATABASE_POOL_SIZE` | `10` | Asyncpg pool size |
| `ECLMS_DATABASE_MAX_OVERFLOW` | `20` | Pool overflow |
| `ECLMS_STORAGE_ROOT` | `./var/storage` | Document blob root |
| `ECLMS_STORAGE_BACKEND` | `local` | Storage provider: `local` filesystem or `s3` object storage |
| `ECLMS_IMPORT_MAX_BYTES` | `10485760` | Maximum CSV import request size |
| `ECLMS_IMPORT_MAX_ROWS` | `50000` | Maximum CSV rows processed per import |
| `ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED` | `false` | Required as `true` for production/staging local storage only after encrypted host-volume protection is verified |
| `ECLMS_WEBHOOK_ENCRYPTION_KEY` | empty | Fernet key used to encrypt webhook secrets at rest; required in production/staging and must be stored in the deployment secret store |
| `ECLMS_S3_BUCKET` / `ECLMS_S3_REGION` / `ECLMS_S3_ENDPOINT_URL` / `ECLMS_S3_ACCESS_KEY_ID` / `ECLMS_S3_SECRET_ACCESS_KEY` | — | S3 bucket, region, optional endpoint URL, and credentials (MinIO/LocalStack/AWS) |
| `ECLMS_S3_SERVER_SIDE_ENCRYPTION` / `ECLMS_S3_KMS_KEY_ID` | `AES256` / — | Server-side encryption for S3 objects; use `aws:kms` with a KMS key ID for managed keys |
| `ECLMS_EMAIL_ENABLED` | `false` | Enable outbound SMTP email |
| `ECLMS_SMTP_HOST` / `ECLMS_SMTP_PORT` / `ECLMS_SMTP_USER` / `ECLMS_SMTP_PASSWORD` / `ECLMS_SMTP_FROM` | `localhost` / `587` / empty / empty / `eclms@eclms.local` | SMTP server and sender config |
| `ECLMS_OIDC_ENABLED` | `false` | Enable OIDC external IdP login |
| `ECLMS_OIDC_ISSUER` / `ECLMS_OIDC_CLIENT_ID` / `ECLMS_OIDC_CLIENT_SECRET` | empty | OIDC provider issuer URL, client id, and secret; required together when OIDC is enabled in production/staging |
| `ECLMS_OIDC_SCOPES` | `openid,email,profile` | Comma-separated OIDC scopes string |
| `ECLMS_OIDC_REDIRECT_URI` | empty | OIDC callback redirect URI; required with the issuer, client id, and secret when OIDC is enabled in production/staging |
| `ECLMS_OIDC_DEFAULT_ORG` | `org-default` | Organization assigned to new OIDC users |
| `ECLMS_CORS_ORIGINS` | `[]` (none) | JSON array of allowed browser origins. `*` is **rejected** in production/staging |
| `ECLMS_LOGIN_RATE_LIMIT_REQUESTS` / `ECLMS_LOGIN_RATE_LIMIT_WINDOW_SECONDS` | `10` / `60` | Dedicated brute-force limit for login attempts per client |
| `ECLMS_TRUSTED_PROXY` | `false` | Honor `X-Forwarded-*` + emit HSTS (true only behind a TLS reverse proxy) |
| `ECLMS_SEED_DEV_ADMIN` | `true` | Create the bootstrap `admin` account. **Forced to `false`** in production/staging regardless of this value |
| `ECLMS_DEV_ADMIN_USERNAME` / `ECLMS_DEV_ADMIN_PASSWORD` | `admin` / `admin` | Bootstrap account credentials (development only) |
| `ECLMS_AI_REVIEW_PROVIDER` | `rules` | `rules` = deterministic in-process analyzer, no external calls; `llm` = OpenAI-compatible endpoint |
| `ECLMS_LLM_API_URL` / `ECLMS_LLM_API_KEY` / `ECLMS_LLM_MODEL` / `ECLMS_LLM_TIMEOUT_SECONDS` | empty / empty / `gpt-4o-mini` / `30` | LLM provider config. The key is **write-only over the API**: `GET /api/v1/config/llm-settings` returns only presence and a masked hint |

**Security:** secrets must never be committed.  In development the JWT secret
is an explicit insecure default; production must supply a strong secret
(secret store or environment injection).

### Observability

The API exposes Prometheus-compatible metrics at `/metrics` and health probes at
`/live`, `/ready`, and `/health`. OpenTelemetry tracing is opt-in. Set
`ECLMS_OTEL_ENABLED=true` only when the deployment has a collector or when a
local operator intentionally wants console spans. The exporter endpoint must
be injected as deployment configuration; contract content and credentials are
never added as application span attributes.

`ECLMS_ENVIRONMENT=production` (or `staging`) activates the settings validator,
which refuses to start when the JWT secret is missing, is the dev marker, or is
shorter than 32 characters, when `ECLMS_CORS_ORIGINS` contains a wildcard, or
when OIDC is enabled without a complete issuer/client/secret/redirect-URI configuration.
It also disables bootstrap-admin seeding. Setting the environment correctly is
therefore a security control, not a label: the production compose overlay
declares it explicitly.

The production Keycloak service runs in production mode and stores identity data
in PostgreSQL (`keycloak` database). Fresh PostgreSQL volumes create that database
from `deploy/db/init/01-keycloak-database.sh`; existing volumes require the
database to be created through the normal database-administration process before
starting the production profile.

**Selecting the `llm` review provider sends contract text to a third party.**
Only `POST`/`PATCH` from a `user.manage` holder can change the endpoint, and the
change is recorded as a `config.llm_settings_updated` audit event.

---

## 4. Database Provisioning

PostgreSQL runs in Docker for development:

```
docker run -d --name eclms-postgres \
  -e POSTGRES_USER=eclms -e POSTGRES_PASSWORD=eclms -e POSTGRES_DB=eclms \
  -p 5432:5432 -v eclms-pgdata:/var/lib/postgresql/data \
  --restart unless-stopped postgres:16
```

Start/stop:

```
docker start eclms-postgres
docker stop eclms-postgres
```

The named volume `eclms-pgdata` preserves data across container restarts.

---

## 5. Schema Management (Alembic)

Schema changes use **one reversible Alembic migration per logical change**.
Apply migrations against the live database:

```
& .venv/Scripts/python.exe -m alembic upgrade head
```

Rollback a single migration:

```
& .venv/Scripts/python.exe -m alembic downgrade -1
```

Current chain (head): `b789652b8c89` (initial schema) →
`53c331530e3d` (workflow tables) → `a1b2c3d4e5f6` (Phase 2 workflow fields) →
`ebe4b66ae720` (notifications/webhooks) → `6dcb594622ee` (webhook deliveries).

`infrastructure/database/session.create_schema()` is **dev/test only**
(`Base.metadata.create_all`); it does not migrate existing tables and must
never replace Alembic in production.

---

## 6. Running the Application

Start the API server (development):

```
& .venv/Scripts/python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

Bootstrap sequence (see `backend/bootstrap/application.py`):

1. Configure logging from settings.
2. Build the module container and register services/events.
3. On startup: connect to the database. In deployed environments the schema is
   prepared exclusively by the one-shot `migrate` service (`alembic upgrade
   head`) before the API starts. `create_schema()` is used only when the
   explicit test/development setting `ECLMS_AUTO_CREATE_SCHEMA=true` is set.
   The application then seeds default roles/permissions and the default
   organization, and — only when
   `ECLMS_SEED_DEV_ADMIN` is true — the bootstrap admin account
   (`admin` / `admin`) if absent.
4. Mount module routers under `/api/v1` and activate health endpoints.

**Roles and permissions are always seeded** — they are part of the schema
contract. **The bootstrap admin account is development-only** and is suppressed
in production/staging by the settings validator; production provisions its first
administrator out of band.

Schema authority is deliberately singular: deployed environments run Alembic
before the API starts, while `Base.metadata.create_all` is restricted to the
explicit `ECLMS_AUTO_CREATE_SCHEMA` test/development path. The API does not run
`create_all()` implicitly and does not run `alembic upgrade head` in its own
startup lifecycle. This prevents model metadata from silently creating tables
that are absent from the migration chain.

### 6a. Docker Compose Stack

A `docker-compose.yml` runs the full stack: API (built from the `Dockerfile`),
PostgreSQL 16, and Redis 7 (for the durable event transport):

```
docker compose up -d --build
```

| Service | Container | Host port | Role |
|---|---|---|---|
| `api` | `eclms-compose-api` | `8000` | ECLMS modular monolith (uvicorn); starts after the one-shot `migrate` service completes |
| `db` | `eclms-compose-postgres` | `5433` | PostgreSQL 16 (named volume `eclms-compose-pgdata`); host `5432` is kept free for the standalone dev container |
| `redis` | `eclms-compose-redis` | `6379` | Redis 7 (named volume `eclms-compose-redisdata`) for `ECLMS_EVENT_TRANSPORT=redis` |
| `proxy` | `eclms-compose-proxy` | `80` (also `8081`) | nginx: serves the built SPA and proxies `/api` to the API. **HTTP only — no TLS.** See the TLS note in section 11 |

Health: `docker compose ps` shows all three `healthy`; `GET http://localhost:8000/health`
returns `database: ok`.

The base development stack defaults to the in-process transport
(`ECLMS_EVENT_TRANSPORT=memory`) and enables the scheduler for local demos.
The production overlay explicitly switches the event transport to Redis and
supplies the distributed scheduler lock URL, so multiple API replicas do not
run duplicate sweeps. The scheduler remains enabled in the base Compose
service (`ECLMS_SCHEDULER_ENABLED: 'true'`); disable it for API-only replicas
when operating a separate scheduler process.

To enable the durable Redis transport manually in a non-production deployment,
set:

```
ECLMS_EVENT_TRANSPORT: redis
```

Stop/teardown:

```
docker compose down        # stop and remove containers
docker compose down -v     # also remove volumes
```

The standalone development database (`eclms-postgres` on host port `5432`,
section 4) and the compose database (`eclms-compose-postgres` on `5433`) are
independent; use whichever matches your workflow.

---

## 7. Health Checks and Observability

| Endpoint | Purpose |
|---|---|
| `GET /health` | Global health: app name/version, database reachability (`ok`/`unavailable`), per-module health checks. |
| `GET /api/v1/{module}/health` | Per-module health check. |
| `GET /api/v1/audit/integrity` | Administrative verification of stored audit hashes without returning payloads. |
| `GET /api/v1/identity/roles` | Auth + role/permission listing. |

Logging is structured JSON with a `trace_id` correlated per request
(`X-Trace-Id` propagation).  Every domain event is persisted to the append-only
`audit_events` table, giving an auditable event stream independent of
application logs.

---

## 8. API Surface

All business APIs live under `/api/v1` and use the EXEC-006 response envelope:
HTTP 200 with `success: true|false`, `data`, `error` (with `code`), `trace_id`.
Errors are **not** returned as HTTP 4xx/5xx statuses from business endpoints.

| Module | Routes | Guard |
|---|---|---|
| identity | `POST /auth/login`, `GET /auth/me`, `POST|GET /users`, `GET /roles` | `user.manage` on user mgmt |
| contracts | `POST /contracts`, `GET /contracts`, `GET/PATCH /contracts/{id}`, `POST /contracts/{id}/transition`, `GET /contracts/{id}/versions` | `contract.create/read/update/transition` |
| documents | `POST /documents/upload`, `GET /documents/contract/{contract_id}` | `document.upload/read` |
| workflow | `POST /workflows/start`, `POST /workflows/{id}/transition`, `pause`, `resume`, `delegate`, `escalate`, `POST /workflows/escalate-overdue`, `GET /workflows/{id}`, `GET /workflows/{id}/history` | `contract.transition` / `contract.read` / `user.manage` |
| notifications | `GET /notifications`, `POST /notifications/{id}/read`, `POST|GET /notifications/webhooks`, `PATCH /notifications/webhooks/{id}` (rotate secret/deactivate) | `contract.read` / `user.manage` |

Webhook delivery: the integration module subscribes to the in-process event bus
and forwards matching events (exact event type or `*`) to each active
subscription, signing the JSON body with HMAC-SHA256
(`X-ECLMS-Signature` = hex of `HMAC-SHA256(secret, body)`). Every attempt is
recorded in `webhook_deliveries` (status code / error).

All cross-tenant access is scoped to the authenticated user's organization and
returns `NOT_FOUND` for entities in other orgs (ADR-003).

---

## 9. File Storage

Document blobs are stored under `ECLMS_STORAGE_ROOT` via
`infrastructure/storage/LocalStorageProvider`, behind the pluggable
`StorageProvider` contract.  Swapping in an object store requires no business
logic changes.  Files are hash-verified on upload; metadata lives in
PostgreSQL while content lives on disk.

---

## 10. Backup and Recovery

- **Database:** `pg_dump` against the `eclms-postgres` container, or snapshot
  the `eclms-pgdata` volume.  Restore via `pg_restore`/`psql`.
- **Files:** mirror `ECLMS_STORAGE_ROOT`; documents are immutable versions, so
  restore is idempotent.
- **Recovery order:** restore database → restore files → apply remaining
  migrations → start application → verify `/health` reports database `ok`.

Run a local, non-production restore drill after creating a dump:

```
.\scripts\backup\drill.ps1 -DumpFile .\var\backups\eclms-backup-<timestamp>.dump
```

The drill restores into a timestamped scratch database, verifies the Alembic
revision and public table count, then removes the scratch database. Use
`-KeepDatabase` only when investigating a failed drill. This validates the
backup artifact locally; production RTO/RPO evidence still requires a real
deployment and an operator-owned restore schedule.

The conceptual `architecture/deployment/06_Backup_Strategy.md` defines the
retention and verification policy targets.

### Verified drill (2026-08-15)

The recovery procedure was executed end to end against the Compose stack and
passed:

1. **Baseline** — row counts captured from the live database:
   users 7, contracts 13, contract_versions 16, audit_events 11.
2. **Backup** —
   `docker exec eclms-compose-postgres pg_dump -U eclms -d eclms -Fc -f /tmp/eclms-backup.dump`
   (custom format, 28 tables with data, ~1.9 MB), copied to the host as
   `var/backups/eclms-backup-20260815.dump`.
3. **Restore** — scratch database `eclms_restore_drill` created;
   `pg_restore -U eclms -d eclms_restore_drill --no-owner` completed clean;
   restored row counts matched the baseline exactly.
4. **Application verification** — a one-off API container started with
   `ECLMS_DATABASE_URL` pointing at the restored database: `/health` returned
   `ok` with `database: ok` and all 13 modules ok (startup migrations applied),
   and `POST /api/v1/identity/auth/login` with the seeded admin succeeded.
5. **Cleanup** — drill container and scratch database removed; the backup
   archive was retained as evidence.

Operational note: on Windows hosts using Git Bash, prefix container-path
commands with `MSYS_NO_PATHCONV=1` so `/tmp/...` is not rewritten to a host
path.

---

## 11. Security Posture

### TLS

The deployable nginx proxy mounts `deploy/tls`, validates the certificate and
key before startup, redirects port 80 to HTTPS, and publishes port 443. HSTS is
emitted only by the HTTPS server. Replace the development certificate with a
trusted certificate for the deployment hostname before exposing the stack.

The repository-root `Caddyfile` is not used by the compose stack; nginx is the
authoritative reverse proxy configuration.
to an untrusted network.

### Implemented controls

- Hardening response headers set by `SecurityHeadersMiddleware`:
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy`, and
  `Strict-Transport-Security` when `trusted_proxy` is enabled. **No
  `Content-Security-Policy` yet.**
- Secret validation fails fast: `ECLMS_JWT_SECRET` must be a 32+ character,
  non-default value, and `ECLMS_CORS_ORIGINS` must not contain a wildcard, when
  `ECLMS_ENVIRONMENT` is `production`/`staging` (`backend/config/settings.py`).
- CORS defaults to no allowed origins; each deployment states its own.
- The bootstrap `admin` account is created only in development and is
  suppressed by the settings validator in production/staging.
- PostgreSQL is private and not exposed to client networks.
- Secrets via environment/secret store; never in the repository. The compose
  files read every credential from the environment.
- JWT bearer authentication; RBAC route guards per module.
  `tests/test_phase69_hardening.py` walks the live route table and fails if any
  non-public endpoint answers an anonymous request.
- Per-step role authorization inside the workflow engine (separation of
  duties beyond the route guard).
- Tenant isolation: the organization is derived from the authenticated user,
  never from the request body. Contracts, documents, workflows, users,
  reporting, intelligence, the audit trail, and review-feedback decisions are
  all scoped and covered by cross-tenant denial tests.
- The LLM API key is write-only over the API: `GET /api/v1/config/llm-settings`
  returns presence and a masked hint, never the value. Changes require
  `user.manage` and emit an audit event.
- Audit events are recorded in the database and scoped by organization.

### Known gaps

- **Audit immutability is enforced at the PostgreSQL layer by the
  `audit_events_immutability` trigger, database `REVOKE UPDATE/DELETE` policy,
  and SHA-256 hash chaining in migration `h5i6j7k8l9`. Independent external
  audit storage remains an operational gap.
- **Identity and authorization actions are not audited.** The identity module
  publishes no events, so logins, failed logins, user creation, role changes,
  and permission denials do not appear in the trail.
- Refresh-token rotation and revocation are implemented; deployments must still
  protect the signing secret and token store.
- OIDC state, nonce, discovery endpoints, and `id_token` signature/claim
  validation are implemented; the IdP and redirect configuration remain
  deployment responsibilities.
- **Rate limiting is per-process** and flushes all clients' windows when the key
  map exceeds 4096 entries. There is no login-specific brute-force control.
- **Local storage is not application-encrypted at rest**; production deployments
  must use encrypted volumes or S3-compatible storage with
  `ECLMS_S3_SERVER_SIDE_ENCRYPTION` (AES256 by default, or `aws:kms`). Secret
  rotation remains an operational requirement of the deployment secret store.
  The settings validator now refuses production/staging local storage unless
  `ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED=true` is explicitly set after the
  host-volume encryption has been verified.
- The default `ADMIN`/`CONTRACT_MANAGER`/`VIEWER` roles must be reviewed against
  the 12 business roles in `docs/07_Roles.md` before release.

Each gap is tracked with a phase and task number in
`docs/29_Remediation_Roadmap.md`.

---

## 12. Scaling Path

The implementation matches `architecture/deployment/01_Deployment_Architecture.md`
scaling phases without application changes:

| Phase | Deployment |
|---|---|
| 1 (current) | Single application server + single PostgreSQL (Docker) |
| 2 | Separate reverse proxy, application server, database |
| 3 | Multiple application instances behind a load balancer (stateless app) |
| 4 | Enterprise: HA PostgreSQL, object storage, distributed caching, DR |

The application is stateless (no in-memory session state; JWT auth), so
horizontal scaling does not require sticky sessions.  The in-process event bus
and background-job entry points are the two components to externalize
(durable transport, dedicated scheduler) when scaling beyond a single process.

---

## 13. Verification

The deployment is continuously verified three ways:

1. **CI pipeline** (`.github/workflows/ci.yml`) — on every push/PR to `main`/`master`:
   - Backend job: `pip install -e ".[dev]"`, `ruff check`, `pytest tests/` (SQLite per test via conftest)
   - Migrations job: PostgreSQL 16 service, `alembic upgrade head`, `downgrade -1` and
     re-upgrade, `downgrade base` and re-upgrade
   - Frontend job: `npm ci`, `npm run lint`, `npm run build` (which is `tsc -b && vite build`)
2. **Test suite** — 231 pytest tests against a fresh SQLite database per test
   (`tests/`), ruff-clean. Scheduler and Redis transport stay off in CI
   (`ECLMS_SCHEDULER_ENABLED=false`, `ECLMS_EVENT_TRANSPORT=memory`), so the
   durable-event path is exercised only through a fake broker. **Coverage is not
   measured** (roadmap item 7.4).
3. **Live smoke test** — against the real PostgreSQL container: provisioning,
   RBAC, full approval workflow, parallel/conditional workflows, escalation
   sweep, document upload, history, versioned updates, org scoping.

---

## 14. Traceability

| Artifact | Relationship |
|---|---|
| ADR-001 | PostgreSQL as the system of record. |
| ADR-004 | Modular monolith deployed as a single process. |
| ADR-005 | On-premises-first with cloud-compatible abstractions (storage provider, env config). |
| `architecture/deployment/` | Conceptual deployment architecture this document realizes. |
| `backend/bootstrap/application.py` | Concrete bootstrap sequence. |
| `infrastructure/database/` | Connection, models, migrations, repositories. |
| `.env.example` | Documented runtime configuration. |
