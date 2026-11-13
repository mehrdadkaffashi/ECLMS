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
| Testing | Branch coverage is measured and gated by the current `pyproject.toml` floor; historical counts are not release evidence | ~70% |
| CI/CD | 6 jobs: ruff, pytest+coverage, PostgreSQL migrations, frontend lint+build, dependency audit, CodeQL, Docker | ~65% |
| Observability | JSON logs, `/metrics`, `/health`, per-module health | ~35% |
| Security posture | Headers, secret validation, rate limit, HMAC webhooks | ~55% |
| Documentation | 105 functional requirements, 8 ADRs, no empty files | ~65% |

Figures are as of the end of Phase 7. At the start of the audit they were:
Testing ~55%, CI/CD ~30%, Security ~40%, Documentation ~40% (100 of 214 markdown
files were zero bytes).

This is a solid late-Phase-4 system that its own documents described as
late-Phase-6 and nearly releasable.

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

**Exit gate:** no document asserts anything the code does not do; CI measures what
the standards demand.

| # | Task | Status |
|---|---|---|
| 7.1 | Delete or explicitly de-scope the zero-byte markdown files | Done |
| 7.2 | Write `docs/11_Functional_Requirements.md` for real | Done |
| 7.3 | Reconcile the drift register in §8 | Partial |
| 7.4 | Add coverage measurement with a CI ratchet | Done |
| 7.5 | Extend CI: frontend lint, dependency audit, CodeQL, Docker build, Dependabot | Done |
| 7.6 | Postgres + Redis integration job; durable-event tests against real Redis | Partial — PostgreSQL migration job added; Redis still untested |
| 7.7 | Migration round-trip on PostgreSQL (closes Gate B item 21) | Done |
| 7.8 | ADR-007 (multi-tenancy) and ADR-008 (error envelope) | Done |
| 7.9 | Fix the inert lint suppressions; enable `jsx-a11y` and `no-explicit-any` | Done |
| 7.10 | Branch protection and PR flow, or rewrite the standard | Partial — `CODEOWNERS`, PR template, and `CONTRIBUTING.md` added; branch protection itself is a repository setting |
| 7.11 | Author the ECLMS agent skills | Done |

### What Phase 7 actually changed

**Coverage now exists.** It had never been measured, despite
`standards/Testing_Standards.md` demanding 80% since the project began.

| Measurement | Tests | Branch coverage |
|---|---|---|
| First ever, 2026-08-28 | 231 | 78% |
| Current CI report | generated by CI | generated by CI |

The measured baseline is 77.68%, with `fail_under = 77.5` in `pyproject.toml`
as a transitional ratchet toward the documented 80% target. 80 new tests
were added to the two highest-risk untested units:

- `tests/test_contract_rich_text.py` (47 tests) — `rich_text.py` is the
  server-side XSS boundary for contract bodies and had no tests at all. Covers
  script/style/iframe/form removal, event-handler stripping, `src` scheme
  restriction, escaping, idempotency, and the derived-numbering invariant in
  `structure.py`.
- `tests/test_contract_export.py` (33 tests) — `export_service.py` is 319 lines
  and took **five consecutive `fix:` commits** while untested. Covers
  template-independent export, the list-rendering crash, tables, inline emphasis,
  alignment, undecodable images, letterhead band extraction, and graceful
  degradation on a malformed template.

**Pillow is now a declared dependency.** It is imported directly by
`export_service.py` and previously resolved only as a transitive dependency of
reportlab, so a resolver change would have broken PDF export. Discovered because
the export tests failed on a clean install.

**CI went from 2 jobs to 6:** backend (with the coverage gate), migrations
(PostgreSQL round-trip including `downgrade base`), frontend (lint now runs — it
was configured but never invoked), dependency audit (`pip-audit`, `npm audit`),
CodeQL (Python and TypeScript), and Docker (both images built for the first time,
Trivy scan, and a compose validation that asserts the production overlay
*refuses* to start without its secrets). Dependabot added for pip, npm, Actions,
and Docker.

**Lint suppressions now work.** Eight `eslint-disable-next-line` comments were
inert because the project uses oxlint — the team believed those effects had been
reviewed when the linter had never seen them. Converted to `oxlint-disable`. The
root cause was also fixed: `headers` in `App.tsx` is now `useMemo`'d on the token,
so its identity is stable and `AdminCenterTab` can list it as a real dependency.
oxlint is at **0 errors, 0 warnings** under the previous ruleset.

`jsx-a11y` and `typescript/no-explicit-any` are now enabled. They surface 168
warnings — 92 `no-explicit-any`, 38 unassociated labels, 33 `alert()` calls, 2
non-keyboard-operable click handlers. These are Phase 10 work; the count is now
visible and tracked rather than invisible.

**69 zero-byte markdown files deleted**, plus the `agents/`, `prompts/`,
`tools/`, and `meetings/` directories (23 more empty files). They presented an
extensive documentation and governance structure that did not exist, and other
documents referenced them as though it did. Four were rewritten with real content
instead: `docs/README.md`, `architecture/README.md`, `standards/README.md`,
`quality/Definition_of_Done.md`. `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` were
also empty and are now written.

**`docs/11_Functional_Requirements.md` exists.** It was empty while 13 documents
traced to it and `27_Traceability.md:122` declared that no requirement may remain
unimplemented. It is written backwards from the working system: **105
requirements**, each marked `Implemented` (71), `Partial` (17), or
`Not implemented` (17), with the test that proves it or the roadmap item that will.
The 17 unimplemented entries are the real backlog.

**ADR-007 and ADR-008 written.** ADR-007 records the organization-scoping model
that shipped in August with no ADR — nine source files and four `PROJECT_STATE.md`
lines cited ADR-003 (Why API First), which contains no occurrence of "tenant",
"organization", or "scope"; all corrected. ADR-008 settles the error-envelope
question that `standards/API_Standards.md` and `DEPLOYMENT.md` answered in
opposite directions, and specifies the migration for the ~70 routes that return
HTTP 200 for failures.

**Seven agent skills authored** in `.opencode/skills/`: `eclms-tenancy-check`,
`eclms-migration-safety`, `eclms-api-contract`, `eclms-add-module`,
`eclms-frontend-feature`, `eclms-doc-sync`, `eclms-release-gate`. Each encodes a
failure mode this audit found, so the process executes whether or not anyone
remembers it.

## 6. Phase 8 — Transactional integrity


**Exit gate:** no use case can leave the database in a half-written state; no event can
be lost or double-applied.

| # | Task | Status |
|---|---|---|
| 8.1 | Introduce a request-scoped Unit of Work: one session per request via `Depends` (the unused `get_session()` already exists), one commit at the boundary; refactor all 11 repositories to accept an injected session | Done |
| 8.2 | Wrap the multi-step use cases: `create_contract` (2 commits), `create_from_template` (3), `WorkflowService.start` (3+), `WorkflowService.decide` (up to 5), `merge` | Done |
| 8.3 | Transactional outbox for events; removes the "commit succeeded, event lost" class | Done |
| 8.4 | Fix the durable bus: `XAUTOCLAIM`/PEL reclaim on startup, per-worker consumer names, ack-or-DLQ semantics, local dispatch on publish, dedupe by `event_id` | Done |
| 8.5 | Remove `create_all` from startup; Alembic becomes the only schema authority; run migrations as a one-shot job rather than per-replica in `CMD` | Done |
| 8.6 | Distributed scheduler lock so the escalation sweep runs once; schedule the finance and obligation sweeps (currently their events never fire automatically); org-scope the sweep HTTP endpoints | Done |
| 8.7 | Fix the error-status contract: delete the ~70 redundant `except ECLMSError → return err()` blocks and let the global handler return proper 4xx | Done |
| 8.8 | Move export off the event loop (python-docx, reportlab, Pillow); make `LocalStorageProvider` non-blocking; declare Pillow as a dependency | Done |
| 8.9 | Unit-test `export_service.py` and `rich_text.py` — the two highest-churn untested files | Done |

## 7. Phase 9–12 (summary)

- **Phase 9 — Production readiness.** Refresh tokens + revocation **done 9.1**,
  complete OIDC (`state`, `nonce`, `id_token` verification, discovery) **done 9.2**,
  audit the identity module **done 9.3**, real TLS + CSP + distributed rate
  limiting **done 9.4**, route/method labels on metrics **done 9.5 (partial)**,
  OpenTelemetry **done 9.5 (opt-in OTLP HTTP tracing)**, `/live` + `/ready` split **done 9.5**,
  backup/restore as code **done 9.6**, container hardening **done 9.7**,
  performance pass **done 9.8**, pinned dependencies **done 9.9**.
- **Phase 10 — Frontend rebuild.** `strict` on, OpenAPI-generated types, one
  `apiClient` with a 401 interceptor, TanStack Query, a router, decompose the
  1,897-line `App.tsx`, JWT out of localStorage, Vitest + Playwright, ErrorBoundary +
  toasts, WCAG 2.1 AA, pagination + virtualization, code splitting, sanitize on the
  way out of `RichTextEditor`.
- **Phase 11 — i18n and Persian RTL.** i18next foundation **started 11.0**,
  Persian translation, document-level `dir`, Jalali calendar, localized
  backend-generated content.
- **Phase 12 — Close the feature gap.** Amendment/renewal/archival, a real ERP
  connector, organization management, role expansion, search, LLM hardening
  (circuit breaker, fallback, `degraded` flag, prompt-injection defence).

## 8. Documentation drift register

Each row is a place where documentation asserts something the code does not do.
Items marked **fixed 6.9** or **fixed 7** were corrected in that phase; the rest
remain open and each is referenced by a phase task above.

| # | Drift |
|---|---|
| D1 | `docs/11_Functional_Requirements.md` was 0 bytes while 13 documents traced to it (**fixed 7** — 105 requirements written backwards from the working system) |
| D2 | **Fixed 10.7** — deployable nginx proxy validates mounted certificate/key material, redirects port 80 to HTTPS, publishes 443, and emits HSTS only from the TLS server; Caddy references remain documentation cleanup only |
| D3 | Test count claimed as 197 / 209 / 65+ across five documents (**fixed 6.9**; actual is now 311) |
| D4 | Audit immutability is enforced by the PostgreSQL trigger and `REVOKE` policy; new events carry a SHA-256 hash chain with concurrency locking, and administrators can verify stored hashes through `/api/v1/audit/integrity`; independent external audit storage remains an operational gap |
| D5 | Persian is declared "Supported" in three documents; there is no i18n. The standard mandating UTF-8 is itself mojibake | **started 11.0** — i18next + Persian locale + RTL wiring in place; full string extraction pending |
| D6 | **Fixed 11.3** — Accessibility and Performance now have separate actionable standards and verification gates; UI standards remain the design-system authority |
| D7 | **Fixed 11.4** — test strategy, README, and CI now identify the single branch-coverage floor in `pyproject.toml`; historical percentages and counts are explicitly non-authoritative |
| D8 | `Security_Standards.md` vs code: S3 server-side encryption is configurable and enabled by default; local-storage encryption remains an operator responsibility; webhook secrets now use deployment-managed Fernet encryption and rotation; CORS **fixed 6.9**; refresh tokens **fixed 9.1**; CSP **fixed 9.4**; dependencies **pinned 9.9** |
| D9 | `Git_Workflow.md` mandates main+develop+feature and ≥1 reviewer; reality is one branch with direct commits. `CODEOWNERS`, a PR template, and `CONTRIBUTING.md` added in 7; branch protection itself is a repository setting, still open |
| D10 | ADR-003 was cited as the authority for multi-tenancy in nine source files and four `PROJECT_STATE.md` lines; it says nothing about tenancy (**fixed 6.9** — ADR-007 written, all citations corrected) |
| D11 | **Fixed 11.9** — role documentation distinguishes the seven implemented seeded roles from future role candidates, including the workflow-critical `LEGAL` and `FINANCE` roles |
| D12 | **Fixed 11.10** — documented exceptional user overrides, and corrected repository ID-to-code mapping so enabled/disabled overrides affect effective permissions consistently |
| D13 | Documented but absent: contract amendment, renewal, archival (states and diagrams exist, code does not), Search module, Organization Management, digital signature, caching layer, tracing, alerting rules |
| D14 | **Fixed 11.8** — API design documents the implemented critical routes and CI now verifies 11 critical paths against generated OpenAPI |
| D15 | Event routing names remain dotted lowercase for compatibility, but the event envelope now carries explicit `event_version` (`1.0`) with backward-compatible durable deserialization; a future breaking event-name migration remains open |
| D16 | `API_Standards.md` mandates cursor pagination; the code is limit/offset throughout. The status-code contradiction with `DEPLOYMENT.md:226` is **settled by ADR-008** (7); the ~70 offending routes are item 8.7 (**fixed 8** — all redundant `except ECLMSError -> err()` blocks removed) |
| D17 | `meta/Traceability_Map.md` was 0 bytes (**removed in 7** rather than left as an implied artifact). Traceability in code is six docstring identifiers, of which `DATA-019` and `WF-014` remain dangling |
| D18 | **Fixed 11.5** — constitution and product charter use the canonical ECLMS name |
| D19 | **Fixed 11.7** — citation artifacts and legacy chat scaffolding were removed from the documentation set |
| D20 | `PROJECT_STATE.md` phase numbering is non-monotonic and self-contradictory (see §1) |
| D21 | `SESSION_LOG.md` stopped at 2026-08-14; four sessions were never appended, violating Constitution Article XX (**fixed 6.9** — gap recorded explicitly rather than reconstructed) |
| D22 | `Release_Readiness.md` contradicted itself on which gates were closed, and marked HTTPS-via-Caddy verified for a proxy that does not exist (**fixed 6.9** — rewritten with an evidence rule) |
| D23 | **Fixed 10.8** — `create_all` is test-only and production/staging settings now reject `ECLMS_AUTO_CREATE_SCHEMA=true`; Alembic remains the sole deployed schema authority |
| D24 | **Fixed 10.4** — bounded pagination is now applied across finance, identity, contracts, obligations, workflow, notifications, integrations, audit, and reporting routes; synchronous reporting exports are capped at 5,000 rows |
| D25 | **Fixed 11.1** — integration reuses the encrypted notifications repository, and workflow decision constants have one canonical domain definition |
| D26 | **Fixed 10.5** — modules now declare an explicit `route_prefix`; workflow business routes and canonical health use `/api/v1/workflows`, with the historical `/api/v1/workflow/health` retained as a compatibility probe |
| D27 | **Fixed 10.6** — frontend feature code no longer calls `fetch()` directly; authenticated JSON, raw downloads/metrics, uploads, and login all use the shared API helpers with consistent headers, timeout, refresh, and error handling |
| D28 | **Fixed 10.4** — `deploy/proxy/nginx.conf` now proxies `/metrics` explicitly and restricts it to loopback/private scraping paths; keep the proxy and frontend nginx configs aligned when changing observability routes |
| D29 | **Fixed 11.2** — the standalone frontend nginx image now carries the same TLS security headers, rate limits, health routes, and private metrics restriction as the production proxy; production remains authoritative in `deploy/proxy/nginx.conf` |
| D30 | 47 module subdirectories contain nothing but a 0-byte `__init__.py`; every `modules/*/tests/` is empty despite `pyproject.toml` collecting `backend`. The `eclms-add-module` skill now forbids creating unused layers |
| D31 | Prod resource limits used only `deploy.resources`, which plain `docker compose` ignores; no service had a `restart:` policy (**fixed 6.9**) |
| D32 | Prod Redis ran `--maxmemory-policy allkeys-lru` while also carrying the durable event stream (**fixed 6.9**) |
| D33 | 100 of 214 markdown files were 0 bytes, including every file in `agents/`, `checklists/`, `governance/`, `playbooks/`, `product/`, `prompts/`, `specifications/`, and `tools/` (**fixed 7** — 92 deleted, 6 rewritten with real content) |
| D34 | Pillow is imported directly by `export_service.py` but was undeclared, resolving only transitively through reportlab (**fixed 7**) |
| D35 | Eight `eslint-disable-next-line` comments were inert because the project uses oxlint, so effects believed to be reviewed had never been linted (**fixed 7**) |
| D36 | Neither Docker image was ever built in CI, and the frontend lint script existed but was never invoked (**fixed 7**) |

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

### ECLMS skills

Authored in Phase 7, in `.opencode/skills/`. Each encodes a failure mode this
audit actually found, so the process runs whether or not anyone remembers it.
Discovered automatically by OpenCode; permissions in `opencode.json`.

| Skill | Enforces | Failure it prevents |
|---|---|---|
| `eclms-tenancy-check` | Tenant column exists, repository takes `organization_id` positionally, predicate applied, `NOT_FOUND` on cross-tenant, denial test present | The audit-trail disclosure and the cross-tenant feedback write |
| `eclms-migration-safety` | One head, hex revision ids, working `downgrade()`, round-trip on PostgreSQL, migration committed with its model | The untracked Alembic head |
| `eclms-api-contract` | Guard first, envelope, correct status via ADR-008, `limit` clamped, no secret returned, route ordering | The two unguarded config endpoints |
| `eclms-add-module` | Six-layer checklist, `name` == mount prefix, declared dependencies, permission seeding, tests, docs | 47 empty scaffolding directories; the `workflow`/`workflows` health mismatch |
| `eclms-frontend-feature` | Never grow `App.tsx`, one fetch pattern, three UI states, `oxlint-disable` not `eslint-disable`, `htmlFor`, no hardcoded currency | The `FormData` header bug and the inert lint suppressions |
| `eclms-doc-sync` | `PROJECT_STATE`, `SESSION_LOG`, functional requirements, coverage figure, ADR for structural choices; never write an unmeasured number | The four-session log gap and the four different test counts |
| `eclms-release-gate` | Runs the full suite, verifies a fresh clone, refuses to close a gate without pasted output, lists what is known-broken | The "HTTPS via Caddy verified" claim |

Permissions are `allow` for all except `eclms-release-gate`, which is `ask` —
declaring a release ready should be a deliberate act.
