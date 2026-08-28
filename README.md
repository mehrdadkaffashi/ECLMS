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

## Quick Start (Docker Compose)

```bash
docker compose up --build
```

This starts five services:

| Service | URL / Port | Notes |
|---|---|---|
| API | http://localhost:8000 (`/health`, `/api/v1/...`) | Bootstrap dev user `admin` / `admin` — **development only**, suppressed in production/staging |
| PostgreSQL | localhost:5433 | Volume `eclms-compose-pgdata` |
| Redis | localhost:6379 | Volume `eclms-compose-redisdata` |
| Keycloak | http://localhost:8080 | Demo realm `eclms` (`admin` / `admin`) |
| Proxy (frontend) | http://localhost | nginx: serves the built SPA, proxies `/api` (HTTP only; TLS is not yet configured) |

Production-style stack:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile production up --build
```

The production overlay declares `ECLMS_ENVIRONMENT=production`, which activates the
settings validator. It requires `ECLMS_JWT_SECRET`, `ECLMS_CORS_ORIGINS`,
`ECLMS_DB_PASSWORD`, `ECLMS_OIDC_CLIENT_SECRET`, and
`ECLMS_KEYCLOAK_ADMIN_PASSWORD` with no defaults, and the bootstrap admin account is
not created. See `DEPLOYMENT.md`.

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
pytest              # 231 tests (backend modules + integration suite)
ruff check .        # Python lint
cd frontend && npm run lint && npm run build   # frontend lint + typecheck + build
```

Coverage is not yet measured — see `docs/29_Remediation_Roadmap.md` item 7.4.

CI runs three jobs on every push (`.github/workflows/ci.yml`): backend
(ruff + pytest), migrations (PostgreSQL upgrade/downgrade round-trip), and frontend
(lint + typecheck + build).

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
docs/             Specifications and design documents
architecture/     ADRs, C4 model, sequence diagrams
```

## Documentation

- `DEPLOYMENT.md` — runtime topology, environment reference, operations
- `PROJECT_STATE.md` — phase-by-phase implementation status
- `docs/29_Remediation_Roadmap.md` — current completion assessment, phased plan, and
  the register of documentation-vs-code contradictions. **Start here.**
- `SESSION_LOG.md` — detailed development history
- `docs/` — module specifications and the product roadmap
- `quality/Release_Readiness.md` — release gate checklist
