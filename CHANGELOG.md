# Changelog

All notable changes to ECLMS are documented here. Dates are YYYY-MM-DD.

## 2026-12-17 - Enterprise Finish (Milestones 1-5)

- **Security & Production Hardening**:
  - Guarded `GET /api/v1/contracts/{contract_id}/abac-demo` to return `404` in `production`/`staging` environments with regression test coverage.
  - Upgraded `react-router-dom` from `6.30.6` to `^7.18.8`, clearing all high-severity `npm audit` advisories (`0` vulnerabilities).
  - Removed tracked legacy clutter (`AdminCenterTab.tsx`, `hello.py`, `tree_of_project.txt`).
- **Enterprise UI & Modularity**:
  - Added reusable SVG visualization components (`Charts.tsx`: `DonutChart`, `HorizontalBarChart`, `TrendBarChart`) to `ReportingPage.tsx`.
  - Wired `GET /api/v1/audit/integrity` hash-chain verification and `limit=50`/`offset` pagination in `AuditPage.tsx`.
  - Wired `POST /api/v1/workflows/escalate-overdue` overdue escalation trigger in `WorkflowsPage.tsx`.
  - Decomposed `ContractPanel.tsx` by extracting `ContractAnalysisGrid.tsx`, `ContractDocumentsSection.tsx`, and `ContractFeedbackSection.tsx`.
  - Maintained 100% EN/FA i18n parity (`512` keys in both locales).
- **Intelligence Performance & Persistence**:
  - Fixed double N+1 `list_versions()` query in `SemanticSearchService`, added empty-query short-circuit and `invalidate()`.
  - Added optional org-scoped disk snapshot persistence (`ECLMS_SEMANTIC_SNAPSHOT_DIR`) with atomic writes and cold-start fingerprint hydration.
- **Testing & Release Tooling**:
  - Enabled V8 coverage in `frontend/vitest.config.ts` and expanded frontend unit tests to 16 Vitest files (`Charts`, `AuditPage`, `ReportingPage`, `WorkflowsPage`, `LoginPage`, `DashboardTab`, `ContractAnalysisGrid`, `ContractDocumentsSection`, `ContractFeedbackSection`, `ContractAccessPanel`, `FinancesTab`, `ObligationsTab`, plus existing suites).
  - Added Playwright E2E specs (`enterprise-flows.spec.ts`, `contract-lifecycle.spec.ts`) and expanded backend intelligence unit tests.
  - Added `scripts/load_test.py` for async API concurrency and p50/p95/p99 latency verification.

## 2026-09-28 - Persian i18n (FR-0210)

- **FR-0210 closed**: All new page components now use `t()` with full en/fa locale coverage
- **Locale files**: ~200 new keys added under `page.contracts.*`, `page.users.*`, `page.notifications.*`, `page.audit.*`, `page.reporting.*`, `page.intelligence.*`, `page.admin.*`
- **Test setup**: `setupTests.ts` initializes i18next so Vitest component tests resolve translations
- **Pages wired**: ContractsPage, WorkflowsPage, UsersPage, NotificationsPage, AuditPage, ReportingPage, IntelligencePage, LoginPage, AdminPage + all admin panels (Roles, Users, Offboarding, WordTemplates, Intelligence)
- **Verification**: lint 0 errors / 57 warnings, build 301KB index chunk, 12/12 Vitest tests pass





- Added a Redis-backed, fail-closed distributed rate limiter and ownership-safe scheduler locking for multi-replica production deployments.
- Hardened OIDC with single-use callback state, refresh-token issuance, audited logins, and explicit IdP-group-to-local-role JIT activation; new external identities remain inactive unless that mapping is deliberately enabled.
- Bounded synchronous reporting/audit CSV exports, added backup-retention pruning, restricted public metrics proxy access, and supplied production Prometheus scrape/alert configuration.
- Hardened TLS bootstrap: local certificate generation fails safely without OpenSSL and the proxy rejects invalid PEM material rather than starting insecurely.
- Added the secret-rotation runbook and a seven-year tenant archive/offboarding policy. The automated archival/purge workflow remains open.
- Added database-level PostgreSQL audit immutability migration; verified on PostgreSQL with INSERT allowed and UPDATE/DELETE blocked by the append-only trigger.
- Closed Gate C: end-to-end business lifecycle E2E test, complete cross-tenant isolation matrix (finances, obligations, notifications added), and auditable scheduled overdue sweeps.
- Closed Gate D: Alertmanager delivery integration (email/webhook receivers) and a Playwright browser E2E baseline (login + error paths, 2 tests).
- Security: upgraded `vitest` to 4.1.11 to clear the `@vitest/mocker` path-traversal advisory; `npm audit` reports 0 vulnerabilities. Login inputs gained `id` attributes (a11y + E2E).

## 2026-08-31 - Phase 11: i18n foundation

- **Installed i18next + react-i18next** for client-side internationalization.
- **Added Persian (fa) locale** with full translations for nav, forms,
  errors, and common UI strings.
- **RTL support** via `useDirection()` hook — `document.dir` and
  `document.lang` update automatically when switching to Persian.
- **Language switcher** component in the navbar dropdown.

## 2026-08-31 - Phase 10 progress summary

Phase 10 core items completed: strict TS (10.0), shared `api()` client (10.1),
`<ErrorBoundary>` (10.2), concrete backend response types (10.3), Vitest
baseline (10.4). Frontend build clean, 338 backend tests + 4 frontend tests
passing, lint at 142 warnings (0 errors). Deferred: TanStack Query, router,
WCAG 2.1 AA label fixes, JWT localStorage migration, code splitting.

## 2026-08-31 - Phase 10.3: concrete TypeScript types

- **`frontend/src/types/api.ts`** declares 20+ interfaces derived from
  backend route responses: reporting, risk, alerts, clauses, search,
  notifications, deliveries, workflows, templates.
- All `App.tsx` state variables and `DashboardTab` props now use
  concrete types instead of `any` / `Record<string, any>`.
- Lint warnings dropped from 177 to 142.

## 2026-08-31 - Phase 10.2 + 10.4: ErrorBoundary and Vitest

- **Top-level `<ErrorBoundary>`** (`src/components/ErrorBoundary.tsx`).
  Catches render crashes in any child panel and shows a fallback with a
  "Try again" button. Wrapped around the App.tsx root.
- **Vitest baseline added.** `vitest.config.ts` with jsdom environment,
  `src/setupTests.ts` for jest-dom matchers, and
  `src/__tests__/api.test.ts` with 4 passing tests on the shared API
  client. Added `test` and `test:watch` scripts to `package.json`.

## 2026-08-31 - Phase 10.1: shared API client

- **Extracted `frontend/src/api.ts`.** Single typed `api<T>()` and `raw()`
  helpers handle the standard response envelope and correct header merging.
  Migrated all 8 components and `App.tsx` (~30 fetch calls) away from
  copy-pasted local wrappers. The header-merge bug pattern is now eliminated.

## 2026-08-31 - Phase 10: strict TypeScript baseline

- **TypeScript strict mode enabled.** `tsconfig.app.json` now sets `strict: true`
  and `noUncheckedIndexedAccess: true`. Three latent bugs surfaced and were fixed:
  a potential `undefined` Authorization header on FormData upload
  (`AdminCenterTab`), an unchecked filter-state type (`ApprovalInbox`), and a
  potential null-deref on payments map access (`FinancesTab`).
- `skipLibCheck` retained to avoid surfacing spurious errors from third-party
  declarations (`lucide-react`).

## 2026-08-29 - Phase 9.8: production readiness (performance pass)

- **List endpoints are bounded and return totals.** Every `/list*` route
  now clamps `limit` to 200 (except the large-scale internal callers in
  connector/export which use 50,000 as a safety ceiling) and returns a
  `total` count alongside `items`. Previously three finance routes and
  several others accepted arbitrary page sizes, letting a single caller
  drive unbounded database scans. (`test_phase9_performance.py`)
- **Auth/permission cache removes N+1.** `security.py` now caches the
  decoded actor and their permission set on `request.state`; a route
  guarded by two separate permissions no longer re-decodes the JWT or
  issues two DB queries. (`backend/api/security.py`)
- **Vector index is bounded.** `InMemoryVectorIndex` now evicts the
  oldest document when `max_documents` (default 10,000) is reached, so a
  large tenant cannot grow the process unbounded. (`backend/modules/intelligence/domain/semantic.py`)
- **Alerts are capped at 100.** `predictive_service.py` aborts further
  generation once `MAX_ALERTS` is reached and truncates the return list.
  (`test_phase9_performance.py`)
- **Composite DB indexes added.** Four new indexes on `(organization_id,
  created_at)` and `(organization_id, status, due_date)` match the
  actual WHERE + ORDER BY shapes of the new list queries. (`f3a4b5c6d7e8`)
- **Dependencies pinned.** All 18 backend runtime dependencies and 8
  dev dependencies are now pinned to exact versions in `pyproject.toml`;
  `requirements.lock` generated; `pip-audit` is now a hard CI gate.
  (`D8` drift closed).
- Suite: 331 to **338** (`ruff` clean).

## 2026-08-29 - Phase 9: OIDC, identity audit, and labelled metrics

- **OIDC is now CSRF- and replay-safe.** The authorization `state` is a signed,
  short-lived JWT binding an opaque nonce; a callback with a state we did not
  mint, an expired state, or a state for another purpose is rejected. The
  `id_token` returned by the IdP is verified against the published JWKS -
  issuer, audience, expiry, and nonce must all check out. Previously the state
  was accepted unvalidated and the `id_token` never verified. IdP endpoints are
  resolved from the discovery document with a Keycloak-path fallback.
- **The identity module now emits audit events.** Logins, failed logins, user
  creation, role assignment, permission changes, and authorization denials are
  published and recorded in the tenant-scoped audit trail - the module
  previously published zero events, so these actions left no trace (Constitution
  Article VIII).
- **Metrics are labelled per endpoint.** `/metrics` now carries route-template
  and method labels on request, error, and latency counters, so per-endpoint
  error rate and latency are observable. Previously all counters were global.
- Suite: 321 to **331** (`ruff` clean).

## 2026-08-29 — Phase 8 close-out: transactional integrity, sweeps, status codes

- **All three overdue sweeps now run automatically.** Previously only the workflow
  escalation sweep was scheduled; the finance and obligation `sweep_overdue`
  services were reachable only via manual HTTP endpoints, so overdue payments and
  obligations never flipped status on their own. The scheduler now runs all three,
  and a Redis `SET NX EX` lease (`ECLMS_SCHEDULER_LOCK_REDIS_URL`) makes each sweep
  single-writer across replicas.
- **Sweep HTTP endpoints are org-scoped.** `POST /finances/sweep-overdue`,
  `POST /obligations/sweep-overdue`, and `POST /workflows/escalate-overdue` now
  sweep only the caller's tenant. Previously a `user.manage` holder in any tenant
  could mutate every tenant's state and fire cross-tenant notifications — the same
  class of defect as the 6.9 tenancy holes, now covered by a denial test.
- **Errors return proper HTTP status codes.** The ~70 redundant
  `except ECLMSError -> return err()` blocks were removed; failures now flow
  through the global handler and return 4xx (ADR-008) instead of HTTP 200 with a
  `success: false` body.
- **Export and local storage run off the event loop.** DOCX/PDF export and
  `LocalStorageProvider` file I/O now run through `asyncio.to_thread`.
- Suite: 320 to **321** (`ruff` clean).

## 2026-08-28 — Phase 7: truth restoration

Verification:

- **Test coverage is now measured and gated.** It never had been, despite
  `standards/Testing_Standards.md` demanding 80% since the project began and
  `metrics/Coverage.md` being an empty file. First measurement was **78% branch
  coverage**; after this pass it is **84%**, gated at 83% in CI as a ratchet.
- **80 new tests** for the two highest-risk untested units. `rich_text.py` (47
  tests) is the server-side XSS boundary for contract bodies and had none.
  `export_service.py` (33 tests) is 319 lines and had taken **five consecutive
  `fix:` commits** while untested — the rework cost of the coverage gap was
  already on the record. Suite: 231 → **311**.
- **Pillow was an undeclared dependency.** `export_service.py` imports it directly
  to crop letterhead bands out of an uploaded Word template; it resolved only
  transitively through reportlab, so a resolver change would have broken PDF
  export. Found because the new tests failed on a clean install.

CI, 2 jobs → 6:

- Coverage gate and report artifact on the backend job.
- New `migrations` job: a real PostgreSQL 16 service running
  `upgrade head` → `downgrade -1` → re-upgrade → `downgrade base` → re-upgrade.
  The suite runs on SQLite, where `ALTER TABLE DROP COLUMN` behaves differently,
  so a green suite was never evidence that a downgrade worked. **Closes Gate B.**
- Frontend lint now runs. `npm run lint` existed and was configured but was never
  invoked by CI.
- New `audit` job: `pip-audit` and `npm audit`, advisory until dependencies are
  pinned (all 18 backend dependencies use floating `>=` ranges).
- New `codeql` job for Python and TypeScript.
- New `docker` job: both images built for the first time, Trivy scan, and a compose
  check that asserts the production overlay **refuses** to start without its
  secrets.
- Dependabot for pip, npm, GitHub Actions, and Docker.

Frontend:

- **Eight `eslint-disable-next-line` comments were inert** because the project uses
  oxlint — effects believed to have been reviewed had never been linted. Converted
  to `oxlint-disable`, and the root cause fixed: `headers` in `App.tsx` is now
  `useMemo`'d on the token so its identity is stable, letting `AdminCenterTab` list
  it as a genuine dependency.
- `jsx-a11y` and `typescript/no-explicit-any` enabled. 168 warnings surfaced (92
  `any`, 38 unassociated labels, 33 `alert()` calls) — Phase 10 work, now counted
  rather than invisible.

Documentation:

- **`docs/11_Functional_Requirements.md` exists.** It was empty while 13 documents
  traced to it and `docs/27_Traceability.md` declared that no requirement may
  remain unimplemented. Written backwards from the working system: **105
  requirements** — 71 `Implemented`, 17 `Partial`, 17 `Not implemented` — each with
  the test that proves it or the roadmap item that will.
- **92 zero-byte markdown files removed**, including every file in `agents/`,
  `checklists/`, `governance/`, `playbooks/`, `product/`, `prompts/`,
  `specifications/`, `tools/`, and `meetings/`. They presented a documentation and
  governance structure that did not exist while other documents referenced it as
  though it did. Six were rewritten with real content instead: `docs/README.md`,
  `architecture/README.md`, `standards/README.md`,
  `quality/Definition_of_Done.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`.
- **ADR-008** settles the error-envelope question that `standards/API_Standards.md`
  and `DEPLOYMENT.md` answered in opposite directions, and specifies the migration
  for the ~70 routes that return HTTP 200 for failures.
- `metrics/Coverage.md` records the measured figure, its history, and the remaining
  gaps — roughly 4 points of the shortfall is dead code that should be deleted
  rather than covered.

Process:

- **Seven agent skills** in `.opencode/skills/`, each encoding a failure mode this
  audit found: `eclms-tenancy-check`, `eclms-migration-safety`,
  `eclms-api-contract`, `eclms-add-module`, `eclms-frontend-feature`,
  `eclms-doc-sync`, `eclms-release-gate`.
- `CODEOWNERS` covering the security, schema, tenancy, and deployment paths; a PR
  template carrying the verification checklist; `opencode.json` skill permissions.

## 2026-08-28 — Phase 6.9: security and integrity hardening

Security fixes (each closes a defect found in a full-repository audit; see
`docs/29_Remediation_Roadmap.md`):

- **`/api/v1/config/llm-settings` is no longer unauthenticated.** Both the GET and
  PATCH handlers were reachable without any credential — the only two of 101 routes
  without a guard. The GET returned `llm_api_key` in plaintext; the PATCH allowed any
  caller to repoint `llm_api_url`, which turned every `?provider=llm` review into a
  contract-text exfiltration channel. Both now require `user.manage`, the key is
  write-only (callers get presence plus a masked hint), the URL/model/timeout are
  validated, and changes emit `config.llm_settings_updated` to the audit trail.
- **Audit trail is organization-scoped.** `audit_events` had no `organization_id`
  column, so any `user.manage` holder in any organization could read and CSV-export
  every tenant's audit trail. Column added with a backfill (migration
  `d9e0f1a2b3c4`), populated from event metadata on write, and enforced on every read.
- **Review-feedback decisions are organization-scoped.**
  `POST /contracts/feedback/{id}/decision` resolved the row by bare primary key with no
  tenant predicate, allowing cross-tenant writes. It now resolves through the owning
  contract and returns `NOT_FOUND` across tenants.
- **The `admin`/`admin` bootstrap account is development-only.** It was previously
  created on every startup in every environment. Gated on `ECLMS_SEED_DEV_ADMIN`, which
  `Settings` forces off for production/staging. The credentials and the `password123`
  provisioning default were removed from the frontend login and user-creation forms.
- **CORS no longer defaults to a wildcard.** `cors_origins` defaults to `[]`, and `*`
  is rejected outright in production/staging (it was `['*']` with
  `allow_credentials=True`).
- **The production compose profile now actually declares production.** It inherited
  `ECLMS_ENVIRONMENT=development`, which disabled the JWT-secret validator, and no JWT
  secret was set anywhere in compose. The overlay now requires `ECLMS_JWT_SECRET`,
  `ECLMS_CORS_ORIGINS`, `ECLMS_DB_PASSWORD`, `ECLMS_OIDC_CLIENT_SECRET`, and
  `ECLMS_KEYCLOAK_ADMIN_PASSWORD` with no fallbacks.

Reliability and build fixes:

- **Frontend build was broken on `main`**: `tsc -b` failed with `TS6196` on an unused
  interface in `ContractPanel.tsx`.
- **The Alembic head migration was untracked in git.** A fresh clone migrated to
  `b7c8d9e0f1a2` and was missing `contract_review_assignments` while the ORM models and
  repository already depended on it. Committed together with its eight tests
  (Phase 6 slice 2: configurable review assignments with SLA tracking).
- Compose hardening: `restart: unless-stopped` on every service (there was none),
  CPU/memory limits that plain `docker compose` honours (`deploy.resources` is
  Swarm-only and was inert), Keycloak state persisted to a volume, the proxy now waits
  for API health, committed dev credentials moved to environment indirection, and
  `--maxmemory-policy allkeys-lru` removed from the Redis that carries the durable
  event stream — it could evict undelivered events.
- CI: frontend lint now runs (it was configured but never invoked), and a new job
  exercises the migration chain against **PostgreSQL** with a full
  upgrade → downgrade → re-upgrade round-trip. The suite itself runs on SQLite, where
  `ALTER TABLE DROP COLUMN` semantics differ from production.

Regression guards and documentation:

- `test_every_route_is_authenticated_or_explicitly_public` walks the live route table
  and fails if any non-public endpoint answers an anonymous call, so a forgotten
  permission guard cannot ship silently. RBAC is enforced per route with no
  default-deny, which is how the config endpoints were missed.
- 14 new hardening tests. Suite: **231 passing** (previously recorded as 197, 209, and
  "65+" in different documents — all stale).
- New `docs/29_Remediation_Roadmap.md`: honest per-layer completion assessment, a
  phased plan (6.9 → 12), and a 32-item register of contradictions between the
  documentation and the code.
- `quality/Release_Readiness.md` rewritten with an evidence rule. Gate D's HTTPS item
  is reopened: the `Caddyfile` is mounted by no service, the deployable proxy is nginx
  on port 80, and neither compose file publishes 443 — so HSTS is currently advertised
  over plain HTTP. The release remains **not ready** under the file's own rule.

## 2026-08-16 — Phase 6 slice 1: template-backed preparation

- New `POST /api/v1/contracts/from-template`: validates the chosen template,
  rejects unknown fields, enforces required commercial fields, and renders the
  values into the initial contract version with a schedule of commercial data.
- Contracts now record template provenance: `template_key` and structured
  field values (new columns + Alembic migration `b7c8d9e0f1a2`), returned by
  `GET /contracts/{id}` so commercial facts stay searchable and reportable.
- Frontend: "Use this template" opens a guided preparation form with dynamic
  fields, tags, and a required-guarantees reminder.
- Template library expanded to five approved templates (general service,
  procurement, construction/works, consulting, maintenance/SLA).
- Fixed a latent DOCX export crash: rich content containing a list hit
  undefined list-state variables in `add_rich_docx_content`.
- Ruff fully clean again (import sorting, stale noqa, image-error suppression);
  B008 ignored globally as a known FastAPI idiom.
- Release hardening (2026-08-15): backup/restore drill executed and recorded
  (Gate D closed), ADR-006 defers digital signatures, README/CHANGELOG/LICENSE
  added; suite grew to **209 passing tests**.

## 2026-08-14 — Release hardening & document exports

- Started Phase 5 (Release Hardening): release gate checklist
  (`quality/Release_Readiness.md`), Windows-safe pytest temp handling,
  `.gitignore` hardening; 197 tests green, ruff clean.
- Verified clean-clone build and deployment: full stack (API, PostgreSQL,
  Redis, Keycloak, Caddy) healthy with HTTPS.
- Organization Word templates: template-independent contract exports, PDF
  letterhead and footer placement, rich contract text editing with table
  selection fixes.

## 2026-08-09 — Multi-channel delivery & data import

- SMS notifications (mock and HTTP providers).
- ERP/accounting connector scaffold (dry-run mode).
- CSV data import engine: contracts, obligations, commitments.
- Audit CSV export. Suite reached 194 tests.

## 2026-08-08 — Notification delivery history

- Event-driven in-app notifications with mark-all-read.
- Webhook delivery history API and UI.
- Role-based email delivery with history API and UI.

## 2026-08-07 — Obligations, finances, reporting, intelligence

- Obligations module (tracking, alerts).
- Finances module (commitments, payments).
- Executive sign-off workflow; ABAC demo route.
- Reporting module: dashboards, CSV export, filters, pagination.
- Intelligence module: risk scoring, clause analysis, semantic search.
- AI-assisted contract review (rules + LLM providers) with settings UI and
  E2E lifecycle test.
- Frontend productization: Finances, Obligations, Contract Panel tabs.
- Hardening: rate limiting, body-size limits, latency histograms, DB pool
  gauges, webhook retry with backoff, System Health tab, production compose
  profile.

## 2026-08-06 — Frontend, notifications, CI, security

- React 19 + Vite frontend SPA.
- Notifications module: in-app, webhooks with HMAC signing.
- GitHub Actions CI (backend + frontend), Docker Compose stacks.
- Security hardening: simpleeval replaces eval, secrets validation,
  security headers, Caddy TLS.
- Durable Redis event bus; APScheduler escalation (live E2E).
- Audit API + UI; Prometheus metrics; SMTP email; S3 storage provider;
  ABAC engine; OIDC support.

## 2026-08-04 — Workflow engine expansion (Phase 2)

- Parallel approval groups, conditional steps, pause/resume, delegation.
- Escalation with SLA sweep scheduler.
- `DEPLOYMENT.md` written.

## 2026-08-01 — Core bootstrap (Phase 3)

- FastAPI modular monolith: core kernel, module container, API envelope,
  trace-id correlation, error handling.
- Identity (JWT auth), Contracts aggregate + lifecycle, Audit foundation.
- Persistence via SQLAlchemy + Alembic; contract versioning.
- RBAC with seeded roles; route-level permission guards.
- PostgreSQL live run via Docker with migrations and smoke test.
- Organization scoping (multi-tenancy).

## 2026-07-02 — Project foundation

- Documentation-first setup: specifications, ADRs, C4 architecture,
  governance, roadmaps, and repository scaffolding.
