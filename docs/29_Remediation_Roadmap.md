# ECLMS Remediation Roadmap

**Status:** Active
**Created:** 2026-08-28
**Supersedes:** the informal "next focus" notes in `PROJECT_STATE.md` (lines 492–511)

## 1. Why this document exists

A full read of the repository — backend (174 Python files, ~10,200 lines), frontend
(~4,200 lines of TS/TSX), 28 database tables, 16 migrations, 217 tests, and all 214
markdown files — found that the codebase is materially stronger than its release
paperwork suggests in architecture, and materially weaker in security, tenancy
isolation, transactional integrity, and verification.

It also found 32 concrete contradictions between what the documentation asserts and
what the code does. Those contradictions are the most dangerous finding, because every
one of them is a decision someone could make on false information.

This roadmap replaces the previous phase numbering, which had become unusable:
`PROJECT_STATE.md` runs Phase 1 → 2 → 3 → 1 → 2 → 4 → 5 → 6, declares "Phase 3
Completed" *before* "Phase 1 In progress", and marks a section ✅ on line 32 whose own
status line says "In progress". The historical log is frozen as-is; forward work is
numbered from Phase 6.9.

## 2. Honest completion assessment

| Layer | Real state | Completion |
|---|---|---|
| Domain / modular monolith | 13 modules, module ABC, DI container, event bus, 10-state contract machine, real workflow engine | ~80% |
| Persistence | 28 tables, 16 migrations, single linear head, no SQL injection surface | ~75% |
| API | 101 endpoints, consistent envelope, trace-id correlation | ~70% |
| Auth / RBAC | JWT+bcrypt correct, 16 permissions, 3 roles, per-user overrides | ~60% |
| Multi-tenancy | Mostly correct; three cross-tenant holes found (now closed) | ~70% |
| Frontend | 16 tabs, all features reachable, endpoints all resolve | ~45% |
| Testing | 217 tests, real integration depth on workflow/RBAC/tenancy | ~55% |
| CI/CD | ruff + pytest + frontend build | ~30% |
| Observability | JSON logs, `/metrics`, `/health`, per-module health | ~35% |
| Security posture | Headers, secret validation, rate limit, HMAC webhooks | ~40% |
| Documentation | 114 substantive files; 100 of 214 are 0 bytes | ~40% |

This is a solid late-Phase-4 system that its own documents describe as late-Phase-6 and
nearly releasable.

## 3. Strengths to preserve

1. The architecture is right: modular monolith with an explicit module contract, DI
   container, event bus, and API gateway. ADR-004 is a correct call.
2. The workflow engine is the strongest asset — parallel approval groups, conditional
   steps evaluated in a *sandboxed* `simpleeval` allow-list rather than `eval`,
   pause/resume, delegation, SLA escalation, covered by 22 tests.
3. Multi-tenancy is a first-class design decision. `ContractService._require_scoped`
   returns `NotFoundError` rather than `Forbidden`, so existence is not leaked.
4. No SQL injection surface: every query uses the SQLAlchemy expression language.
5. Blocking I/O is correctly offloaded where it matters most (`smtplib`, all four boto3
   S3 calls go through `asyncio.to_thread`).
6. Real security engineering in places: bcrypt with per-password salt, HMAC-SHA256
   webhook signing, production secret validation, security headers, body-size limits.
7. Zero TODO/FIXME/HACK markers in the backend, and Conventional Commits throughout.

## 4. Phase 6.9 — Stop the bleeding

**Exit gate:** no unauthenticated route exists; no cross-tenant read or write exists;
`main` builds and migrates from a clean clone.

| # | Task | Status |
|---|---|---|
| 6.9.1 | Commit the untracked Alembic head + its tests; verify a fresh clone migrates to head | Done |
| 6.9.2 | Fix the broken frontend build (`ContractPanel.tsx` unused `Assignment` tripping `noUnusedLocals`) | Done |
| 6.9.3 | Guard `/api/v1/config/llm-settings` behind `user.manage`; make the API key write-only; validate input; audit changes | Done |
| 6.9.4 | Add `organization_id` to `audit_events` + migration + backfill; scope all audit reads | Done |
| 6.9.5 | Thread `organization_id` through `decide_feedback` end to end | Done |
| 6.9.6 | Gate the bootstrap admin on `environment == development`; remove credentials from the login UI | Done |
| 6.9.7 | `cors_origins` defaults to `[]`; wildcard rejected in production/staging | Done |
| 6.9.8 | Prod compose: declare `production`, require secrets, add restart policies, remove event-Redis eviction, persist Keycloak | Done |
| 6.9.9 | Route-guard enumeration test so a forgotten guard fails CI | Done |
| 6.9.10 | Move committed dev secrets in compose to environment indirection | Done |

### What was actually wrong

1. **Unauthenticated LLM credential read and write** (`bootstrap/application.py:222-249`).
   `GET` returned `llm_api_key` in plaintext to any caller; `PATCH` let any caller
   repoint `llm_api_url`, turning every `?provider=llm` review into a contract-text
   exfiltration channel. These were the only 2 of 101 routes with no guard.
2. **Cross-tenant audit exposure** (`audit_repository.py:40`). `audit_events` had no
   `organization_id` column at all, so any `user.manage` holder in any organization
   could read and CSV-export every tenant's audit trail.
3. **Cross-tenant write** (`contracts/interfaces/routes.py:341` →
   `review_service.decide` → `contract_review_repository.py:48`). A bare primary-key
   lookup with no organization predicate, on a `contract.update`-guarded mutation.
   Every sibling route on that router threads `organization_id`; this one did not.
4. **`admin`/`admin` seeded on every startup in every environment**, gated on "does
   user admin exist" rather than on the environment.
5. **`cors_origins = ['*']` with `allow_credentials=True`.**
6. **The production compose overlay never set `ECLMS_ENVIRONMENT=production`**, so it
   inherited `development`, which disables the JWT-secret validator — and no JWT secret
   was set in compose at all.
7. **The Alembic head was untracked in git.** A fresh clone migrated to
   `b7c8d9e0f1a2` and was missing `contract_review_assignments` entirely, while the
   models and repository already depended on it.
8. **The frontend build was broken** on the working tree.

## 5. Phase 7 — Truth restoration

**Exit gate:** no document asserts anything the code does not do; CI measures what the
standards demand.

| # | Task |
|---|---|
| 7.1 | Delete or explicitly de-scope the 100 zero-byte markdown files; they create false confidence and dangling references |
| 7.2 | Write `docs/11_Functional_Requirements.md` for real, then fix the 13 documents that trace to it |
| 7.3 | Reconcile every drift item in §8 below |
| 7.4 | Add `pytest-cov` with `--cov-fail-under` at the measured baseline; ratchet up; publish in `metrics/Coverage.md` |
| 7.5 | Extend CI: frontend lint, `tsc -b`, a Python type checker, `pip-audit`, `npm audit`, Dependabot, CodeQL/semgrep, Docker build for both images, Trivy |
| 7.6 | Add a Postgres + Redis integration job; run the durable-event tests against real Redis |
| 7.7 | Migration round-trip on Postgres (upgrade → downgrade -1 → upgrade) plus `alembic check`; closes Gate B item 21 |
| 7.8 | Write ADR-007 (multi-tenancy) and ADR-008 (error envelope / status codes); fix the five mis-citations of ADR-003 |
| 7.9 | Convert the eight inert `eslint-disable` comments to `oxlint-disable`; enable `jsx-a11y` and `no-explicit-any` |
| 7.10 | Adopt branch protection and PR flow to match `standards/Git_Workflow.md`, or rewrite the standard; fill `CONTRIBUTING.md`; add `CODEOWNERS` |
| 7.11 | Install an agent-skills framework and author the ECLMS skills in §9 |

## 6. Phase 8 — Transactional integrity

**Exit gate:** no use case can leave the database in a half-written state; no event can
be lost or double-applied.

| # | Task |
|---|---|
| 8.1 | Introduce a request-scoped Unit of Work: one session per request via `Depends` (the unused `get_session()` already exists), one commit at the boundary; refactor all 11 repositories to accept an injected session |
| 8.2 | Wrap the multi-step use cases: `create_contract` (2 commits), `create_from_template` (3), `WorkflowService.start` (3+), `WorkflowService.decide` (up to 5), `merge` |
| 8.3 | Transactional outbox for events; removes the "commit succeeded, event lost" class |
| 8.4 | Fix the durable bus: `XAUTOCLAIM`/PEL reclaim on startup, per-worker consumer names, ack-or-DLQ semantics, local dispatch on publish, dedupe by `event_id` |
| 8.5 | Remove `create_all` from startup; Alembic becomes the only schema authority; run migrations as a one-shot job rather than per-replica in `CMD` |
| 8.6 | Distributed scheduler lock so the escalation sweep runs once; schedule the finance and obligation sweeps (currently their events never fire automatically); org-scope the sweep HTTP endpoints |
| 8.7 | Fix the error-status contract: delete the ~70 redundant `except ECLMSError → return err()` blocks and let the global handler return proper 4xx |
| 8.8 | Move export off the event loop (python-docx, reportlab, Pillow); make `LocalStorageProvider` non-blocking; declare Pillow as a dependency |
| 8.9 | Unit-test `export_service.py` and `rich_text.py` — the two highest-churn untested files |

## 7. Phase 9–12 (summary)

- **Phase 9 — Production readiness.** Refresh tokens + revocation, complete OIDC
  (`state`, `nonce`, `id_token` verification, discovery), audit the identity module,
  real TLS + CSP + distributed rate limiting, route/method labels on metrics,
  OpenTelemetry, `/live` + `/ready` split, backup/restore as code, container
  hardening, performance pass, pinned dependencies.
- **Phase 10 — Frontend rebuild.** `strict` on, OpenAPI-generated types, one
  `apiClient` with a 401 interceptor, TanStack Query, a router, decompose the
  1,897-line `App.tsx`, JWT out of localStorage, Vitest + Playwright, ErrorBoundary +
  toasts, WCAG 2.1 AA, pagination + virtualization, code splitting, sanitize on the
  way out of `RichTextEditor`.
- **Phase 11 — i18n and Persian RTL.** Extract all strings, Persian translation,
  document-level `dir`, Jalali calendar, localized backend-generated content.
- **Phase 12 — Close the feature gap.** Amendment/renewal/archival, a real ERP
  connector, organization management, role expansion, search, LLM hardening
  (circuit breaker, fallback, `degraded` flag, prompt-injection defence).

## 8. Documentation drift register

Each row is a place where documentation asserts something the code does not do. Items
marked *fixed* were corrected as part of Phase 6.9.

| # | Drift |
|---|---|
| D1 | `docs/11_Functional_Requirements.md` is 0 bytes while 13 documents trace to it |
| D2 | TLS via Caddy is documented in 7 places; the deployable proxy is nginx on port 80 and `Caddyfile` is mounted by nothing. HSTS is therefore emitted over plain HTTP |
| D3 | Test count claimed as 197 / 209 / 65+ across five documents; actual is 231 after Phase 6.9 (*fixed*) |
| D4 | "Append-only audit" is a convention: ordinary mutable ORM table, no `REVOKE`, no trigger, no hash chain, in the same database the docs say it must be independent from |
| D5 | Persian is declared "Supported" in three documents; there is no i18n. The standard mandating UTF-8 is itself mojibake |
| D6 | `Accessibility_Standards.md`, `Performance_Standards.md`, `UI_Standards.md` are byte-identical copies of one UI/UX document |
| D7 | `Testing_Standards.md` demands 80% coverage and "no coverage drop on PRs"; coverage has never been measured. `docs/25_Test_Strategy.md` sets different targets (90/95/85%) |
| D8 | `Security_Standards.md` vs code: no refresh tokens, no encryption at rest, CORS was `*` (*fixed*), no CSP, all 18 backend dependencies are floating `>=`, no dependency scanning |
| D9 | `Git_Workflow.md` mandates main+develop+feature and ≥1 reviewer; reality is one branch with direct commits. All eight `governance/` files are 0 bytes |
| D10 | ADR-003 is cited five times as the authority for multi-tenancy; it contains no occurrence of "tenant", "organization", or "scope". No ADR covers multi-tenancy |
| D11 | `docs/07_Roles.md` defines 12 business roles; three are seeded. Phase 6's `LEGAL`/`FINANCE` are not RBAC roles |
| D12 | `user_permission_overrides` grants permissions directly to users, contradicting `docs/07_Roles.md:97`, and is untested |
| D13 | Documented but absent: contract amendment, renewal, archival (states and diagrams exist, code does not), Search module, Organization Management, digital signature, caching layer, tracing, alerting rules |
| D14 | Documented endpoint paths never match code: `/reports/*` vs `/reporting/*`, `/workflow/` vs `/workflows/`, `/audit/logs` vs `/audit`, `/contracts/{id}/submit` vs `/transition`, `auth/logout` absent |
| D15 | `DOMAIN_EVENT_SPECIFICATION.md` mandates PascalCase versioned events; code uses dotted lowercase, unversioned |
| D16 | `API_Standards.md` mandates cursor pagination; the code is limit/offset throughout. It also mandates correct HTTP status codes, contradicting `DEPLOYMENT.md:226` |
| D17 | `meta/Traceability_Map.md` is 0 bytes; traceability in code is six docstring identifiers, of which `DATA-019` and `WF-014` are dangling |
| D18 | `docs/00_Project_Constitution.md:3` names the product ECLMP; everything else says ECLMS |
| D19 | `docs/27_Traceability.md:263-282` contains leaked chat scaffolding and `:contentReference` artifacts, as do `26_Roadmap.md:34` and `21_User_Interface_Guidelines.md:36` |
| D20 | `PROJECT_STATE.md` phase numbering is non-monotonic and self-contradictory (see §1) |
| D21 | `SESSION_LOG.md` stops at 2026-08-14; four subsequent work sessions were never appended, violating Constitution Article XX |
| D22 | `Release_Readiness.md` line 46 lists two gates as remaining that lines 35 and 38 mark closed |
| D23 | Two schema-creation paths run simultaneously (`create_all` + Alembic), which has already caused two documented model/migration divergences |
| D24 | Pagination caps are inconsistent: 200 / 5000 / 50 / no clamp at all on three finance routes; hardcoded `limit=100000` in reporting |
| D25 | `NotificationRepository` is instantiated twice; `WORKFLOW_DECISION_*` constants defined twice with a dead copy |
| D26 | Module `name='workflow'` but prefix `'workflows'`, so `/api/v1/workflow/health` exists with no sibling API |
| D27 | Seven copies of the frontend `api()` wrapper, only one of which merges headers correctly; `ContractPanel.tsx:237` sends `Content-Type: application/json` with a `FormData` body |
| D28 | nginx proxies `/health` but not `/metrics`, so System Health renders `index.html` into its metrics pane in production |
| D29 | `frontend/nginx.conf` and `deploy/proxy/nginx.conf` are divergent near-duplicates; only one is used |
| D30 | 47 module subdirectories contain nothing but a 0-byte `__init__.py`; every `modules/*/tests/` is empty despite `pyproject.toml` collecting `backend` |
| D31 | Prod resource limits used only `deploy.resources`, which plain `docker compose` ignores; no service had a `restart:` policy (*fixed*) |
| D32 | Prod Redis ran `--maxmemory-policy allkeys-lru` while also carrying the durable event stream (*fixed*) |

## 9. Process changes

Six rules that would have prevented essentially every finding above.

1. **A gate is closed only with pasted command output.** `Release_Readiness.md` marked
   TLS "verified" for a proxy that does not exist.
2. **Documentation is a build artifact.** CI should fail if any tracked `.md` is
   0 bytes, any identifier is dangling, any documented endpoint is absent from
   `openapi.json`, or a stated test count disagrees with pytest.
3. **Default-deny, not opt-in.** A router-level auth dependency plus the route
   enumeration test added in 6.9.9. Repositories that take no `organization_id` should
   fail a lint rule.
4. **A feature is not done until it is tested, and coverage only ratchets up.** Five
   consecutive `fix:` commits on the untested `export_service.py` is the measured cost
   of skipping this.
5. **One source of truth per concern.** One schema authority, one proxy config, one
   notification repository, one API client, one set of pagination limits. Every
   duplicate found became a divergence.
6. **Encode the process as agent skills**, so it executes whether or not anyone
   remembers it.

### Proposed ECLMS skills

| Skill | Enforces |
|---|---|
| `eclms-add-module` | Module ABC, DI registration, prefix == module name, guard on every route, org-scoped repository, migration, tests, docs entry |
| `eclms-tenancy-check` | Does the repository method accept `organization_id`? Does the table have the column? Is there a cross-tenant denial test? |
| `eclms-migration-safety` | One head; `downgrade()` implemented; round-trip on Postgres; `alembic check`; migration committed with its model |
| `eclms-api-contract` | Envelope shape, correct 4xx, `response_model`, pagination clamp, permission guard |
| `eclms-doc-sync` | Update `PROJECT_STATE.md`, append `SESSION_LOG.md`, update affected docs, refresh the test count (Constitution Article XX) |
| `eclms-frontend-feature` | New component rather than `App.tsx`, shared client, generated types, loading/error/empty states, `htmlFor`, keyboard path, i18n key |
| `eclms-release-gate` | Runs the real gate and refuses to mark anything closed without command output |
