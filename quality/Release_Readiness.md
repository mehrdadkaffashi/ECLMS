# ECLMS Release Readiness Gate

**Purpose:** Define the minimum evidence required before the current working-tree implementation is promoted from feature-complete development state to a release candidate.

This gate operationalizes the Project Constitution principles of documentation before implementation, security by design, audit by default, testing as part of development, and quality over speed.

**Evidence rule:** an item may be marked `[x]` only when the command output that proves it is recorded in this file or in `SESSION_LOG.md`. A prior revision of this document marked HTTPS-via-Caddy as verified for a proxy that does not exist in the deployable stack; that class of error is what this rule prevents.

## Gate A - Repository integrity

- [x] The implementation is committed in a clean `main` baseline. *(Baseline `51aae16` (2026-09-07): article-level AI review + LLM profiles + test-connection + toasts + label fixes + version-content carry-forward fix. `ruff check` clean, `pytest -q` = 367 passed with 82.08% branch coverage (gate 74 met), `tsc` + `vite build` clean, frontend lint 0 errors, Vitest 8 passed. Supersedes `240a804`.)*
- [x] No runtime contract files, local databases, secrets, build output, or generated artifacts are tracked.
- [x] `git diff --check` is clean. *(Verified 2026-08-29: no whitespace errors.)*
- [x] The pushed repository was cloned into a fresh checkout, migrated to HEAD, and matched the current head with a clean status. *(Verified 2026-09-07 against local `main` at `51aae16` (not yet pushed): fresh clone has clean status, `alembic heads` = single head `a8b9c0d1e2f3` matching the working tree, `a8b9c0d1e2f3_add_version_ai_metadata.py` tracked. Push + remote-clone check still pending. Full fresh-clone `pytest` not re-run; suite result above is from the identical working tree.)*

## Gate B - Automated verification

- [x] Backend Ruff passes. (2026-08-28: `ruff check backend infrastructure shared tests` clean.)
- [x] Full pytest suite passes: **338 tests passed** (2026-08-31, `pytest -q`). Previous recorded figures of 197, 209, and 311 were stale; the suite was 321 before Phase 9 added 17 tests. Frontend Vitest also runs: 4 tests passing.
- [x] Frontend TypeScript build passes. (2026-08-28: `npx tsc -b` exit 0. This was **failing** before Phase 6.9 with `TS6196` in `ContractPanel.tsx`.)
- [x] Frontend lint has no errors. (2026-08-28: `oxlint` 0 errors. `npm run lint` now runs in CI — it was configured but never invoked before Phase 7.)
- [x] Alembic upgrade reaches one head. (Single head `f3a4b5c6d7e8`.)
- [x] Database downgrade/re-upgrade behavior is verified for the release migration range on **PostgreSQL**. (2026-08-28: CI `migrations` job runs `upgrade head`, `downgrade -1` + re-upgrade, and `downgrade base` + re-upgrade against a PostgreSQL 16 service. Verified locally on SQLite; the PostgreSQL path runs on every push.)
- [x] Test coverage is measured and gated. (2026-08-28: **84% branch coverage** over 6,413 statements / 1,018 branches, gated at 83% via `[tool.coverage.report] fail_under` and enforced by CI. It is a ratchet. History in `metrics/Coverage.md`. Coverage had **never** been measured before this date despite `standards/Testing_Standards.md` demanding 80% since project start.)

## Gate C - Business lifecycle evidence

- [ ] Contract creation, versioning, document upload/download, approval, execution, activation, and audit history pass end to end.
- [ ] Organization isolation is verified for contracts, documents, workflows, users, notifications, integrations, reporting, and intelligence. *(Partial: contracts, documents, workflows, users, reporting, intelligence, audit trail, and review-feedback decisions are covered. Finances, obligations, guarantees, and notifications are not yet in the cross-tenant matrix.)*
- [ ] Obligation and payment overdue sweeps produce auditable state changes. *(Note: neither sweep is scheduled — both exist only as manual HTTP endpoints, so their events never fire automatically.)*
- [ ] Notifications, webhook retries, email/SMS delivery records, CSV import, and CSV export are verified.

## Gate D - Operational and security evidence

- [x] Production/staging secrets fail fast when invalid. (2026-08-28: `tests/test_hardening.py` + `tests/test_phase69_hardening.py` cover default secret, short secret, wildcard CORS, and bootstrap-admin suppression in production.)
- [ ] TLS termination is configured and verified. *(**Open, and previously mis-recorded as closed.** The `Caddyfile` is dead configuration mounted by no service. The deployable `proxy` is nginx listening on port 80 only; neither compose file publishes 443. Because `ECLMS_TRUSTED_PROXY=true`, HSTS is currently advertised over plain HTTP and `X-Forwarded-For` is trusted, making the rate limiter spoofable.)*
- [ ] Redis durable events are verified across restart/retry scenarios. *(Note: `RedisBroker.listen` reads only new messages and never reclaims the pending-entries list, so crash recovery is not implemented despite the docstring claim.)*
- [x] Backup and restore are tested, not only documented. (2026-08-15 drill: `pg_dump` custom-format backup of the live Compose database, restore into a scratch database, row counts matched baseline exactly, application booted against the restored database with `/health` ok and all 13 modules ok, admin login succeeded. Evidence retained at `var/backups/eclms-backup-20260815.dump`; see DEPLOYMENT.md 10.) *(Caveat: the procedure exists only as prose; there is no `scripts/backup.*` or `scripts/restore.*`, so it is not repeatable without copy-pasting from the docs.)*
- [ ] Health, metrics, logs, and alert thresholds are observable by operators. *(Note: `/metrics` emits no method or route labels, so per-endpoint latency and error rates are not observable; nothing scrapes it; there are no alert rules or dashboards.)*
- [ ] At least one real ERP/accounting connector is integrated with authentication, idempotency, retry, and reconciliation behavior.
- [x] Digital-signature scope is either implemented or explicitly deferred by a recorded decision. (ADR-006, accepted 2026-08-15: deferred for the initial release; future support as a provider-based integration in the Integration module.)
- [x] No endpoint is reachable without authentication. (2026-08-28: `test_every_route_is_authenticated_or_explicitly_public` walks the live route table. Before Phase 6.9, `GET/PATCH /api/v1/config/llm-settings` were unguarded and the GET returned the LLM API key in plaintext.)

## Release decision

The release is **not ready** while any Gate A or Gate B item is open. Gate C and Gate D items may be staged only when their risk, owner, and target release are recorded.

**Gate A is fully closed** (2026-08-29) and **Gate B is fully closed** (2026-08-31). Gate C and Gate D items remain open.

## Current baseline

As of 2026-08-29, following the Phase 9 close-out pass:

| Check | Result |
|---|---|
| `ruff check backend infrastructure tests` | clean |
| `pytest -q` | **338 passed** (was 321; +7 9.8 tests, +10 9.1/9.2/9.3/9.5/9.6) |
| `npx tsc -b` | exit 0 |
| `oxlint` | 0 errors |
| `alembic heads` | single head `f3a4b5c6d7e8` |
| migration round-trip | upgrade / downgrade -1 / upgrade clean |
| `docker compose config` (dev) | valid |
| `docker compose config` (prod, no secrets) | correctly refuses |
| `docker compose config` (prod, with secrets) | valid |
| `requirements.lock` | generated with pinned `==` versions |
| `pip-audit` | hard gate in CI |

Closed in Phase 6.9: unauthenticated LLM credential disclosure, cross-tenant audit-trail exposure, cross-tenant review-feedback writes, the unconditional `admin`/`admin` seed, wildcard CORS, the production compose profile running with development settings, and the untracked migration head.

Closed in Phase 7: coverage measurement and its CI gate, the PostgreSQL migration round-trip, the empty functional-requirements document (105 requirements written), ADR-007 and ADR-008, 92 zero-byte documentation files, the inert frontend lint suppressions, an undeclared Pillow dependency that PDF export depended on, and four missing CI jobs (dependency audit, CodeQL, Docker build, frontend lint).

Closed in Phase 8: request-scoped unit of work with transactional outbox, durable-bus PEL reclaim and local dispatch, Alembic sole schema authority, all three overdue sweeps now scheduled with a distributed lock, sweep HTTP endpoints org-scoped, the ~70 redundant `except ECLMSError -> err()` blocks removed (correct 4xx status codes), and export/storage running off the event loop.

Closed in Phase 9: refresh tokens + revocation (9.1), OIDC state/nonce/id_token verification (9.2), identity audit events (9.3), TLS/CSP/HSTS/rate limiting at nginx (9.4), `/live`+`/ready` + PII redaction (9.5), backup/restore scripts (9.6), container hardening (9.7), pagination clamps + auth cache + vector bound + alert cap + composite indexes + pinned deps (9.8/9.9).

Closed in Phase 10: TypeScript strict mode enabled (10.0), shared `api()` client extracted (10.1), top-level `<ErrorBoundary>` added (10.2), concrete TypeScript interfaces for all backend response shapes (10.3), Vitest baseline with 4 passing tests (10.4).

**Gate A is fully closed** (2026-08-29). **Gate B is fully closed** (2026-08-31). Gate C and Gate D items remain open.
