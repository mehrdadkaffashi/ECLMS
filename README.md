# ECLMS — Enterprise Contract Lifecycle Management System

> **Proprietary and confidential.** This repository and its contents are for
> internal use only. All rights reserved.

A modular-monolith platform for the full contract lifecycle: drafting from
templates, structured review and approval workflows, obligations and financial
commitments, AI-assisted risk review, and complete audit trails — built for
on-premises deployment with cloud-compatible storage.

## Highlights

- **Contract lifecycle** — contracts with versioning, templates (including
  organization Word templates), guarantees, review feedback, and document
  export to DOCX/PDF.
- **Workflow engine** — serial and parallel approval steps, conditional steps,
  pause/resume, delegation, escalation with SLA sweeps, executive sign-off.
- **Access control** — RBAC (admin / contract manager / viewer roles),
  ABAC policies, organization scoping (multi-tenancy), and optional OIDC
  single sign-on (Keycloak, Auth0, Dex, Okta).
- **Obligations & finances** — obligation tracking, financial commitments,
  payments, and guarantee monitoring.
- **Intelligence** — clause analysis, risk scoring, semantic search, and
  AI-assisted contract review (rule engine plus configurable LLM providers).
- **Notifications** — in-app notifications, webhooks (HMAC-signed with retry
  and backoff), SMTP email, and SMS delivery.
- **Audit & reporting** — append-only audit events with CSV export,
  dashboards and report endpoints, Prometheus metrics.
- **Data import** — CSV import for contracts, obligations, and commitments;
  audit CSV export.

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.11, FastAPI, Pydantic v2, SQLAlchemy 2 (async), Alembic |
| Database | PostgreSQL 16 (asyncpg), Redis 7 (durable event bus) |
| Frontend | React 19, TypeScript, Vite |
| Auth | JWT + bcrypt, RBAC/ABAC, OIDC (Keycloak) |
| Storage | Local filesystem or S3-compatible object storage |
| Runtime | Docker Compose (dev + prod), nginx reverse proxy, GitHub Actions CI |

## Docker Compose overview

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

This starts the local development stack, including the API, database, Redis, Keycloak, migration job, and HTTP frontend proxy:

| Service | URL / Port | Notes |
|---|---|---|
| API | http://localhost:8000 (`/health`, `/api/v1/...`) | Bootstrap dev user `admin` / `admin` — **development only**, suppressed in production/staging |
| PostgreSQL | localhost:5433 | Volume `eclms-compose-pgdata` |
| Redis | localhost:6379 | Volume `eclms-compose-redisdata` |
| Keycloak | http://localhost:8080 | Demo realm `eclms` (`admin` / `admin`) |
| Proxy (frontend) | http://localhost or http://127.0.0.1:8081 | nginx serves the built SPA and proxies `/api` over local HTTP |

Production-style stack:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile production up --build
```

The production overlay declares `ECLMS_ENVIRONMENT=production`, which activates the
settings validator. It requires `ECLMS_JWT_SECRET`, `ECLMS_CORS_ORIGINS`,
`ECLMS_DB_PASSWORD`, `ECLMS_OIDC_ISSUER`, `ECLMS_OIDC_REDIRECT_URI`,
`ECLMS_OIDC_CLIENT_SECRET`, and
`ECLMS_KEYCLOAK_ADMIN_PASSWORD` with no defaults, and the bootstrap admin account is
not created. When OIDC is enabled, its issuer, redirect URI, client ID, and client
secret must be configured as a complete set. Production Keycloak uses the shared
PostgreSQL service; fresh database volumes create its `keycloak` database through
`deploy/db/init`. See `DEPLOYMENT.md`.

## Reliable local Docker access

Use this section as the canonical local startup procedure.

For local development, use the development overlay. It deliberately serves HTTP
so it does not require local TLS certificates or browser certificate exceptions.
The default Compose file is retained for production-style TLS deployments.

```powershell
# From the repository root
 docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
 docker compose -f docker-compose.yml -f docker-compose.dev.yml ps
```

Open the application at:

- http://localhost
- http://127.0.0.1:8081

The API health check is http://127.0.0.1:8000/health and interactive API docs are
http://127.0.0.1:8000/docs. Sign in to the development environment with
`admin` / `admin`. The development overlay enables three demo contracts through
`ECLMS_SEED_DEMO_DATA=true`; this flag is disabled by default outside Compose.
LLM settings saved from the admin UI are stored in the persistent Docker storage volume as `var/storage/.llm-settings.json`; this runtime secret file is excluded from Git.

If the page refuses to connect, run:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml ps -a
docker compose -f docker-compose.yml -f docker-compose.dev.yml logs --tail=100 api proxy
```

If another process owns port 80 or 8081, stop it or change the host-side ports in
`docker-compose.dev.yml` (the right-hand container port remains `80`). To stop
the stack without deleting its database volumes:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```
## Quick Start (Development)

Backend:

```bash
python -m venv .venv
.venv\Scripts\activate          # Windows
pip install -e ".[dev]"
uvicorn backend.main:app --reload
```

Frontend:

```bash
cd frontend
npm install
npm run dev
```

Configuration is environment-driven (`ECLMS_*` variables, Pydantic settings).
See `.env.example` for every key and `DEPLOYMENT.md` for the full reference.

## Tests & Lint

```bash
pytest --cov        # branch coverage; the enforced floor is in pyproject.toml
ruff check .        # Python lint
cd frontend && npm run lint && npm run build   # frontend lint + typecheck + build
```

The coverage gate in `pyproject.toml` is a ratchet — raise it as coverage
improves, never lower it. History in `metrics/Coverage.md`; do not treat old
test counts or historical percentages as current evidence. Frontend unit tests
run via Vitest (`cd frontend && npm test`; 19 files / 41 tests passing as of
Phase 0) alongside Playwright E2E specs in `frontend/e2e/`.

CI runs seven jobs on every push (`.github/workflows/ci.yml`): backend
(ruff + pytest + coverage gate), migrations (PostgreSQL upgrade/downgrade
round-trip), redis (durable transport integration), frontend (lint + typecheck +
build), dependency audit, CodeQL, and Docker build for both images.

## Project Layout

```
backend/
  core/           Shared kernel: entities, events, exceptions, security, logging
  config/         Runtime configuration (pydantic-settings)
  api/            Gateway, middleware, security, ABAC, versioning
  bootstrap/      Application factory + module container
  modules/        Bounded contexts: identity, contracts, workflow, documents,
                  finances, obligations, import, reporting, intelligence,
                  audit, notifications, integration
frontend/         React 19 + Vite SPA
infrastructure/   Database, storage, messaging provider contracts
shared/           Cross-cutting types and utilities
deploy/           Keycloak realm, proxy config
docs/             Specifications, requirements, and the remediation roadmap
architecture/     ADRs, C4 model, sequence diagrams
standards/        Coding, API, security, testing, localization standards
quality/          Release gate and definition of done
metrics/          Measured coverage
.opencode/skills/ Project workflows encoded as agent skills
```

## Documentation

- **`docs/UX_FLOW_SPEC.md`** — locked 62-point V1 enterprise UX, workflow,
  localization, security, and incremental UI roadmap. **Start here.**
- **`docs/29_Remediation_Roadmap.md`** — remediation history and baseline
  register.
- `docs/11_Functional_Requirements.md` — functional requirements mapped to code
- `docs/07_Roles.md` & `docs/28_Contract_Manager_Workflow.md` — role baseline and
  core contract manager workflow
- `DEPLOYMENT.md` — runtime topology, environment reference, and operations
- `CONTRIBUTING.md` — the non-negotiables and why each exists
- `quality/Release_Readiness.md` — release gate and evidence rule
- `quality/Definition_of_Done.md` — what "done" means here
- `architecture/ADR/` — ADR-001 to ADR-009
- `docs/archive/` — historical constitution, superseded specs, and meta drafts
- `metrics/Coverage.md` — measured coverage and its history
- `PROJECT_STATE.md` — phase-by-phase implementation status
- `SESSION_LOG.md` — development history with decisions and verification output
